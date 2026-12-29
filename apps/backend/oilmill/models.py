import re
import uuid
from decimal import Decimal
from urllib.parse import urlsplit

from django.contrib.auth import get_user_model
from django.core.exceptions import ObjectDoesNotExist, ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import models
from django.db.models.functions import Coalesce, Now
from django.utils import timezone

User = get_user_model()


def validate_http_url(value):
    """An http(s) URL with a host and no credentials. Unlike Django's URLValidator it accepts
    single-label hosts: the identity provider of the development and E2E stacks is
    http://sso:5556/dex and their UI http://web-ui:5176."""
    if not value:
        return
    try:
        parsed = urlsplit(value)
        parsed.port  # noqa: B018 (raises ValueError on a malformed port)
    except ValueError:
        raise ValidationError("Inserisci un URL http(s) valido.") from None
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
        raise ValidationError("Inserisci un URL http(s) valido.")


tax_code_validator = RegexValidator(
    regex=r"^[A-Z0-9]{16}$",
    message="Tax code must be 16 alphanumeric characters.",
)

vat_number_validator = RegexValidator(
    regex=r"^[0-9]{11}$",
    message="VAT number must be 11 digits.",
)

province_validator = RegexValidator(
    regex=r"^[A-Z]{2,3}$",
    message="Province must contain 2-3 uppercase letters.",
)

country_validator = RegexValidator(
    regex=r"^[A-Z]{2}$",
    message="Country code must contain 2 uppercase letters.",
)

# wave G (G0-6, docs/specs/parere-ondata-g.md §3.3): the FatturaPA identifiers
sdi_recipient_code_validator = RegexValidator(
    regex=r"^[A-Z0-9]{7}$",
    message="Codice destinatario: 7 caratteri, lettere maiuscole e cifre.",
)

fiscal_regime_code_validator = RegexValidator(
    regex=r"^RF[0-9]{2}$",
    message="Regime fiscale: RF seguito da due cifre (per esempio RF01).",
)

rea_office_validator = RegexValidator(
    regex=r"^[A-Z]{2}$",
    message="Ufficio del registro delle imprese: la sigla della provincia, due lettere.",
)


def validate_iban(value):
    """An IBAN: country, check digits and account (no spaces), with the ISO 13616 mod-97 check;
    27 characters for an Italian one."""
    if not value:
        return
    text = str(value)
    if not re.fullmatch(r"[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}", text) or (text.startswith("IT") and len(text) != 27):
        raise ValidationError("IBAN non valido.")
    digits = "".join(str(int(char, 36)) for char in text[4:] + text[:4])
    if int(digits) % 97 != 1:
        raise ValidationError("IBAN non valido: le cifre di controllo non tornano.")


# wave H (H0-1, H0-2; docs/specs/parere-ondata-h.md §0): whose the olives and the oil are. ``third_party``
# (conto terzi, the default): the customer's, the mill mills for them; ``own`` (conto proprio, and the
# cooperative that acquires the olives of its members): the mill's (guida v6 p. 63, "conferimento").
ACCOUNT_THIRD_PARTY = "third_party"
ACCOUNT_OWN = "own"
ACCOUNT_CHOICES = [(ACCOUNT_THIRD_PARTY, "Third party (conto terzi)"), (ACCOUNT_OWN, "Own account (conto proprio)")]


class VersionedModel(models.Model):
    """``version`` grows on every save: the If-Match precondition of concurrent and offline
    edits (docs/architecture.md, "Contratto offline"). The services compare it under
    select_for_update(); a queryset ``.update()`` on these models must write
    ``version=F("version") + 1`` itself. Read-only in the admin (oilmill.admin)."""

    version = models.PositiveIntegerField(default=1, db_default=1)

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if self._state.adding:
            return super().save(*args, **kwargs)
        # Incremented by the database, never from the value in memory: two saves of stale
        # copies of a row (no lock taken) still get two different numbers. Read back in the
        # same transaction, which holds the row lock of the UPDATE: our own number.
        from django.db import transaction
        from django.db.models import F

        if kwargs.get("update_fields") is not None:
            kwargs["update_fields"] = {*kwargs["update_fields"], "version"}
        previous = self.version
        try:
            with transaction.atomic(using=kwargs.get("using") or self._state.db):
                self.version = F("version") + 1
                super().save(*args, **kwargs)
                self.refresh_from_db(fields=["version"])
        except BaseException:
            self.version = previous
            raise


class Customer(VersionedModel):
    customer_number = models.CharField(max_length=32, unique=True)
    legacy_id = models.PositiveIntegerField(null=True, blank=True, unique=True)
    legacy_code = models.PositiveIntegerField(null=True, blank=True)
    first_name = models.CharField(max_length=80, blank=True)
    middle_name = models.CharField(max_length=80, blank=True)
    last_name = models.CharField(max_length=80, blank=True)
    full_name = models.CharField(max_length=200)
    tax_code = models.CharField(max_length=20, blank=True)
    vat_number = models.CharField(max_length=20, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    mobile = models.CharField(max_length=30, blank=True)
    residence = models.CharField(max_length=50, blank=True)
    city = models.CharField(max_length=50, blank=True)
    postal_code = models.CharField(max_length=10, blank=True)
    province = models.CharField(max_length=3, blank=True, validators=[province_validator])
    comune_code = models.CharField(max_length=6, blank=True)
    country_code = models.CharField(max_length=2, default="IT", validators=[country_validator])
    birth_date = models.DateField(null=True, blank=True)
    customer_type = models.IntegerField(null=True, blank=True)
    customer_flag = models.IntegerField(null=True, blank=True)
    is_member = models.BooleanField(default=False)
    conferitore = models.CharField(max_length=1, blank=True)
    badge = models.CharField(max_length=255, blank=True)
    address = models.CharField(max_length=255, blank=True)
    street_type = models.CharField(max_length=30, blank=True)
    street_name = models.CharField(max_length=120, blank=True)
    street_number = models.CharField(max_length=20, blank=True)
    street_snc = models.BooleanField(default=False)
    email = models.EmailField(blank=True)
    extra = models.JSONField(default=dict, blank=True)
    # Consent to the notices (F8), per channel, and the language of the messages. Off for the
    # existing customers until the office records it (decision C-4); written only through the
    # dedicated consent endpoint, which audits it.
    LANGUAGE_CHOICES = [("it", "Italiano"), ("en", "English")]
    consent_email = models.BooleanField(default=False, db_default=False)
    consent_sms = models.BooleanField(default=False, db_default=False)
    consent_updated_at = models.DateTimeField(null=True, blank=True)
    preferred_language = models.CharField(max_length=2, choices=LANGUAGE_CHOICES, default="it", db_default="it")
    # CUAA of the producer when it differs from the tax code and the VAT number (ADM-1): the
    # self-use threshold is per producer. Personal data: never in audit, events or exports.
    cuaa = models.CharField(max_length=16, blank=True, default="", db_default="")
    # Payment terms and VAT regime (WP-PAG+ADM-5, fase-2-pagamenti-e-limiti.md §2.3), written by
    # the credits package; an attribute only, no VAT is computed.
    VAT_REGIME_UNKNOWN = "unknown"
    VAT_REGIME_PRIVATE = "private"
    VAT_REGIME_ORDINARY = "ordinary"
    VAT_REGIME_AGRI_EXEMPT = "agri_exempt"
    # the special regime of the agricultural producers who are not exempt (DPR 633/72 art. 34
    # c. 1, review C7): the producer invoices its oil itself, no self-invoice by the mill
    VAT_REGIME_AGRI_SPECIAL = "agri_special"
    VAT_REGIME_FLAT_RATE = "flat_rate"
    VAT_REGIME_CHOICES = [
        (VAT_REGIME_UNKNOWN, "Unknown"),
        (VAT_REGIME_PRIVATE, "Private person"),
        (VAT_REGIME_ORDINARY, "Ordinary regime"),
        (VAT_REGIME_AGRI_EXEMPT, "Agricultural producer, exempt"),
        (VAT_REGIME_AGRI_SPECIAL, "Agricultural producer, special regime"),
        (VAT_REGIME_FLAT_RATE, "Flat-rate regime"),
    ]
    payment_terms_days = models.PositiveSmallIntegerField(null=True, blank=True)
    payment_terms_agreement = models.CharField(max_length=200, blank=True, default="", db_default="")
    vat_regime = models.CharField(
        max_length=16, choices=VAT_REGIME_CHOICES, default=VAT_REGIME_UNKNOWN, db_default=VAT_REGIME_UNKNOWN
    )
    vat_regime_checked_at = models.DateTimeField(null=True, blank=True)
    # The customer objected to the payment reminders (review D1, GDPR art. 21): no reminder
    # leaves while it is set. Written only through its endpoint, which audits it.
    reminders_opt_out = models.BooleanField(default=False, db_default=False)
    reminders_opt_out_at = models.DateTimeField(null=True, blank=True)
    # The customer's subject code at the SIAN (ANAGFCTO, ADM-4), written only through its
    # endpoint (``PUT /customers/{id}/sian-subject/``); not in the customer API's fields.
    sian_subject_code = models.CharField(max_length=20, blank=True, default="", db_default="")
    # wave G (WG-F, G0-6, docs/specs/parere-ondata-g.md §3.3): the FatturaPA channel and regime: the
    # recipient code (7 characters, "0000000" when there is none) or the PEC; the fiscal regime
    # (RFxx) only when the customer is the seller (the self-invoice of art. 34 c. 6); when the
    # office last checked them with the customer (written by WG-F's services, read-only in the
    # API). For the STAFF only (CustomerSerializer.get_fields): never in public payloads, events
    # or the audit
    sdi_recipient_code = models.CharField(
        max_length=7, blank=True, default="", db_default="", validators=[sdi_recipient_code_validator]
    )
    pec = models.EmailField(blank=True, default="", db_default="")
    fiscal_regime_code = models.CharField(
        max_length=4, blank=True, default="", db_default="", validators=[fiscal_regime_code_validator]
    )
    einvoice_checked_at = models.DateTimeField(null=True, blank=True)
    # wave H (H0-2, §1.2 point 4): a trader of olives (commerciante, DM MASAF 18/9/2024): its deliveries
    # are checked against the six hours from its own purchase (``Weighing.trader_acquired_at``), a
    # warning only (the duty is the trader's). Written by WH-P's services
    is_olive_trader = models.BooleanField(default=False, db_default=False)
    # an operator of the oil trade without a SIAN code (a packer, a wholesaler): its purchase of bulk oil
    # needs no confirmation
    is_oil_operator = models.BooleanField(default=False, db_default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(sdi_recipient_code="") | models.Q(sdi_recipient_code__regex=r"^[A-Z0-9]{7}$"),
                name="customer_sdi_recipient_code",
            ),
            models.CheckConstraint(
                condition=models.Q(fiscal_regime_code="") | models.Q(fiscal_regime_code__regex=r"^RF[0-9]{2}$"),
                name="customer_fiscal_regime_code",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.customer_number} - {self.full_name}"


class Campaign(models.Model):
    """Olive-oil marketing campaign as used by the SIAN registry: 1 July – 30 June.

    Queue numbers restart in every campaign. Exactly one campaign is current; when the
    date moves past its end the next one is opened automatically (``Campaign.current``).
    Not to be confused with the "campagna di raccolta" printed on labels.
    """

    label = models.CharField(max_length=16, unique=True)  # e.g. "2026/27"
    start_date = models.DateField()
    end_date = models.DateField()
    is_current = models.BooleanField(default=False)
    # prudent (high) yield % of the campaign for the self-use forecast (ADM-1): never to the SIAN
    forecast_yield_percent = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-start_date"]
        constraints = [
            models.UniqueConstraint(fields=["is_current"], condition=models.Q(is_current=True), name="uq_single_current_campaign"),
        ]

    def __str__(self) -> str:
        return self.label

    @staticmethod
    def bounds_for(day):
        from datetime import date

        start_year = day.year if day.month >= 7 else day.year - 1
        start = date(start_year, 7, 1)
        end = date(start_year + 1, 6, 30)
        return f"{start_year}/{(start_year + 1) % 100:02d}", start, end

    @classmethod
    def for_date(cls, day):
        label, start, end = cls.bounds_for(day)
        campaign, _ = cls.objects.get_or_create(label=label, defaults={"start_date": start, "end_date": end})
        return campaign

    @classmethod
    def current(cls):
        """The current campaign, rolling over to a new one after 30 June."""
        from django.db import transaction

        today = timezone.localdate()
        campaign = cls.objects.filter(is_current=True).first()
        if campaign is not None and campaign.start_date <= today <= campaign.end_date:
            return campaign
        with transaction.atomic():
            target = cls.for_date(today)
            cls.objects.filter(is_current=True).exclude(pk=target.pk).update(is_current=False)
            if not target.is_current:
                target.is_current = True
                target.save(update_fields=["is_current"])
            return target


class Counter(models.Model):
    """Named monotonic counters (queue numbers per campaign, queue positions, customer numbers).

    Values are allocated by ``oilmill.services.numbering.allocate`` under a row lock, so
    concurrent operations never get the same number (the old ``MAX()+1`` raced).
    """

    key = models.CharField(max_length=64, unique=True)
    value = models.PositiveBigIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)
    # the last number (and its date) issued by the previous program, declared by an administrator
    # before the first document of the counter: ``allocate`` never goes below it
    start_number = models.PositiveBigIntegerField(null=True, blank=True)
    start_date = models.DateField(null=True, blank=True)
    start_reason = models.CharField(max_length=300, blank=True, default="", db_default="")
    start_set_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    start_set_at = models.DateTimeField(null=True, blank=True)

    def __str__(self) -> str:
        return f"{self.key}={self.value}"


class QueueTicket(models.Model):
    STATUS_REGISTERED = "registered"
    STATUS_ACCEPTED = "accepted"
    STATUS_QUEUED = "queued"
    STATUS_MILLING = "milling"
    STATUS_COMPLETED = "completed"
    STATUS_COLLECTED = "collected"

    STATUS_CHOICES = [
        (STATUS_REGISTERED, "Registered"),
        (STATUS_ACCEPTED, "Accepted"),
        (STATUS_QUEUED, "Queued"),
        (STATUS_MILLING, "Milling"),
        (STATUS_COMPLETED, "Completed"),
        (STATUS_COLLECTED, "Collected"),
    ]

    # wave H (H0-1): ``third_party`` partite belong to their customer (one customer, N weighings); an
    # ``own`` partita is the mill's: no customer (``queue_ticket_account_customer``). Delivery and
    # molenda, charges, credits, the portal, the receipt PIN, the notices and the customer's fascicolo
    # are of the third-party partite only (``services.partita.is_third_party``: 409
    # ``own_partita_not_supported``). Set at the creation by the services, never by the API
    ACCOUNT_THIRD_PARTY = ACCOUNT_THIRD_PARTY
    ACCOUNT_OWN = ACCOUNT_OWN
    ACCOUNT_CHOICES = ACCOUNT_CHOICES

    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="queue_tickets")
    account = models.CharField(
        max_length=12, choices=ACCOUNT_CHOICES, default=ACCOUNT_THIRD_PARTY, db_default=ACCOUNT_THIRD_PARTY
    )
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_REGISTERED)
    # Ticket number shown to the customer: unique per campaign and never reused, also when
    # the ticket goes back to the queue (it keeps its number and moves to the end).
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="queue_tickets")
    queue_number = models.PositiveIntegerField()
    # Order of the queue (monotonic): re-queueing allocates a new position, not a new number.
    position = models.PositiveBigIntegerField(db_index=True)
    olives_kg = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    milling_due_date = models.DateTimeField(null=True, blank=True)
    # Charges of the partita (F3, services.pricing): closed = the automatic lines are
    # materialized and no line changes until an administrator reopens them.
    charges_closed_at = models.DateTimeField(null=True, blank=True)
    charges_closed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    # wave G (WG-S, docs/specs/parere-ondata-g.md §2.2): whether the customer keeps the pomace of the
    # partita (its kg: the ``customer_return`` PomaceMovement); null: the policy
    # ``pomace_ownership_default`` (the mill's, to be confirmed by the owner)
    customer_keeps_pomace = models.BooleanField(null=True, blank=True)
    # wave H (WH-B, docs/specs/parere-ondata-h.md §3.2 point 5): the booking the partita comes from,
    # linked by services.booking when the partita of a checked-in booking is created (the booking
    # becomes ``converted``); a removal of the partita gives the booking back to ``checked_in``.
    # Read only in the API
    booking = models.OneToOneField(
        "Booking", on_delete=models.SET_NULL, null=True, blank=True, related_name="queue_ticket"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["position", "id"]
        constraints = [
            models.UniqueConstraint(fields=["campaign", "queue_number"], name="uq_queue_number_per_campaign"),
            # wave H (H0-1): a third-party partita has its customer, an own one has none
            models.CheckConstraint(
                condition=models.Q(account=ACCOUNT_THIRD_PARTY, customer__isnull=False)
                | models.Q(account=ACCOUNT_OWN, customer__isnull=True),
                name="queue_ticket_account_customer",
            ),
        ]

    def save(self, *args, **kwargs):
        # New tickets get campaign, number and position from the locked counters, so every
        # creation path is race-free (it used to be MAX(queue_number)+1 in five places).
        # Allocation and INSERT share one transaction: a failed INSERT gives the numbers back.
        if not self._state.adding:
            return super().save(*args, **kwargs)
        from django.db import transaction

        from .services.numbering import next_position, next_queue_number

        with transaction.atomic():
            if self.campaign_id is None:
                self.campaign = Campaign.current()
            if not self.queue_number:
                self.queue_number = next_queue_number(self.campaign)
            if self.position is None:
                self.position = next_position()
            super().save(*args, **kwargs)


class MillingBatch(VersionedModel):
    """The milling of a partita and the oil it produced.

    Oil (F1): kilograms are the legal unit (SIAN), the litres come from the density in force
    when the oil was recorded, kept in ``oil_density_kg_per_l`` (changing the configuration
    never recomputes a recorded batch); ``oil_measured_unit`` is the unit actually measured
    ("" = no oil). Written only by ``oilmill.services.oil`` through the queue service.
    """

    UNIT_KG = "kg"
    UNIT_LITERS = "l"
    UNIT_CHOICES = [(UNIT_KG, "kg"), (UNIT_LITERS, "L")]

    ticket = models.OneToOneField(QueueTicket, on_delete=models.PROTECT, related_name="batch")
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    oil_liters = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    oil_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    oil_density_kg_per_l = models.DecimalField(max_digits=5, decimal_places=4, null=True, blank=True)
    oil_measured_unit = models.CharField(max_length=2, choices=UNIT_CHOICES, blank=True, default="", db_default="")
    # litres per kg of olives (3 decimals), kept for older clients: the yield % (oil kg /
    # olives kg) is computed (services.oil.yield_percent)
    oil_yield_l_per_kg = models.DecimalField(max_digits=6, decimal_places=3, null=True, blank=True)
    notes = models.TextField(blank=True)
    # Destination of the oil at the completion (ADM-2, written by services.stock): T0A, given
    # back at once, or T0B, stored in ``storage_tank``. "" = batches before wave E, read as T0A.
    SIAN_MODE_NONE = ""
    SIAN_MODE_T0A = "t0a"
    SIAN_MODE_T0B = "t0b"
    # wave H (H0-4): the milling of an own partita (conto proprio), its oil into a tank of the mill
    # (``own_milling_load``, the tank required as for T0B); registered with B3, or B0 + B1/B2 (WH-P)
    SIAN_MODE_OWN = "own"
    SIAN_MODE_CHOICES = [
        (SIAN_MODE_NONE, "Not recorded"), (SIAN_MODE_T0A, "T0A"), (SIAN_MODE_T0B, "T0B"), (SIAN_MODE_OWN, "Own account"),
    ]
    sian_mode = models.CharField(max_length=3, choices=SIAN_MODE_CHOICES, blank=True, default="", db_default="")
    storage_tank = models.ForeignKey(
        "StorageTank", on_delete=models.PROTECT, null=True, blank=True, related_name="milling_batches"
    )
    # wave G (G0-2, docs/specs/parere-ondata-g.md §0): the line that milled it; null for the
    # batches before wave G or when nobody said it (the services read ``ProcessingLine.for_batch``)
    line = models.ForeignKey(
        "ProcessingLine", on_delete=models.PROTECT, null=True, blank=True, related_name="milling_batches"
    )
    # wave G (WG-Q, §1.2): whether the oil may carry an "a freddo" mention (Reg. UE 2022/2104
    # art. 10 lett. a/b), computed by services.quality at the completion and at every new reading:
    # the highest reading in the milling's window (°C, one decimal) and the reasons of a
    # ``not_eligible`` (codes only, e.g. ``no_readings``, ``max_at_or_above``)
    COLD_UNKNOWN = "unknown"
    COLD_ELIGIBLE = "eligible"
    COLD_NOT_ELIGIBLE = "not_eligible"
    COLD_STATUS_CHOICES = [(COLD_UNKNOWN, "Unknown"), (COLD_ELIGIBLE, "Eligible"), (COLD_NOT_ELIGIBLE, "Not eligible")]
    cold_status = models.CharField(
        max_length=12, choices=COLD_STATUS_CHOICES, default=COLD_UNKNOWN, db_default=COLD_UNKNOWN
    )
    cold_max_c = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    cold_reasons = models.JSONField(default=list, db_default=[], blank=True)
    # WH-P (migration 0114): the codes of an own milling, chosen at its completion and kept
    # (``own_milling_codes``; a DOP/IGP provenance is always ``b3``, guida v6 p. 64); "" for the others
    OWN_CODES_B3 = "b3"
    OWN_CODES_B0_B2 = "b0_b2"
    OWN_CODES_CHOICES = [("", "Not an own milling"), (OWN_CODES_B3, "B3"), (OWN_CODES_B0_B2, "B0 and B2")]
    own_codes = models.CharField(max_length=6, choices=OWN_CODES_CHOICES, blank=True, default="", db_default="")

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(sian_mode="t0b") | models.Q(storage_tank__isnull=False), name="milling_batch_t0b_tank"
            ),
            # wave H (H0-4): the oil of an own milling is always in a tank of the mill
            models.CheckConstraint(
                condition=~models.Q(sian_mode="own") | models.Q(storage_tank__isnull=False), name="milling_batch_own_tank"
            ),
            # wave G: an eligible milling has its highest reading
            models.CheckConstraint(
                condition=~models.Q(cold_status="eligible") | models.Q(cold_max_c__isnull=False),
                name="milling_batch_cold_eligible_has_max",
            ),
        ]


class StorageTank(models.Model):
    STATUS_AVAILABLE = "available"
    STATUS_IN_USE = "in_use"
    STATUS_MAINTENANCE = "maintenance"
    STATUS_FULL = "full"

    STATUS_CHOICES = [
        (STATUS_AVAILABLE, "Available"),
        (STATUS_IN_USE, "In Use"),
        (STATUS_MAINTENANCE, "Maintenance"),
        (STATUS_FULL, "Full"),
    ]

    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=120)
    capacity_liters = models.DecimalField(max_digits=10, decimal_places=2)
    material = models.CharField(max_length=80, blank=True)
    location = models.CharField(max_length=120, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_AVAILABLE)
    notes = models.TextField(blank=True)
    # ADM-2: the code of the container at the SIAN (ANAGSILO); a retired tank takes no loads
    sian_code = models.CharField(max_length=20, blank=True, default="", db_default="")
    retired_at = models.DateTimeField(null=True, blank=True)
    # wave F (ADM-4): the capacity in kg the SIAN container registry (ANAGSILO) asks for
    capacity_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    # wave G (WG-Q, §1.2): the tank's sign (cartello, art. 5-bis DM 23/12/2013) as last printed: when
    # and with what (code, capacity, category, origin, organic, optional mentions). A classification,
    # a load that changes the qualification or a transfer makes it outdated until it is printed
    # again. Codes and quantities only, never a name
    sign_printed_at = models.DateTimeField(null=True, blank=True)
    sign_snapshot = models.JSONField(null=True, blank=True)
    # wave H (H0-4): whose oil the tank is meant for: ``any`` (default), ``own`` (the mill's) or
    # ``third_party`` (the customers'); a load of the other kind is a confirmation
    # (``tank_reserved_mismatch``, WH-P), never a block
    RESERVED_ANY = "any"
    RESERVED_OWN = ACCOUNT_OWN
    RESERVED_THIRD_PARTY = ACCOUNT_THIRD_PARTY
    RESERVED_CHOICES = [(RESERVED_ANY, "Any oil"), (RESERVED_OWN, "The mill's oil"), (RESERVED_THIRD_PARTY, "Customers' oil")]
    reserved_for = models.CharField(max_length=12, choices=RESERVED_CHOICES, default=RESERVED_ANY, db_default=RESERVED_ANY)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["code"]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"

    @property
    def current_liters(self):
        total = 0
        for movement in self.movements.all():
            total += movement.signed_liters
        return total

    @property
    def fill_percentage(self):
        if not self.capacity_liters:
            return 0
        return (self.current_liters / self.capacity_liters) * 100


class TankMovement(models.Model):
    """A movement of oil in a tank.

    Wave E (ADM-2, §4.2) adds the owner (a customer, or null for the mill), the kilos, the
    kind and the direction; ``stock.move`` becomes the only writer and the movements become
    immutable (a mistake is reversed, never deleted). For the new kinds ``movement_type`` is
    ``load`` (direction 1) or ``unload`` (−1) and ``liters`` is never negative.

    ``legacy`` rows (Phase 1 and the generic API until ADM-2 replaces it) keep the sign in the
    liters of an ``adjustment``; migration 0064 moved a negative adjustment's sign to
    ``direction`` (liters in absolute value) and filled kilos, owner and partita from the
    batch. ``signed_liters`` reads both forms."""

    TYPE_LOAD = "load"
    TYPE_UNLOAD = "unload"
    TYPE_ADJUSTMENT = "adjustment"

    MOVEMENT_CHOICES = [
        (TYPE_LOAD, "Load"),
        (TYPE_UNLOAD, "Unload"),
        (TYPE_ADJUSTMENT, "Adjustment"),
    ]

    KIND_LEGACY = "legacy"
    KIND_MILLING_LOAD = "milling_load"
    KIND_MOLENDA_UNLOAD = "molenda_unload"
    KIND_MOLENDA_LOAD = "molenda_load"
    KIND_RETURN_BULK = "return_bulk"
    KIND_TRANSFER_OUT = "transfer_out"
    KIND_TRANSFER_IN = "transfer_in"
    KIND_LOSS = "loss"
    KIND_OPENING_BALANCE = "opening_balance"
    KIND_CORRECTION = "correction"
    KIND_REVERSAL = "reversal"
    KIND_BOTTLING_UNLOAD = "bottling_unload"  # ADM-3 (wave F)
    # wave H (H0-4, docs/specs/parere-ondata-h.md §0): the mill's own oil, each kind a fact with its code
    # (written by WH-P's services through services.stock; ``owner`` null = the mill)
    KIND_OWN_MILLING_LOAD = "own_milling_load"  # the oil of an own milling (B1/B2/B3)
    KIND_PURCHASE_LOAD = "purchase_load"  # bulk oil bought (C0/C1/C2 by the supplier's area)
    KIND_SOLD_TO_MILL_UNLOAD = "sold_to_mill_unload"  # a customer's oil bought by the mill (T6, or with the T0A)
    KIND_SALE_UNLOAD = "sale_unload"  # bulk oil sold (S1/S2/S3, S5 to a third party's deposit)
    KIND_SITE_TRANSFER_OUT = "site_transfer_out"  # to another establishment of the company (S4)
    KIND_SELF_USE_UNLOAD = "self_use_unload"  # self-consumption (S8)
    KIND_OTHER_USE_UNLOAD = "other_use_unload"  # other internal uses (S7)
    KIND_CUSTOMER_RETURN_LOAD = "customer_return_load"  # bulk oil given back by a buyer (C7)
    KIND_SUPPLIER_RETURN_UNLOAD = "supplier_return_unload"  # bulk oil given back to the supplier (S10)
    KIND_SURPLUS = "surplus"  # an inventory surplus (SS; the code was seeded by 0082, no movement made it)
    # wave H (WH-E, §4.2 point 8): the packaged oil of a lot of the mill emptied back into a tank (X), the
    # load of its ``FinishedGoodsMovement`` ``emptying``; reversed only through it
    KIND_EMPTYING_LOAD = "emptying_load"
    KIND_CHOICES = [
        (KIND_LEGACY, "Legacy"),
        (KIND_MILLING_LOAD, "Milling load (T0B)"),
        (KIND_MOLENDA_UNLOAD, "Molenda unload"),
        (KIND_MOLENDA_LOAD, "Molenda load"),
        (KIND_RETURN_BULK, "Bulk return"),
        (KIND_TRANSFER_OUT, "Transfer out"),
        (KIND_TRANSFER_IN, "Transfer in"),
        (KIND_LOSS, "Loss"),
        (KIND_OPENING_BALANCE, "Opening balance"),
        (KIND_CORRECTION, "Oil correction"),
        (KIND_REVERSAL, "Reversal"),
        (KIND_BOTTLING_UNLOAD, "Bottling unload"),
        (KIND_OWN_MILLING_LOAD, "Own milling load"),
        (KIND_PURCHASE_LOAD, "Purchase load"),
        (KIND_SOLD_TO_MILL_UNLOAD, "Customer's oil bought by the mill"),
        (KIND_SALE_UNLOAD, "Bulk sale unload"),
        (KIND_SITE_TRANSFER_OUT, "Transfer to another establishment"),
        (KIND_SELF_USE_UNLOAD, "Self-consumption"),
        (KIND_OTHER_USE_UNLOAD, "Other internal use"),
        (KIND_CUSTOMER_RETURN_LOAD, "Bulk oil returned by a buyer"),
        (KIND_SUPPLIER_RETURN_UNLOAD, "Bulk oil returned to the supplier"),
        (KIND_SURPLUS, "Inventory surplus"),
        (KIND_EMPTYING_LOAD, "Packaged oil emptied back to bulk (X)"),
    ]
    DIRECTION_IN = 1
    DIRECTION_OUT = -1
    DIRECTION_CHOICES = [(DIRECTION_IN, "In"), (DIRECTION_OUT, "Out")]

    # PROTECT: deleting a tank used to delete its movements, i.e. the oil traceability.
    storage_tank = models.ForeignKey(StorageTank, on_delete=models.PROTECT, related_name="movements")
    milling_batch = models.ForeignKey(MillingBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name="tank_movements")
    movement_type = models.CharField(max_length=20, choices=MOVEMENT_CHOICES)
    liters = models.DecimalField(max_digits=10, decimal_places=2)
    moved_at = models.DateTimeField(default=timezone.now)
    notes = models.TextField(blank=True)
    # 24 (wave H): ``supplier_return_unload`` has 22 characters
    kind = models.CharField(max_length=24, choices=KIND_CHOICES, default=KIND_LEGACY, db_default=KIND_LEGACY)
    direction = models.SmallIntegerField(choices=DIRECTION_CHOICES, default=DIRECTION_IN, db_default=DIRECTION_IN)
    owner = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="tank_movements")  # null: the mill
    kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)  # null only for legacy rows
    density_kg_per_l = models.DecimalField(max_digits=5, decimal_places=4, null=True, blank=True)
    ticket = models.ForeignKey(QueueTicket, on_delete=models.PROTECT, null=True, blank=True, related_name="tank_movements")
    # SET_NULL: the delivery's undo deletes the OilSettlement, its movements stay (reversed)
    settlement = models.ForeignKey("OilSettlement", on_delete=models.SET_NULL, null=True, blank=True, related_name="movements")
    correction = models.ForeignKey("OilCorrection", on_delete=models.PROTECT, null=True, blank=True, related_name="tank_movements")
    reverses = models.OneToOneField("self", on_delete=models.PROTECT, null=True, blank=True, related_name="reversed_by")
    pair = models.ForeignKey("self", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")  # transfer out/in
    reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    document_ref = models.CharField(max_length=60, blank=True, default="", db_default="")
    # the provenance (F2) of oil that comes without a partita (a ``transfer_in``): the groups
    # ``[[is_organic, certification, certification_name], ...]`` of the owner's oil in the source
    # tank; null for the other movements, whose provenance is their partita's (services.stock)
    origin_keys = models.JSONField(null=True, blank=True)
    # a load that mixed oil of different provenance in the tank (BIO, DOP/IGP with other oil,
    # domain review B5): the qualification of the whole tank after it, ``[[is_organic,
    # certification, certification_name]]`` (the most restrictive one: what every origin shares)
    qualification_after = models.JSONField(null=True, blank=True)
    # wave G (WG-Q, §1.2): the "a freddo" qualification of the destination tank after a load or a
    # transfer, ``{"cold_extraction": bool, "first_cold_pressing": bool}``: a mix of oil that has it
    # with oil that has not gives false (``cold_lost_mixing``). Null: not computed (the other
    # movements and every movement before wave G). Kept apart from ``qualification_after``, whose
    # shape does not change
    cold_after = models.JSONField(null=True, blank=True)
    # fix round of wave G (Q-4): the category the register had for the oil of an ``opening_balance``
    # (oil_categories; "" not said: "in attesa", as the register's base without a category), so the
    # classification deadlines know whether it still waits for one. Empty for the other kinds
    opening_category = models.CharField(max_length=16, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["-moved_at"]
        constraints = [
            models.CheckConstraint(condition=models.Q(direction__in=[1, -1]), name="tank_movement_direction"),
            models.CheckConstraint(
                # kg IS NOT NULL: in SQL a NULL kg would pass "kg > 0" (null only for legacy rows)
                condition=models.Q(kind="legacy") | models.Q(kg__isnull=False, kg__gt=0, liters__gte=0),
                name="tank_movement_quantities",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind="reversal") | models.Q(reverses__isnull=False), name="tank_movement_reversal_target"
            ),
        ]
        indexes = [
            models.Index(fields=["storage_tank", "owner"], name="tank_movement_tank_owner"),
            models.Index(fields=["owner", "moved_at"], name="tank_movement_owner_moved"),
        ]

    def __str__(self) -> str:
        return f"{self.storage_tank.code} {self.movement_type} {self.liters}L"

    @property
    def signed_liters(self):
        """The litres with their sign: + loads, − unloads; an adjustment keeps the sign of its
        litres (legacy) times its direction (0064 moved a negative sign there)."""
        if self.movement_type == self.TYPE_LOAD:
            return self.liters
        if self.movement_type == self.TYPE_UNLOAD:
            return -self.liters
        return self.liters * self.direction

    @property
    def api_liters(self):
        """The litres as the generic movements API shows them (before ADM-2): an adjustment
        with its sign, loads and unloads as recorded."""
        if self.movement_type == self.TYPE_ADJUSTMENT:
            return self.liters * self.direction
        return self.liters


class UserProfile(models.Model):
    ROLE_SUPERUSER = "superuser"
    ROLE_ADMIN = "admin"
    ROLE_OFFICE = "office"
    ROLE_TABLET = "tablet"
    ROLE_FORKLIFT = "forklift"
    ROLE_VIEWER = "viewer"

    ROLE_CHOICES = [
        (ROLE_SUPERUSER, "Superuser"),
        (ROLE_ADMIN, "Administrator"),
        (ROLE_OFFICE, "Office Staff"),
        (ROLE_TABLET, "Tablet Operator"),
        (ROLE_FORKLIFT, "Forklift Operator"),
        (ROLE_VIEWER, "Viewer"),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="profile")
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default=ROLE_VIEWER)
    is_active = models.BooleanField(default=True)
    notification_preferences = models.JSONField(default=list, blank=True)
    auto_close_fullscreen_views = models.BooleanField(null=True, blank=True, default=None)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["user__username"]

    def __str__(self) -> str:
        return f"{self.user.username} ({self.role})"

    def get_default_auto_close_fullscreen_views(self) -> bool:
        # Admin/superuser/office keep fullscreen auto-close disabled by default.
        return self.role not in {self.ROLE_SUPERUSER, self.ROLE_ADMIN, self.ROLE_OFFICE}

    def get_auto_close_fullscreen_views(self) -> bool:
        if self.auto_close_fullscreen_views is None:
            return self.get_default_auto_close_fullscreen_views()
        return bool(self.auto_close_fullscreen_views)


class SSOIdentity(models.Model):
    """A person's identity at an OpenID Connect provider, linked to one local account.

    Keyed by (issuer, subject): a ``sub`` is unique only within its issuer (OIDC Core
    §2), so the pair is what identifies a person, never the email. Written only by
    ``services.sso``: at the first SSO login of a new account, or once the person has proved
    the local account's password (``confirm_link``). It replaces
    ``UserProfile.oidc_subject`` (migration 0057), whose links came from the insecure flow of
    Phase 1 and are not carried over.

    ``user`` is CASCADE: the link means nothing without the account. One account may have
    identities at more than one issuer (a provider migration).
    """

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="sso_identities")
    issuer = models.CharField(max_length=255)
    subject = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)
    last_login_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["id"]
        verbose_name = "SSO identity"
        verbose_name_plural = "SSO identities"
        constraints = [
            models.UniqueConstraint(fields=["issuer", "subject"], name="sso_identity_issuer_subject_unique"),
        ]

    def __str__(self) -> str:
        return f"{self.user.username} @ {self.issuer}"


class AuditEvent(models.Model):
    """Append-only operational history (read-only in the Django admin).

    ``actor`` is who did it (user or device service user, ``actor_username`` keeps the name
    if the account is deleted); ``target_type``/``target_id`` what was touched; ``before``
    and ``after`` the relevant state. ``undoable``/``undone_at`` support state-checked undo.
    Payloads must not contain personal data (names, tax codes, phones, addresses).
    """

    ACTOR_USER = "user"
    ACTOR_DEVICE = "device"
    ACTOR_ANONYMOUS = "anonymous"  # public endpoints
    ACTOR_SYSTEM = "system"  # no request: tasks, commands, migrations
    # technical events expire after AppConfiguration.audit_history_days; regulatory ones are never
    # purged automatically (oilmill.audit_retention)
    RETENTION_TECHNICAL = "technical"
    RETENTION_REGULATORY = "regulatory"
    RETENTION_CHOICES = [(RETENTION_TECHNICAL, "Technical"), (RETENTION_REGULATORY, "Regulatory")]

    event_type = models.CharField(max_length=64)
    payload = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    actor = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="audit_events")
    actor_username = models.CharField(max_length=150, blank=True, db_default="", default="")
    actor_type = models.CharField(max_length=16, blank=True, db_default="", default="")
    target_type = models.CharField(max_length=64, blank=True, db_default="", default="")
    target_id = models.CharField(max_length=64, blank=True, db_default="", default="")
    before = models.JSONField(null=True, blank=True)
    after = models.JSONField(null=True, blank=True)
    undoable = models.BooleanField(db_default=False, default=False)
    undone_at = models.DateTimeField(null=True, blank=True)
    retention_class = models.CharField(max_length=16, choices=RETENTION_CHOICES, db_default=RETENTION_REGULATORY)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["event_type", "created_at"], name="audit_event_type_created"),
            models.Index(fields=["target_type", "target_id", "created_at"], name="audit_target_created"),
            models.Index(fields=["retention_class", "created_at"], name="audit_retention_created"),
        ]


class Cultivar(models.Model):
    """Olive variety of a delivery (F2). Reference data seeded by migration 0051 and managed by
    the administrators: a cultivar in use is deactivated, never deleted (PROTECT)."""

    name = models.CharField(max_length=80, unique=True)
    is_active = models.BooleanField(default=True, db_default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Weighing(VersionedModel):
    """A delivery weighed at the scale, by the forklift or by hand.

    ``gross_kg - tare_kg = net_kg``; the tare comes from the crates (``box_count`` ×
    box tare) unless the source gives it. ``(source, source_ref)`` identifies the record
    at its producer: an ingest with the same pair is a duplicate, never a new weighing.
    """

    HARVEST_HAND = "hand"
    HARVEST_MECHANICAL = "mechanical"
    HARVEST_GROUND = "ground"
    HARVEST_METHOD_CHOICES = [(HARVEST_HAND, "Hand"), (HARVEST_MECHANICAL, "Mechanical"), (HARVEST_GROUND, "Ground")]
    CERTIFICATION_DOP = "dop"
    CERTIFICATION_IGP = "igp"
    CERTIFICATION_CHOICES = [(CERTIFICATION_DOP, "DOP"), (CERTIFICATION_IGP, "IGP")]

    # PROTECT (still nullable: "da assegnare"): deleting a customer used to orphan billed weighings.
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="weighings")
    source = models.CharField(max_length=40)
    source_ref = models.CharField(max_length=120, blank=True, default="")
    occurred_at = models.DateTimeField()
    gross_kg = models.DecimalField(max_digits=10, decimal_places=3, null=True, blank=True)
    box_count = models.PositiveSmallIntegerField(null=True, blank=True)
    net_kg = models.DecimalField(max_digits=10, decimal_places=3)
    # Applied milling price (€/kg, 4 decimals: 13.50 €/q.le is exactly 0.1350 €/kg), set at
    # validation from services.pricing. If null, fallback to app config price.
    applied_price_per_kg = models.DecimalField(max_digits=10, decimal_places=4, null=True, blank=True)
    # "auto": the price list of the customer and the day, recomputed until the validation; "manual":
    # typed by the office, never recomputed (services.weighings)
    PRICE_AUTO = "auto"
    PRICE_MANUAL = "manual"
    PRICE_SOURCE_CHOICES = [(PRICE_AUTO, "Price list"), (PRICE_MANUAL, "Set by hand")]
    price_source = models.CharField(max_length=6, choices=PRICE_SOURCE_CHOICES, default=PRICE_AUTO, db_default=PRICE_AUTO)
    tare_kg = models.DecimalField(max_digits=10, decimal_places=3, null=True, blank=True)
    movement_type = models.PositiveSmallIntegerField(default=1)
    raw = models.JSONField(default=dict)
    is_validated = models.BooleanField(default=False)
    validated_at = models.DateTimeField(null=True, blank=True)
    validated_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="validated_weighings",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # Partita: the queue ticket this delivery is milled in. A partita groups N weighings of
    # one customer (the invariant is enforced by oilmill.services.partita). Removing the
    # ticket gives the weighings back to the suggestions.
    queue_ticket = models.ForeignKey(
        "QueueTicket", on_delete=models.SET_NULL, null=True, blank=True, related_name="weighings"
    )
    # Provenance (F2), written by services.provenance. Organic farming and certification are
    # the partita's group key: a partita never mixes them (services.partita).
    cultivar = models.ForeignKey(Cultivar, on_delete=models.PROTECT, null=True, blank=True, related_name="weighings")
    harvest_date = models.DateField(null=True, blank=True)
    harvest_method = models.CharField(
        max_length=12, choices=HARVEST_METHOD_CHOICES, blank=True, default="", db_default=""
    )
    is_organic = models.BooleanField(default=False, db_default=False)
    certification = models.CharField(max_length=3, choices=CERTIFICATION_CHOICES, blank=True, default="", db_default="")
    certification_name = models.CharField(max_length=120, blank=True, default="", db_default="")  # e.g. "Terra di Bari"
    # Transport document of the customer for the olives (R12, ADM-1), written by its endpoint.
    customer_document_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    customer_document_date = models.DateField(null=True, blank=True)
    # wave H (H0-2): whose the olives of the delivery are: ``third_party`` (default, milled for the
    # customer) or ``own`` (bought, contributed by a member or the mill's own harvest: an
    # ``OliveIntake`` with its A1/AP, born at the validation, WH-P). Its partita has the same account.
    # Set by the services, read-only in the API
    ACCOUNT_THIRD_PARTY = ACCOUNT_THIRD_PARTY
    ACCOUNT_OWN = ACCOUNT_OWN
    account = models.CharField(
        max_length=12, choices=ACCOUNT_CHOICES, default=ACCOUNT_THIRD_PARTY, db_default=ACCOUNT_THIRD_PARTY
    )
    # when the trader (``Customer.is_olive_trader``) acquired these olives from the growers (the first
    # acquisition of a lot made of several): the six hours of DM MASAF 18/9/2024 art. 1 c. 2 run from
    # it, rounded up to the hour (allegato 1). Null: not said (``trader_time_missing``, WH-P)
    trader_acquired_at = models.DateTimeField(null=True, blank=True)
    # wave H, WH-C (migration 0121, §2.2 point 1): a cooperative member's delivery as the office chose it
    # before the validation: ``contribution`` (conferimento: the olives become the cooperative's, account
    # ``own``, an ``OliveIntake`` of kind ``contribution``) or ``service`` (milled for the member, conto
    # terzi); "" when nobody chose, so the member's default of the campaign applies at the validation
    # (``MemberCommitment.delivery_mode``, else ``AdminPolicy.member_delivery_default``). Written by
    # services.cooperative only, read-only in the API
    MEMBER_DELIVERY_CONTRIBUTION = "contribution"
    MEMBER_DELIVERY_SERVICE = "service"
    MEMBER_DELIVERY_CHOICES = [
        ("", "The member's default"), (MEMBER_DELIVERY_CONTRIBUTION, "Contribution"), (MEMBER_DELIVERY_SERVICE, "Service"),
    ]
    member_delivery = models.CharField(
        max_length=12, choices=MEMBER_DELIVERY_CHOICES, blank=True, default="", db_default=""
    )

    class Meta:
        ordering = ["-occurred_at"]
        constraints = [
            # dropped in migration 0016 and restored after deduplicating (0045)
            models.UniqueConstraint(
                fields=["source", "source_ref"], condition=~models.Q(source_ref=""), name="uq_weighing_source_ref"
            ),
        ]
        indexes = [models.Index(fields=["occurred_at"], name="weighing_occurred_at")]  # campaign ranges (F7)


class WeighingParcel(models.Model):
    """Cadastral parcel the olives of a delivery come from (F2): ISTAT municipality code,
    section, sheet (foglio) and parcel (particella). Traceability data: never on public
    endpoints, the customer portal or websocket payloads."""

    weighing = models.ForeignKey(Weighing, on_delete=models.CASCADE, related_name="parcels")
    comune_code = models.CharField(max_length=6)
    sezione = models.CharField(max_length=4, blank=True, default="", db_default="")
    foglio = models.CharField(max_length=8)
    particella = models.CharField(max_length=12)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(
                fields=["weighing", "comune_code", "sezione", "foglio", "particella"], name="uq_weighing_parcel"
            ),
        ]


class WeighingConfiguration(models.Model):
    box_tare_kg = models.DecimalField(max_digits=10, decimal_places=3, default="5.500")
    single_box_weight_limit_kg = models.DecimalField(max_digits=10, decimal_places=3, default="150.000")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Weighing Configuration"
        verbose_name_plural = "Weighing Configurations"

    @classmethod
    def get_current(cls):
        config = cls.objects.first()
        if config is None:
            config = cls.objects.create()
        return config

    def box_count_for(self, gross_kg) -> int:
        """Crates of a load when the operator did not count them: ceil(gross / limit), min 1."""
        from decimal import ROUND_UP

        gross = Decimal(str(gross_kg))
        limit = Decimal(str(self.single_box_weight_limit_kg))
        if limit <= 0 or gross <= limit:
            return 1
        return int((gross / limit).to_integral_value(rounding=ROUND_UP))

    def calculate_tare(self, gross_kg, box_count=None):
        """Tare of ``box_count`` crates (default: crates computed from the gross weight)."""
        box_tare = Decimal(str(self.box_tare_kg))
        if gross_kg is None:
            return box_tare
        boxes = max(int(box_count), 1) if box_count is not None else self.box_count_for(gross_kg)
        return box_tare * boxes


class PriceList(models.Model):
    """Dated list of the mill's prices (F3): the list in force on a day is the one with the
    latest ``valid_from`` not after it (services.pricing). Without any list the milling price
    comes from AppConfiguration, as before Phase 2. It also holds the molenda parameters (F6).
    Whether its prices include VAT is the policy ``AdminPolicy.price_list_vat_mode`` (review C2)."""

    MOLENDA_PERCENT = "percent"  # a percentage of the oil produced
    MOLENDA_VALUE = "value"  # the amount converted at a value of the oil per kg
    MOLENDA_QUINTAL = "quintal"  # kg of oil per quintal of olives milled (domain review B7)
    MOLENDA_MODE_CHOICES = [
        (MOLENDA_PERCENT, "Percentage of the oil"),
        (MOLENDA_VALUE, "Value of the oil"),
        (MOLENDA_QUINTAL, "Kg of oil per quintal of olives"),
    ]

    name = models.CharField(max_length=80)
    valid_from = models.DateField(unique=True)
    notes = models.TextField(blank=True, default="")
    molenda_mode = models.CharField(max_length=8, choices=MOLENDA_MODE_CHOICES, blank=True, default="", db_default="")
    molenda_percent = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    oil_value_per_kg = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    molenda_kg_per_quintal = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        ordering = ["-valid_from"]

    def __str__(self) -> str:
        return f"{self.name} ({self.valid_from})"


class PriceListItem(models.Model):
    """A priced service of a list (F3): price per unit for members and non-members (4
    decimals), optional minimum (quantity in the item's unit, or amount), ``auto_apply`` lines
    computed on the partita's kilos. At most one active milling item per list. ``vat_rate``
    (percent, review C2): null takes the default rate in force (``RegulatoryThreshold``
    ``DEFAULT_VAT_RATE``); whether the prices include it is the policy
    ``AdminPolicy.price_list_vat_mode``."""

    KIND_MILLING = "milling"
    KIND_WASHING = "washing"
    KIND_DEFOLIATION = "defoliation"
    KIND_STORAGE = "storage"
    KIND_CONTAINER = "container"
    KIND_OTHER = "other"
    KIND_BY_PRODUCT = "by_product"  # wave F (ADM-6): the price of a by-product, ``by_product`` set
    # wave H (H0-10): the gross price of a finished product of the mill (an article, ``product_article``
    # set) sold at the counter (WH-R) or wholesale (WH-E)
    KIND_FINISHED_PRODUCT = "finished_product"
    KIND_CHOICES = [
        (KIND_MILLING, "Milling"),
        (KIND_WASHING, "Washing"),
        (KIND_DEFOLIATION, "Defoliation"),
        (KIND_STORAGE, "Storage"),
        (KIND_CONTAINER, "Container"),
        (KIND_OTHER, "Other"),
        (KIND_BY_PRODUCT, "By-product"),
        (KIND_FINISHED_PRODUCT, "Finished product"),
    ]
    UNIT_KG = "kg"
    UNIT_QUINTAL = "quintal"
    UNIT_HOUR = "hour"
    UNIT_PIECE = "piece"
    UNIT_FLAT = "flat"
    UNIT_KG_MONTH = "kg_month"
    UNIT_CHOICES = [
        (UNIT_KG, "kg"),
        (UNIT_QUINTAL, "Quintal"),
        (UNIT_HOUR, "Hour"),
        (UNIT_PIECE, "Piece"),
        (UNIT_FLAT, "Flat rate"),
        (UNIT_KG_MONTH, "kg per month"),
    ]

    price_list = models.ForeignKey(PriceList, on_delete=models.CASCADE, related_name="items")
    kind = models.CharField(max_length=16, choices=KIND_CHOICES)
    code = models.CharField(max_length=32)
    name = models.CharField(max_length=120)
    unit = models.CharField(max_length=10, choices=UNIT_CHOICES)
    price_member = models.DecimalField(max_digits=10, decimal_places=4)
    price_non_member = models.DecimalField(max_digits=10, decimal_places=4)
    minimum_quantity = models.DecimalField(max_digits=10, decimal_places=3, null=True, blank=True)
    minimum_amount = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    auto_apply = models.BooleanField(default=False, db_default=False)
    is_active = models.BooleanField(default=True, db_default=True)
    position = models.PositiveSmallIntegerField(default=0, db_default=0)
    vat_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    # wave F (ADM-6): the by-product a ``by_product`` item prices; required with that kind
    # (validated by the price list service, not by a constraint)
    by_product = models.ForeignKey(
        "ByProduct", on_delete=models.PROTECT, null=True, blank=True, related_name="price_list_items"
    )
    # wave H (H0-10): the article a ``finished_product`` item prices (validated by the price list
    # service, as ``by_product``; WH-R reads it)
    product_article = models.ForeignKey(
        "ProductArticle", on_delete=models.PROTECT, null=True, blank=True, related_name="price_list_items"
    )

    class Meta:
        ordering = ["position", "id"]
        constraints = [
            models.UniqueConstraint(fields=["price_list", "code"], name="uq_price_list_item_code"),
            models.UniqueConstraint(
                fields=["price_list"],
                condition=models.Q(kind="milling", is_active=True),
                name="uq_price_list_active_milling",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class PartitaCharge(models.Model):
    """A charge line of a partita (F3): automatic (milling, minimum top-up, ``auto_apply``
    items; materialized when the charges close) or added by hand. Description, unit and price
    are a snapshot, so later list changes never alter it; ``settled_in_oil`` marks the lines
    paid with the molenda (F6). ``item`` is null only for a line not priced by a list (the
    AppConfiguration fallback). ``vat_rate`` and ``vat_included`` are the VAT of the line frozen
    when the charges close (review C2; null while open: computed from the item, the default
    rate and the policy)."""

    ticket = models.ForeignKey(QueueTicket, on_delete=models.CASCADE, related_name="charges")
    item = models.ForeignKey(PriceListItem, on_delete=models.PROTECT, null=True, blank=True, related_name="charges")
    description = models.CharField(max_length=120)
    unit = models.CharField(max_length=10, choices=PriceListItem.UNIT_CHOICES)
    quantity = models.DecimalField(max_digits=10, decimal_places=3)
    unit_price = models.DecimalField(max_digits=10, decimal_places=4)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    is_automatic = models.BooleanField(default=False, db_default=False)
    minimum_applied = models.BooleanField(default=False, db_default=False)
    settled_in_oil = models.BooleanField(default=False, db_default=False)
    vat_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    vat_included = models.BooleanField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        ordering = ["id"]


class AppConfiguration(models.Model):
    """Settings of the installation (one row, ``get_current``).

    SSO (``services.sso``; written by ``manage.py configure_sso`` when the ``OILMILL_OIDC_*``
    variables are set): the provider's issuer and our client, the groups claim and the
    groups → role map applied at every login, the role of a person in no mapped group
    (empty: refused; never admin or superuser), whether new SSO accounts are created and
    whether the password login stays open. ``OILMILL_OIDC_ENABLED`` is the installation's
    kill switch on top of ``oidc_enabled``.
    """

    OIDC_DEFAULT_ROLE_CHOICES = [
        ("", "No role: refused"),
        (UserProfile.ROLE_VIEWER, "Viewer"),
        (UserProfile.ROLE_FORKLIFT, "Forklift Operator"),
        (UserProfile.ROLE_TABLET, "Tablet Operator"),
        (UserProfile.ROLE_OFFICE, "Office Staff"),
    ]

    mill_name = models.CharField(max_length=120, default="OilMill")
    mill_logo = models.FileField(upload_to="branding/", blank=True, null=True)
    # The brand colours, "#rrggbb" in lower case (AppConfigurationSerializer); empty: the UI's default palette
    BRAND_COLOR_FIELDS = {
        "primary": "brand_color_primary",
        "secondary": "brand_color_secondary",
        "background": "brand_color_background",
        "highlight": "brand_color_highlight",
        "text": "brand_color_text",
    }
    brand_color_primary = models.CharField(max_length=7, blank=True, default="", db_default="")
    brand_color_secondary = models.CharField(max_length=7, blank=True, default="", db_default="")
    brand_color_background = models.CharField(max_length=7, blank=True, default="", db_default="")
    brand_color_highlight = models.CharField(max_length=7, blank=True, default="", db_default="")
    brand_color_text = models.CharField(max_length=7, blank=True, default="", db_default="")
    # The mill's legal data, the sender of its documents (wave F, ADM-3: the DDT names the
    # "generalità del cedente", DPR 472/1996 art. 1 c. 3). Written by the administrators from the
    # settings; never in the public settings payload.
    legal_name = models.CharField(max_length=200, blank=True, default="", db_default="")
    registered_office = models.CharField(max_length=255, blank=True, default="", db_default="")
    plant_address = models.CharField(max_length=255, blank=True, default="", db_default="")
    vat_number = models.CharField(max_length=20, blank=True, default="", db_default="")
    tax_code = models.CharField(max_length=20, blank=True, default="", db_default="")
    # wave G (WG-F, G0-6, docs/specs/parere-ondata-g.md §3.3): the mill as the seller of its
    # FatturaPA (CedentePrestatore): the fiscal regime (RFxx, required to issue:
    # ``mill_fiscal_data_missing``), the REA block (the province of the register's office, the
    # number, the share capital, sole shareholder SU or several SM, in liquidation LS or not LN),
    # the IBAN of the payments and the mill's own channel to receive invoices. Written by the
    # administrators from the settings like the legal data; never in the public settings payload
    SOLE_SHAREHOLDER_CHOICES = [("", "Not said"), ("SU", "Sole shareholder"), ("SM", "Several shareholders")]
    LIQUIDATION_CHOICES = [("", "Not said"), ("LN", "Not in liquidation"), ("LS", "In liquidation")]
    fiscal_regime_code = models.CharField(
        max_length=4, blank=True, default="", db_default="", validators=[fiscal_regime_code_validator]
    )
    rea_office = models.CharField(max_length=2, blank=True, default="", db_default="", validators=[rea_office_validator])
    rea_number = models.CharField(max_length=20, blank=True, default="", db_default="")
    share_capital = models.DecimalField(
        max_digits=15, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(Decimal("0.00"))]
    )
    sole_shareholder = models.CharField(max_length=2, choices=SOLE_SHAREHOLDER_CHOICES, blank=True, default="", db_default="")
    liquidation_status = models.CharField(max_length=2, choices=LIQUIDATION_CHOICES, blank=True, default="", db_default="")
    iban = models.CharField(max_length=34, blank=True, default="", db_default="", validators=[validate_iban])
    sdi_recipient_code = models.CharField(
        max_length=7, blank=True, default="", db_default="", validators=[sdi_recipient_code_validator]
    )
    pec = models.EmailField(blank=True, default="", db_default="")
    # wave G (WG-F, §3.3): the mill's seat (Sede of CedentePrestatore) in the FatturaPA's own
    # fields: ``registered_office`` is a free text for the prints, the e-invoice needs the street,
    # the house number, the CAP, the comune, the province and the country apart
    # (``mill_fiscal_data_missing`` names the missing ones). Written by the administrators from the
    # settings like the other FatturaPA data
    seat_address = models.CharField(max_length=60, blank=True, default="", db_default="")
    seat_street_number = models.CharField(max_length=8, blank=True, default="", db_default="")
    seat_postal_code = models.CharField(
        max_length=5, blank=True, default="", db_default="",
        validators=[RegexValidator(r"^[0-9]{5}$", "CAP: cinque cifre.")],
    )
    seat_city = models.CharField(max_length=60, blank=True, default="", db_default="")
    seat_province = models.CharField(max_length=2, blank=True, default="", db_default="", validators=[rea_office_validator])
    seat_country_code = models.CharField(max_length=2, default="IT", db_default="IT", validators=[country_validator])
    oidc_enabled = models.BooleanField(default=False)
    oidc_provider_url = models.CharField(
        max_length=255,
        blank=True,
        default="",
        validators=[validate_http_url],
        help_text="Issuer URL of the OpenID Connect provider (the 'iss' of its tokens).",
    )
    oidc_client_id = models.CharField(max_length=255, blank=True, default="")
    oidc_client_secret = models.CharField(max_length=255, blank=True, default="")
    oidc_callback_url = models.CharField(
        max_length=255,
        blank=True,
        default="",
        validators=[validate_http_url],
        help_text="Redirect URI registered at the provider; empty: /api/v1/auth/oidc/callback/ of the request.",
    )
    oidc_login_redirect_url = models.CharField(max_length=255, blank=True, default="/")
    oidc_group_attribute = models.CharField(max_length=64, default="groups")
    oidc_scopes = models.CharField(max_length=255, default="openid email profile groups")
    oidc_role_map = models.JSONField(default=dict, blank=True)
    oidc_default_role = models.CharField(
        max_length=20,
        blank=True,
        default="",
        db_default="",
        choices=OIDC_DEFAULT_ROLE_CHOICES,
        help_text="Role of an SSO user in no mapped group; empty: the login is refused.",
    )
    # SSO behaviour policies
    oidc_allow_local_login = models.BooleanField(
        default=True,
        help_text="When SSO is enabled, also allow username/password login.",
    )
    oidc_auto_create_users = models.BooleanField(
        default=True,
        help_text="Automatically create new accounts for SSO users not yet in the system.",
    )
    milling_due_days = models.PositiveSmallIntegerField(default=4)
    milling_capacity = models.PositiveSmallIntegerField(default=1)
    expected_weighing_to_queue_minutes = models.DecimalField(max_digits=6, decimal_places=1, default=15)
    expected_queue_to_milling_minutes = models.DecimalField(max_digits=6, decimal_places=1, default=25)
    expected_milling_minutes = models.DecimalField(max_digits=6, decimal_places=1, default=50)
    expected_kg_per_hour = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    expected_kg_per_day = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    # Prices for milling (euro per kg)
    member_price_per_kg = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    non_member_price_per_kg = models.DecimalField(max_digits=8, decimal_places=2, default=0)
    # Oil (F1): density used to convert the oil recorded from now on (kg/L, guida SIAN
    # 0.916; each batch keeps the one it used) and the yield % below which the queue warns.
    oil_density_kg_per_l = models.DecimalField(
        max_digits=5,
        decimal_places=4,
        default=Decimal("0.9160"),
        db_default=Decimal("0.9160"),
        validators=[MinValueValidator(Decimal("0.8500")), MaxValueValidator(Decimal("0.9500"))],
    )
    expected_yield_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0")), MaxValueValidator(Decimal("100"))],
    )
    # the yield % (oil kg / olive kg) outside which a recording of the oil warns (a typo, not a refusal); null: no bound
    yield_warning_min_percent = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True, default=Decimal("8.00"), db_default=Decimal("8.00"),
        validators=[MinValueValidator(Decimal("0")), MaxValueValidator(Decimal("100"))],
    )
    yield_warning_max_percent = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True, default=Decimal("30.00"), db_default=Decimal("30.00"),
        validators=[MinValueValidator(Decimal("0")), MaxValueValidator(Decimal("100"))],
    )
    audit_history_days = models.PositiveSmallIntegerField(default=400)  # technical audit events only
    ARCHIVE_VIEW_DAYS = "days"
    ARCHIVE_VIEW_COUNT = "count"
    ARCHIVE_VIEW_CHOICES = [(ARCHIVE_VIEW_DAYS, "Days"), (ARCHIVE_VIEW_COUNT, "Count")]
    archived_view_mode = models.CharField(max_length=10, choices=ARCHIVE_VIEW_CHOICES, default=ARCHIVE_VIEW_DAYS)
    archived_view_limit = models.PositiveIntegerField(default=30)
    auto_enqueue_validated_weighings = models.BooleanField(default=False)
    # whether a later delivery joins its customer's partita still in the queue (services.queue): "same_day"
    # proposes it, and the automatic enqueue joins only a partita with a delivery of the same day; "ask"
    # proposes it, the automatic enqueue makes a new partita; "never" makes a new partita every time
    JOIN_SAME_DAY = "same_day"
    JOIN_ASK = "ask"
    JOIN_NEVER = "never"
    PARTITA_JOIN_CHOICES = [(JOIN_SAME_DAY, "Same day"), (JOIN_ASK, "Ask"), (JOIN_NEVER, "Never")]
    partita_join_mode = models.CharField(max_length=10, choices=PARTITA_JOIN_CHOICES, default=JOIN_SAME_DAY,
                                         db_default=JOIN_SAME_DAY)
    public_queue_carousel_enabled = models.BooleanField(default=True)
    public_queue_max_cards_per_page = models.PositiveSmallIntegerField(default=12)
    public_queue_carousel_seconds = models.PositiveSmallIntegerField(default=15)
    notification_email_enabled = models.BooleanField(default=False)
    notification_smtp_host = models.CharField(max_length=255, blank=True, default="")
    notification_smtp_port = models.PositiveIntegerField(default=587)
    notification_smtp_username = models.CharField(max_length=255, blank=True, default="")
    notification_smtp_password = models.CharField(max_length=255, blank=True, default="")
    notification_smtp_use_tls = models.BooleanField(default=True)
    notification_from_email = models.EmailField(blank=True, default="")
    notification_sms_enabled = models.BooleanField(default=False)
    notification_sms_webhook_url = models.URLField(blank=True, default="")
    notification_sms_auth_token = models.CharField(max_length=512, blank=True, default="")
    notification_sms_sender = models.CharField(max_length=64, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "App Configuration"
        verbose_name_plural = "App Configurations"
        constraints = [
            # wave G (G0-6)
            models.CheckConstraint(
                condition=models.Q(fiscal_regime_code="") | models.Q(fiscal_regime_code__regex=r"^RF[0-9]{2}$"),
                name="app_configuration_fiscal_regime_code",
            ),
            models.CheckConstraint(
                condition=models.Q(sdi_recipient_code="") | models.Q(sdi_recipient_code__regex=r"^[A-Z0-9]{7}$"),
                name="app_configuration_sdi_recipient_code",
            ),
            models.CheckConstraint(
                condition=models.Q(share_capital__isnull=True) | models.Q(share_capital__gte=0),
                name="app_configuration_share_capital_not_negative",
            ),
        ]

    @classmethod
    def get_current(cls):
        config = cls.objects.first()
        if config is None:
            config = cls.objects.create()
        return config

    def brand_colors(self):
        """The colours set, by their short name (``{"primary": "#a95a18"}``; ``{}``: the default palette)."""
        return {name: getattr(self, field) for name, field in self.BRAND_COLOR_FIELDS.items() if getattr(self, field)}


class AdminPolicy(models.Model):
    """The administrative policies of the installation (wave E, docs/specs/
    amministrazione-sian-pacchetti.md §1.3): one row, ``get_current()``.

    The fields are split in sections, one per package (``SECTIONS``): each package owns the
    ``GET``/``PATCH /api/v1/admin-policy/<section>/`` of its section. A ``*_roles`` field
    (``ROLE_FIELDS``) names one of two closed groups, ``admins`` or ``staff``: the server
    applies it with ``permissions.policy_roles(<field>)``, ``/api/v1/me/`` exposes it as
    ``policy_roles``. Every value has a ``db_default``. A policy may be stricter than the law,
    never looser: the legal values are ``RegulatoryThreshold`` rows, not fields here."""

    ROLES_ADMINS = "admins"
    ROLES_STAFF = "staff"
    ROLE_GROUP_CHOICES = [(ROLES_ADMINS, "Administrators"), (ROLES_STAFF, "Office staff")]

    # --- section "compliance" (ADM-1, §3.2) ---
    SELF_USE_WARN = "warn"
    SELF_USE_CONFIRM = "confirm"
    SELF_USE_BLOCK = "block"
    SELF_USE_POLICY_CHOICES = [(SELF_USE_WARN, "Warn"), (SELF_USE_CONFIRM, "Confirm with a reason"), (SELF_USE_BLOCK, "Block")]
    FORECAST_HISTORY = "history"
    FORECAST_MANUAL = "manual"
    FORECAST_MODE_CHOICES = [(FORECAST_HISTORY, "From the history"), (FORECAST_MANUAL, "Manual")]
    OIL_LOCK_DELIVERY = "delivery"
    OIL_LOCK_COMPLETION = "completion"
    OIL_LOCK_CHOICES = [(OIL_LOCK_DELIVERY, "At the delivery"), (OIL_LOCK_COMPLETION, "At the completion")]

    # null: the legal threshold (RegulatoryThreshold FASCICOLO_SELF_USE_MAX), never above it
    self_use_cap_kg = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    self_use_prewarning_ratio = models.DecimalField(
        max_digits=3, decimal_places=2, default=Decimal("0.80"), db_default=Decimal("0.80")
    )
    self_use_policy = models.CharField(
        max_length=8, choices=SELF_USE_POLICY_CHOICES, default=SELF_USE_CONFIRM, db_default=SELF_USE_CONFIRM
    )
    forecast_yield_mode = models.CharField(
        max_length=8, choices=FORECAST_MODE_CHOICES, default=FORECAST_HISTORY, db_default=FORECAST_HISTORY
    )
    forecast_yield_percent = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    forecast_yield_fallback_percent = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("20.00"), db_default=Decimal("20.00")
    )
    oil_correction_roles = models.CharField(
        max_length=8, choices=ROLE_GROUP_CHOICES, default=ROLES_ADMINS, db_default=ROLES_ADMINS
    )
    # null: a second approval is never required
    oil_correction_four_eyes_percent = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True, default=Decimal("2.00"), db_default=Decimal("2.00")
    )
    # completion (domain review A4, amministrazione-revisione-ondata-e.md): after the completion the
    # oil changes only through a formal correction; ``delivery`` stays configurable
    oil_edit_lock = models.CharField(
        max_length=10, choices=OIL_LOCK_CHOICES, default=OIL_LOCK_COMPLETION, db_default=OIL_LOCK_COMPLETION
    )
    # the validated weighings of the previous campaign not yet in a partita, from this many days
    # before its close, count in the forecast of the current one (A9)
    self_use_previous_weighings_days = models.PositiveSmallIntegerField(default=30, db_default=30)

    # --- section "stock" (F6+ADM-2, §4.2) ---
    DESTINATION_CHOICES = [("t0a", "T0A, given back at once"), ("t0b", "T0B, stored in a tank")]
    MULTI_OWNER_WARN = "warn"
    MULTI_OWNER_BLOCK = "block"
    MULTI_OWNER_CHOICES = [(MULTI_OWNER_WARN, "Warn"), (MULTI_OWNER_BLOCK, "Block")]
    MIXED_ORIGIN_CONFIRM = "confirm"
    MIXED_ORIGIN_WARN = "warn"
    MIXED_ORIGIN_CHOICES = [(MIXED_ORIGIN_CONFIRM, "Confirm"), (MIXED_ORIGIN_WARN, "Warn")]

    default_milling_destination = models.CharField(
        max_length=3, choices=DESTINATION_CHOICES, default="t0a", db_default="t0a"
    )
    multi_owner_tank_policy = models.CharField(
        max_length=5, choices=MULTI_OWNER_CHOICES, default=MULTI_OWNER_WARN, db_default=MULTI_OWNER_WARN
    )
    stock_adjustment_roles = models.CharField(
        max_length=8, choices=ROLE_GROUP_CHOICES, default=ROLES_ADMINS, db_default=ROLES_ADMINS
    )
    # True (domain review B1): without a tank the molenda has no movement and no C4
    molenda_tank_required = models.BooleanField(default=True, db_default=True)
    # loading oil of another provenance (F2: BIO, DOP/IGP) into a tank: a confirmation
    # (``confirm``, coordinator decision of 19/11/2026) or a warning only (services.stock)
    mixed_origin_tank_policy = models.CharField(
        max_length=8, choices=MIXED_ORIGIN_CHOICES, default=MIXED_ORIGIN_CONFIRM, db_default=MIXED_ORIGIN_CONFIRM
    )
    # the mill is in an area without broadband: the SIAN registration term is the threshold
    # SIAN_REG_DAYS_NO_BROADBAND (7 days, guida v6 §7.3) instead of SIAN_REG_DAYS (B3)
    sian_no_broadband = models.BooleanField(default=False, db_default=False)

    # --- section "credits" (WP-PAG+ADM-5, §5.2; the AppConfiguration fields of payments §2.3) ---
    MEMBER_DUE_SAME = "same"
    MEMBER_DUE_DAYS = "days"
    MEMBER_DUE_CAMPAIGN_END = "campaign_end"
    MEMBER_DUE_CHOICES = [
        (MEMBER_DUE_SAME, "Same as the other customers"),
        (MEMBER_DUE_DAYS, "After N days"),
        (MEMBER_DUE_CAMPAIGN_END, "At the end of the campaign"),
    ]
    PICKUP_WARN = "warn"
    PICKUP_BLOCK_TABLET = "block_tablet"
    PICKUP_CHOICES = [(PICKUP_WARN, "Warn"), (PICKUP_BLOCK_TABLET, "Block the tablet")]
    DOCUMENT_REQUIRE = "require"
    DOCUMENT_WARN = "warn"
    DOCUMENT_CHOICES = [(DOCUMENT_REQUIRE, "Required"), (DOCUMENT_WARN, "Warn")]
    RECONCILIATION_WARN = "warn"
    RECONCILIATION_BLOCK_DELIVERY = "block_delivery"
    RECONCILIATION_ITEM_POLICIES = (RECONCILIATION_WARN, RECONCILIATION_BLOCK_DELIVERY)
    VAT_INCLUDED = "included"
    VAT_EXCLUDED = "excluded"
    VAT_MODE_CHOICES = [(VAT_INCLUDED, "Prices include VAT"), (VAT_EXCLUDED, "Prices exclude VAT")]

    payment_terms_b2b_days = models.PositiveSmallIntegerField(default=30, db_default=30)
    payment_terms_private_days = models.PositiveSmallIntegerField(default=0, db_default=0)
    member_due_rule = models.CharField(
        max_length=12, choices=MEMBER_DUE_CHOICES, default=MEMBER_DUE_CAMPAIGN_END, db_default=MEMBER_DUE_CAMPAIGN_END
    )
    member_payment_terms_days = models.PositiveSmallIntegerField(null=True, blank=True)
    pickup_open_balance_policy = models.CharField(max_length=12, choices=PICKUP_CHOICES, default=PICKUP_WARN, db_default=PICKUP_WARN)
    cash_split_window_days = models.PositiveSmallIntegerField(default=7, db_default=7)
    payment_document_policy = models.CharField(
        max_length=8, choices=DOCUMENT_CHOICES, default=DOCUMENT_REQUIRE, db_default=DOCUMENT_REQUIRE
    )
    reconciliation_close_roles = models.CharField(
        max_length=8, choices=ROLE_GROUP_CHOICES, default=ROLES_ADMINS, db_default=ROLES_ADMINS
    )
    # {code: "warn" | "block_delivery"}: the only configurable block (the delivery), never the SIAN
    reconciliation_item_policies = models.JSONField(default=dict, db_default={}, blank=True)
    reconciliation_reminder_days = models.PositiveSmallIntegerField(default=3, db_default=3)
    document_unmatched_grace_days = models.PositiveSmallIntegerField(default=7, db_default=7)
    # review C2: whether the price list's prices include VAT (``included``: today's numbers) and
    # C1: the days after the delivery before MILLING_NOT_CERTIFIED opens (1: from the next day,
    # 0: at once)
    price_list_vat_mode = models.CharField(
        max_length=8, choices=VAT_MODE_CHOICES, default=VAT_INCLUDED, db_default=VAT_INCLUDED
    )
    milling_certification_grace_days = models.PositiveSmallIntegerField(default=1, db_default=1)

    # --- section "notifications" (WP-NOT, §7.2) ---
    reminder_min_interval_days = models.PositiveSmallIntegerField(default=7, db_default=7)
    # off: the reminders rest on the contract (to be confirmed with the privacy consultant, P-6)
    reminder_requires_consent = models.BooleanField(default=False, db_default=False)
    push_staff_events = models.BooleanField(default=False, db_default=False)
    staff_digest_enabled = models.BooleanField(default=True, db_default=True)

    # --- section "bottling" (ADM-3, §8.2; wave F) ---
    # the lot code of a bottling run (services.bottling): starts with "L" and holds ``{nnnn}`` or
    # ``{n}`` (the number in the year) and may hold ``{yy}``/``{yyyy}``; the PATCH validates it
    lot_format = models.CharField(max_length=40, default="L{yy}-{nnnn}", db_default="L{yy}-{nnnn}")
    # a format is "packaged" up to this capacity, or up to the catering one with ``for_catering``
    # (guida v6 §7.5); the defaults are the guide's 5 L and 25 L
    packaged_max_liters = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("5.00"), db_default=Decimal("5.00")
    )
    packaged_max_liters_catering = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("25.00"), db_default=Decimal("25.00")
    )
    # the implied density (kg unloaded / litres obtained) outside this range is a warning only
    bottling_density_min = models.DecimalField(
        max_digits=5, decimal_places=4, default=Decimal("0.9000"), db_default=Decimal("0.9000")
    )
    bottling_density_max = models.DecimalField(
        max_digits=5, decimal_places=4, default=Decimal("0.9300"), db_default=Decimal("0.9300")
    )
    # a request closes by itself at the delivery note that brings its last lot to zero
    bottling_autoclose = models.BooleanField(default=True, db_default=True)
    # a new bottling run is packaged and labelled (TL) unless the office says otherwise (TL1)
    bottling_default_labelled = models.BooleanField(default=True, db_default=True)

    # --- section "sian" (ADM-4, §9.2; wave F) ---
    SIAN_DEFAULT_ADAPTER = "provisional_csv_v0"

    # who confirms the drafts, withdraws a confirmation, corrects and sends (policy_roles)
    sian_confirm_roles = models.CharField(
        max_length=8, choices=ROLE_GROUP_CHOICES, default=ROLES_ADMINS, db_default=ROLES_ADMINS
    )
    # a confirmation needs a second, different user (``awaiting_second``)
    sian_four_eyes = models.BooleanField(default=False, db_default=False)
    # the registrations due within this many days count as "due soon" (services.sian_hooks.due_counts)
    sian_due_warning_days = models.PositiveSmallIntegerField(default=2, db_default=2)
    # {check code: "block" | "warn"}: the exceptions to the default of each check (§9.3)
    sian_check_policies = models.JSONField(default=dict, db_default={}, blank=True)
    # the export adapter (services/sian/adapters): the provisional, unofficial one until the
    # official record layout is available
    sian_export_adapter = models.CharField(
        max_length=32, default=SIAN_DEFAULT_ADAPTER, db_default=SIAN_DEFAULT_ADAPTER
    )
    sian_establishment_code = models.CharField(max_length=20, blank=True, default="", db_default="")
    # the CUAA of the mill as the operator keeping the register (never a customer's)
    sian_operator_cuaa = models.CharField(max_length=16, blank=True, default="", db_default="")
    # no draft is born for the facts before this date (null: every fact)
    sian_registry_start_date = models.DateField(null=True, blank=True)
    # the origin macro-area of the drafts when the source does not say it ("1": Italy)
    sian_default_origin_code = models.CharField(max_length=2, default="1", db_default="1")
    # a rettifica of a line already sent needs a second, different user
    sian_rettifica_four_eyes = models.BooleanField(default=True, db_default=True)
    # the oil registered differing from the oil measured by more than this % shows "misurato ≠ registrato"
    sian_measured_tolerance_percent = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("0.00"), db_default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0.00")), MaxValueValidator(Decimal("100.00"))],
    )

    # --- section "byproducts" (ADM-6, §10.3; wave F) ---
    BYPRODUCT_SALE_WARN = "warn"
    BYPRODUCT_SALE_CONFIRM = "confirm"
    BYPRODUCT_SALE_BLOCK = "block"
    BYPRODUCT_SALE_CHOICES = [
        (BYPRODUCT_SALE_WARN, "Warn"), (BYPRODUCT_SALE_CONFIRM, "Confirm"), (BYPRODUCT_SALE_BLOCK, "Block"),
    ]
    # the sale of a by-product whose classification is not verified (art. 184-bis)
    byproduct_unverified_sale = models.CharField(
        max_length=8, choices=BYPRODUCT_SALE_CHOICES, default=BYPRODUCT_SALE_CONFIRM, db_default=BYPRODUCT_SALE_CONFIRM
    )
    # wave G (WG-S, docs/specs/parere-ondata-g.md §2.2, §2.4): the pomace. The % of pomace of the
    # milling declared to the SIAN registry of the establishment (guida v6 §6.2.6 p. 44): no default,
    # copied from the SIAN registry (without it no pomace draft is coherent: ``pomace_percent_missing``)
    POMACE_OWNER_MILL = "mill"
    POMACE_OWNER_CUSTOMER = "customer"
    POMACE_OWNER_CHOICES = [(POMACE_OWNER_MILL, "The mill"), (POMACE_OWNER_CUSTOMER, "The customer")]
    sian_pomace_percent = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True,
        validators=[MinValueValidator(Decimal("0.01")), MaxValueValidator(Decimal("100.00"))],
    )
    # whose the pomace of a conto terzi milling is (the practice: it stays to the mill; to be
    # confirmed by the owner); a partita may say otherwise (QueueTicket.customer_keeps_pomace)
    pomace_ownership_default = models.CharField(
        max_length=8, choices=POMACE_OWNER_CHOICES, default=POMACE_OWNER_MILL, db_default=POMACE_OWNER_MILL
    )
    # €/t of the pomace left to the mill: set, the informative warning ``pomace_value_over_5pct`` (DPR
    # 633/72 art. 11, from 2027 TU IVA art. 30); null: no warning. Never a block
    pomace_value_per_tonne = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(Decimal("0.00"))]
    )

    # --- section "spreading" (WG-S, §2.3; wave G) ---
    # the region whose SpreadingRuleSet applies (its ``region``): no default, without it the
    # spreading is off (``region_not_configured``)
    spreading_region = models.CharField(max_length=32, blank=True, default="", db_default="")
    # the vegetation water stored for this many days warns (``av_storage_warning``); over the
    # rule set's ``storage_max_days`` (30, L. 574/1996 art. 6) the item AV_STORAGE_OVER_30_DAYS opens
    av_storage_warning_days = models.PositiveSmallIntegerField(
        default=25, db_default=25, validators=[MinValueValidator(1), MaxValueValidator(365)]
    )

    # --- section "quality" (WG-Q, docs/specs/parere-ondata-g.md §1.2-§1.3; wave G) ---
    QUALITY_BLOCK = "block"
    QUALITY_CONFIRM = "confirm"
    QUALITY_WARN = "warn"
    QUALITY_REQUIRED_CHOICES = [(QUALITY_BLOCK, "Block"), (QUALITY_CONFIRM, "Confirm with a reason")]
    QUALITY_CHECK_CHOICES = [(QUALITY_WARN, "Warn"), (QUALITY_CONFIRM, "Confirm")]
    COLD_FLAG_SUGGEST = "suggest"
    COLD_FLAG_OFF = "off"
    COLD_FLAG_CHOICES = [(COLD_FLAG_SUGGEST, "Suggested on the eligible millings"), (COLD_FLAG_OFF, "Off")]

    # a classification in EVO or virgin without an analysis: refused; in lampante: a confirmation
    # with a reason (declassing without an analysis is no fraud risk)
    classification_analysis_required = models.CharField(
        max_length=8, choices=QUALITY_REQUIRED_CHOICES, default=QUALITY_BLOCK, db_default=QUALITY_BLOCK
    )
    classification_analysis_required_lampante = models.CharField(
        max_length=8, choices=QUALITY_REQUIRED_CHOICES, default=QUALITY_CONFIRM, db_default=QUALITY_CONFIRM
    )
    # a sample of a tank taken before a later load into it, of any owner (``analysis_predates_load``)
    analysis_sample_after_last_load = models.CharField(
        max_length=8, choices=QUALITY_REQUIRED_CHOICES, default=QUALITY_BLOCK, db_default=QUALITY_BLOCK
    )
    # fix round of wave G (Q-2): a chemical parameter of the category not given by the analysis
    # (``parameter_missing``: the category neither proved nor disproved) asks a confirmation with a
    # reason, or is refused; a value out of the limits and the panel missing are always refused
    analysis_parameters_required = models.CharField(
        max_length=8, choices=QUALITY_REQUIRED_CHOICES, default=QUALITY_CONFIRM, db_default=QUALITY_CONFIRM
    )
    # fix round of wave G (Q-3, Reg. UE 2022/2105 art. 5 par. 2, representative samples): a sample of
    # a partita classifying the owner's stock in a tank that holds other loads too
    # (``analysis_not_representative``): a confirmation with a reason, or refused
    analysis_representativeness = models.CharField(
        max_length=8, choices=QUALITY_REQUIRED_CHOICES, default=QUALITY_CONFIRM, db_default=QUALITY_CONFIRM
    )
    # an analysis older than this many days at the classification: a warning (``analysis_stale``);
    # null: never (good practice, ICQRF question Q-ICQRF-5)
    analysis_max_age_days = models.PositiveSmallIntegerField(
        null=True, blank=True, default=60, db_default=60, validators=[MinValueValidator(1), MaxValueValidator(730)]
    )
    lab_accreditation_check = models.CharField(
        max_length=8, choices=QUALITY_CHECK_CHOICES, default=QUALITY_CONFIRM, db_default=QUALITY_CONFIRM
    )
    panel_recognition_check = models.CharField(
        max_length=8, choices=QUALITY_CHECK_CHOICES, default=QUALITY_CONFIRM, db_default=QUALITY_CONFIRM
    )
    # the "a freddo" flag of the T0A/T0B drafts of an eligible milling: suggested, or never set by
    # the system (the office may always take it away: the mention is optional)
    cold_flag_mode = models.CharField(
        max_length=8, choices=COLD_FLAG_CHOICES, default=COLD_FLAG_SUGGEST, db_default=COLD_FLAG_SUGGEST
    )
    # fix round of wave G (Q-7): the points (MillingTemperatureReading.POINT_CHOICES) whose readings
    # must stay below the "a freddo" limit; empty: every reading of the milling (which points count
    # is question Q-ICQRF-3)
    cold_temperature_points = models.JSONField(default=list, db_default=[], blank=True)
    # after the end of the campaign (to be verified)
    quality_document_retention_years = models.PositiveSmallIntegerField(
        default=5, db_default=5, validators=[MinValueValidator(1), MaxValueValidator(30)]
    )
    # the mill's "Dichiarazione a freddo" on the oil portal (DM 8077/2009 art. 8, guida v6 §12.2
    # p. 110): valid until something changes; withdrawn on a date
    cold_declaration_submitted_on = models.DateField(null=True, blank=True)
    cold_declaration_ref = models.CharField(max_length=60, blank=True, default="", db_default="")
    cold_declaration_withdrawn_on = models.DateField(null=True, blank=True)

    # --- section "einvoicing" (WG-F, §3.5-§3.7; wave G) ---
    EINVOICE_DEFAULT_ADAPTER = "manual_xml_v1"
    RT_DEFAULT_ADAPTER = "manual"
    # the e-invoice adapter (services/einvoicing): the XML downloaded and uploaded by hand to the
    # SdI, its receipts imported, until an intermediary's adapter is chosen
    einvoice_adapter = models.CharField(max_length=32, default=EINVOICE_DEFAULT_ADAPTER, db_default=EINVOICE_DEFAULT_ADAPTER)
    # the cash register (RT) adapter: the operator copies serial, number and date by hand (model
    # and protocol of the RT in use are a question for the owner)
    rt_adapter = models.CharField(max_length=32, default=RT_DEFAULT_ADAPTER, db_default=RT_DEFAULT_ADAPTER)
    # art. 39 DPR 633/72 (from 2027 TU IVA art. 95) and art. 2220 c.c.: the software keeps the files,
    # the legal preservation is the intermediary's or the AdE's
    einvoice_retention_years = models.PositiveSmallIntegerField(
        default=10, db_default=10, validators=[MinValueValidator(1), MaxValueValidator(30)]
    )
    # the stamp duty (2 € over 77.47 € without VAT) charged to the customer with a line "Rimborso
    # imposta di bollo" (N1, art. 15): off by default (a question for the commercialista)
    bollo_charged_to_customer = models.BooleanField(default=False, db_default=False)

    # --- section "haccp" (WG-H, §4.3; wave G) ---
    # how long the HACCP records are kept (Reg. CE 852/2004 art. 5 par. 4 "un periodo adeguato": to
    # be verified with the HACCP consultant or the ASL)
    haccp_retention_years = models.PositiveSmallIntegerField(
        default=5, db_default=5, validators=[MinValueValidator(1), MaxValueValidator(30)]
    )
    # a compliance document expiring within this many days is announced to the staff (ids only)
    haccp_expiry_warning_days = models.PositiveSmallIntegerField(
        default=30, db_default=30, validators=[MinValueValidator(1), MaxValueValidator(365)]
    )
    # the storage room's thresholds of the ``temperature`` register (WG-H, §4.2: "letture con soglie
    # configurabili, senza valori di legge"): the mill's own values, °C with one decimal; null: no
    # check. A reading outside them is an outcome KO (services.haccp)
    haccp_storage_min_celsius = models.DecimalField(
        max_digits=4, decimal_places=1, null=True, blank=True,
        validators=[MinValueValidator(Decimal("-30.0")), MaxValueValidator(Decimal("60.0"))],
    )
    haccp_storage_max_celsius = models.DecimalField(
        max_digits=4, decimal_places=1, null=True, blank=True,
        validators=[MinValueValidator(Decimal("-30.0")), MaxValueValidator(Decimal("60.0"))],
    )

    # --- wave H (H0-7, docs/specs/parere-ondata-h.md §1-§6): one section per package --------------
    OFF = "off"
    ON = "on"
    OFF_ON_CHOICES = [(OFF, "Off"), (ON, "On")]

    # --- section "own_account" (WH-P, §1.3) ---
    POOLING_PER_SUPPLIER = "per_supplier"
    POOLING_POOLED = "pooled"
    POOLING_CHOICES = [(POOLING_PER_SUPPLIER, "One supplier per partita"), (POOLING_POOLED, "Pooled suppliers")]
    OWN_CODES_B3 = "b3"
    OWN_CODES_B0_B1_B2 = "b0_b1_b2"
    OWN_CODES_CHOICES = [(OWN_CODES_B3, "B3 (olives and oil together)"), (OWN_CODES_B0_B1_B2, "B0 then B1 or B2")]
    A1_PER_WEIGHING = "per_weighing"
    A1_DAILY_PER_SUPPLIER = "daily_per_supplier"
    A1_AGGREGATION_CHOICES = [(A1_PER_WEIGHING, "One A1 per weighing"), (A1_DAILY_PER_SUPPLIER, "One A1 per supplier and day")]
    CONTRACT_WARN = "warn"
    CONTRACT_CONFIRM = "confirm"
    CONTRACT_BLOCK = "block"
    CONTRACT_REQUIRED_CHOICES = [(CONTRACT_WARN, "Warn"), (CONTRACT_CONFIRM, "Confirm with a reason"), (CONTRACT_BLOCK, "Block")]
    UNCLASSIFIED_BLOCK = "block"
    # domain fix of wave H (M-5): the oil "in attesa di classificazione" is not put on sale (guida v6 §7.7
    # p. 56): no confirmation any more (migration 0132 maps a "confirm" to "block")
    UNCLASSIFIED_SALE_CHOICES = [(UNCLASSIFIED_BLOCK, "Block")]
    INVOICE_ASK = "ask"
    INVOICE_TD01 = "td01"
    INVOICE_TD24 = "td24"
    BULK_INVOICE_CHOICES = [(INVOICE_ASK, "Ask"), (INVOICE_TD01, "Immediate invoice (TD01)"), (INVOICE_TD24, "Deferred invoice (TD24)")]

    # a partita of the own account holds the intakes of one supplier (the yield is individual), or of many
    own_milling_pooling = models.CharField(
        max_length=12, choices=POOLING_CHOICES, default=POOLING_PER_SUPPLIER, db_default=POOLING_PER_SUPPLIER
    )
    # the codes of an own milling: B3 (default; always for the DOP/IGP oil, guida v6 p. 64), or B0 + B1/B2
    own_milling_codes = models.CharField(max_length=8, choices=OWN_CODES_CHOICES, default=OWN_CODES_B3, db_default=OWN_CODES_B3)
    # one A1 per weighing (default), or a daily summary per supplier (guida v6 p. 63)
    a1_aggregation = models.CharField(
        max_length=20, choices=A1_AGGREGATION_CHOICES, default=A1_PER_WEIGHING, db_default=A1_PER_WEIGHING
    )
    # a delivery without a written contract (D.Lgs. 198/2021 art. 3): a confirmation with a reason by
    # default, never a block unless chosen (the equivalence of the documents needs a framework agreement)
    purchase_contract_required = models.CharField(
        max_length=8, choices=CONTRACT_REQUIRED_CHOICES, default=CONTRACT_CONFIRM, db_default=CONTRACT_CONFIRM
    )
    # the olives are perishable: 30 days to pay, else 60 (D.Lgs. 198/2021 art. 4 c. 1; to be verified)
    perishable_olives = models.BooleanField(default=True, db_default=True)
    # the sale of bulk oil still "in attesa di classificazione" (guida v6 p. 56): refused by default
    bulk_sale_unclassified = models.CharField(
        max_length=8, choices=UNCLASSIFIED_SALE_CHOICES, default=UNCLASSIFIED_BLOCK, db_default=UNCLASSIFIED_BLOCK
    )
    # the invoice a bulk sale suggests: ask, TD01 within 12 days, or TD24 with the month's DDTs
    bulk_sale_invoice_mode = models.CharField(max_length=4, choices=BULK_INVOICE_CHOICES, default=INVOICE_ASK, db_default=INVOICE_ASK)
    # a monthly deferred self-invoice (TD24 with CC) for the exempt suppliers: off only, no service issues it
    # yet (to be verified with the accountant)
    self_invoice_deferred = models.CharField(max_length=3, choices=[(OFF, "Off")], default=OFF, db_default=OFF)
    # "ALI-COMP" on the lines when the mill is in the special regime (AdE guide v1.10 pp. 41-42; to be verified)
    einvoice_ali_comp = models.CharField(max_length=3, choices=OFF_ON_CHOICES, default=OFF, db_default=OFF)
    # a supplier payment due within this many days is "due soon" (``supplier_payment_due_soon``)
    supplier_payment_due_warning_days = models.PositiveSmallIntegerField(
        default=5, db_default=5, validators=[MinValueValidator(1), MaxValueValidator(60)]
    )
    # who voids a supplier payment (policy_roles)
    supplier_payment_void_roles = models.CharField(
        max_length=8, choices=ROLE_GROUP_CHOICES, default=ROLES_ADMINS, db_default=ROLES_ADMINS
    )

    # --- section "cooperative" (WH-C, §2.2) ---
    MEMBER_DELIVERY_CONTRIBUTION = "contribution"
    MEMBER_DELIVERY_SERVICE = "service"
    MEMBER_DELIVERY_CHOICES = [
        (MEMBER_DELIVERY_CONTRIBUTION, "Contribution (the cooperative acquires the olives)"),
        (MEMBER_DELIVERY_SERVICE, "Service (milled for the member, conto terzi)"),
    ]
    MEMBER_INVOICE_COOPERATIVE = "cooperative_issues"
    MEMBER_INVOICE_MEMBER = "member_issues"
    MEMBER_INVOICE_CHOICES = [
        (MEMBER_INVOICE_COOPERATIVE, "The cooperative invoices on behalf of the member"),
        (MEMBER_INVOICE_MEMBER, "The member invoices"),
    ]

    # the cooperative functions (members' book, contributions, settlements, ristorni): off by default
    cooperative_mode = models.CharField(max_length=3, choices=OFF_ON_CHOICES, default=OFF, db_default=OFF)
    # what a member's delivery is unless the weighing says otherwise
    member_delivery_default = models.CharField(
        max_length=12, choices=MEMBER_DELIVERY_CHOICES, default=MEMBER_DELIVERY_CONTRIBUTION,
        db_default=MEMBER_DELIVERY_CONTRIBUTION,
    )
    # the statute's share: its nominal value and the least and the most a member holds (€). No legal
    # value is seeded (art. 2525 c.c. not read): outside them only ``share_value_out_of_statute``
    share_nominal_value = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(Decimal("0.01"))]
    )
    share_value_min = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(Decimal("0.00"))]
    )
    share_value_max = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(Decimal("0.01"))]
    )
    # an advance above this share of the estimated value asks a confirmation (``advance_exceeds_estimate``)
    advance_max_ratio = models.DecimalField(
        max_digits=3, decimal_places=2, default=Decimal("0.80"), db_default=Decimal("0.80"),
        validators=[MinValueValidator(Decimal("0.01")), MaxValueValidator(Decimal("1.00"))],
    )
    # who invoices the contribution (DPR 633/72 art. 34 c. 7, from 2027 TU IVA art. 133 c. 6)
    member_invoice_mode = models.CharField(
        max_length=20, choices=MEMBER_INVOICE_CHOICES, default=MEMBER_INVOICE_COOPERATIVE, db_default=MEMBER_INVOICE_COOPERATIVE
    )
    # the optional 12.50 % withholding on the ristorni to capital (TU imposte sui redditi art. 266 c. 2)
    ristorno_withholding = models.CharField(max_length=3, choices=OFF_ON_CHOICES, default=OFF, db_default=OFF)
    # the mutual prevalence below this ratio warns (``prevalence_below_threshold``; art. 2513 c.c. not read)
    prevalence_warning_ratio = models.DecimalField(
        max_digits=3, decimal_places=2, default=Decimal("0.50"), db_default=Decimal("0.50"),
        validators=[MinValueValidator(Decimal("0.01")), MaxValueValidator(Decimal("1.00"))],
    )
    # WH-C fix round (migration 0123; domain review B-1 and code review M3, to be verified with the
    # commercialista): what the price the board deliberates is. ``net``: a taxable, the member who gets an
    # invoice gets value × (1 + rate); ``gross``: the payment includes the VAT, the invoice takes it out
    MEMBER_PRICE_NET = "net"
    MEMBER_PRICE_GROSS = "gross"
    MEMBER_PRICE_VAT_CHOICES = [
        (MEMBER_PRICE_NET, "Taxable: the VAT is added (to be verified with the commercialista)"),
        (MEMBER_PRICE_GROSS, "VAT included: the invoice takes it out (to be verified with the commercialista)"),
    ]
    member_price_vat_mode = models.CharField(
        max_length=5, choices=MEMBER_PRICE_VAT_CHOICES, default=MEMBER_PRICE_NET, db_default=MEMBER_PRICE_NET
    )
    # (domain review A-1) the cooperative's own VAT regime: the compensation rate of a member in the
    # special regime holds only towards a cooperative in the special regime (DPR 633/72 art. 34 c. 1);
    # ``unknown`` (the default) keeps it, with the warning ``cooperative_vat_regime_unknown``
    COOP_VAT_SPECIAL = "special"
    COOP_VAT_ORDINARY = "ordinary"
    COOP_VAT_UNKNOWN = "unknown"
    COOP_VAT_REGIME_CHOICES = [
        (COOP_VAT_SPECIAL, "Special regime (art. 34)"), (COOP_VAT_ORDINARY, "Ordinary regime"),
        (COOP_VAT_UNKNOWN, "Not stated yet"),
    ]
    cooperative_vat_regime = models.CharField(
        max_length=8, choices=COOP_VAT_REGIME_CHOICES, default=COOP_VAT_UNKNOWN, db_default=COOP_VAT_UNKNOWN
    )
    # (domain review M-4) the month the cooperative's financial year (esercizio sociale) starts on, day 1:
    # the period of the mutual prevalence and of a ristorno's deduction note; July, as the campaign
    social_year_start_month = models.PositiveSmallIntegerField(
        default=7, db_default=7, validators=[MinValueValidator(1), MaxValueValidator(12)]
    )

    # --- section "booking" (WH-B, §3.2) ---
    BOOKING_VERIFY_CONTACT = "verify_contact"
    BOOKING_MANUAL = "manual"
    BOOKING_AUTO = "auto"
    BOOKING_CONFIRMATION_CHOICES = [
        (BOOKING_VERIFY_CONTACT, "Code sent to the contact"), (BOOKING_MANUAL, "Confirmed by the office"),
        (BOOKING_AUTO, "Automatic"),
    ]
    BOOKING_PRIORITY_NONE = "none"
    BOOKING_PRIORITY_SLOT = "slot_order"
    BOOKING_PRIORITY_CHOICES = [(BOOKING_PRIORITY_NONE, "Arrival order"), (BOOKING_PRIORITY_SLOT, "Slot order")]

    # the online booking: off by default (404 ``booking_disabled`` on its public endpoints)
    booking_enabled = models.BooleanField(default=False, db_default=False)
    # how a booking is confirmed; ``verify_contact`` works as ``manual`` while no SMS or e-mail channel is
    # active (WH-B, B-10)
    booking_confirmation = models.CharField(
        max_length=16, choices=BOOKING_CONFIRMATION_CHOICES, default=BOOKING_VERIFY_CONTACT, db_default=BOOKING_VERIFY_CONTACT
    )
    # the share of a line's capacity offered to the bookings (the rest stays to the arrivals)
    booking_capacity_ratio = models.DecimalField(
        max_digits=3, decimal_places=2, default=Decimal("0.80"), db_default=Decimal("0.80"),
        validators=[MinValueValidator(Decimal("0.01")), MaxValueValidator(Decimal("1.00"))],
    )
    booking_window_days = models.PositiveSmallIntegerField(
        default=14, db_default=14, validators=[MinValueValidator(1), MaxValueValidator(365)]
    )
    # the least notice of a booking, and of a cancellation by the customer (hours)
    booking_cutoff_hours = models.PositiveSmallIntegerField(
        default=12, db_default=12, validators=[MinValueValidator(0), MaxValueValidator(720)]
    )
    booking_cancel_cutoff_hours = models.PositiveSmallIntegerField(
        default=6, db_default=6, validators=[MinValueValidator(0), MaxValueValidator(720)]
    )
    # the absences in the campaign with the same contact after which the confirmation is manual
    booking_no_show_limit = models.PositiveSmallIntegerField(
        default=2, db_default=2, validators=[MinValueValidator(1), MaxValueValidator(50)]
    )
    booking_queue_priority = models.CharField(
        max_length=12, choices=BOOKING_PRIORITY_CHOICES, default=BOOKING_PRIORITY_NONE, db_default=BOOKING_PRIORITY_NONE
    )
    # the confirmed kg of a slot may reach its capacity × this ratio
    booking_overbooking_ratio = models.DecimalField(
        max_digits=3, decimal_places=2, default=Decimal("1.00"), db_default=Decimal("1.00"),
        validators=[MinValueValidator(Decimal("1.00")), MaxValueValidator(Decimal("2.00"))],
    )
    # the bookings never converted are anonymised this many days after their slot
    booking_retention_days = models.PositiveSmallIntegerField(
        default=90, db_default=90, validators=[MinValueValidator(1), MaxValueValidator(3650)]
    )

    # --- section "labels" (WH-E, §4.2) ---
    LABEL_LOT_ONLY = "lot_only"
    LABEL_FULL = "full"
    THIRD_PARTY_LABEL_CHOICES = [(LABEL_LOT_ONLY, "Lot, TMC and campaign only"), (LABEL_FULL, "Full label")]

    # the proposed minimum durability date: the bottling day plus these months (practice, not a legal limit)
    tmc_default_months = models.PositiveSmallIntegerField(
        default=18, db_default=18, validators=[MinValueValidator(1), MaxValueValidator(120)]
    )
    # a TMC beyond these months warns (``tmc_long``), never blocks (L. 9/2013 art. 7 sets no maximum)
    tmc_warning_months = models.PositiveSmallIntegerField(
        default=24, db_default=24, validators=[MinValueValidator(1), MaxValueValidator(120)]
    )
    third_party_label_mode = models.CharField(
        max_length=8, choices=THIRD_PARTY_LABEL_CHOICES, default=LABEL_LOT_ONLY, db_default=LABEL_LOT_ONLY
    )
    # domain fix of wave H (M-7): the least height (mm) of the figures of the nominal quantity, a warning
    # only (``quantity_digits_below_minimum``): L. 690/1978 art. 6 c. 2 and Dir. 76/211/CEE annex I 3.1 set
    # it by the nominal quantity, not verified here, so the owner enters it; empty: no check
    label_quantity_min_digit_mm = models.DecimalField(
        max_digits=4, decimal_places=2, null=True, blank=True,
        validators=[MinValueValidator(Decimal("0.50")), MaxValueValidator(Decimal("20.00"))],
    )

    # --- section "retail" (WH-R, §5.2) ---
    S0_WEEKLY = "weekly"
    S0_DAILY = "daily"
    S0_PER_SALE = "per_sale"
    S0_PERIOD_CHOICES = [(S0_WEEKLY, "Weekly per lot"), (S0_DAILY, "Daily per lot"), (S0_PER_SALE, "Per sale")]
    RETAIL_BULK_WARN = "warn"
    RETAIL_BULK_CONFIRM = "confirm"
    RETAIL_BULK_CHOICES = [(RETAIL_BULK_WARN, "Warn"), (RETAIL_BULK_CONFIRM, "Confirm")]

    # a counter sale confirmed without the cash register's document: the item RETAIL_WITHOUT_RT_DOCUMENT
    # of high severity (``require``) or a warning only
    retail_require_rt_document = models.CharField(
        max_length=8, choices=DOCUMENT_CHOICES, default=DOCUMENT_REQUIRE, db_default=DOCUMENT_REQUIRE
    )
    # the S0 of the counter sales: weekly per lot (default, guida v6 p. 53), daily per lot, per sale
    retail_s0_period = models.CharField(max_length=8, choices=S0_PERIOD_CHOICES, default=S0_WEEKLY, db_default=S0_WEEKLY)
    # a consumer's return goes back on sale at once (false: in quarantine; to be verified, Q-H-ICQRF-7)
    retail_return_restock = models.BooleanField(default=False, db_default=False)
    # bulk oil sold to a consumer: unused since the domain review of wave H (Reg. UE 2022/2104 art. 4 par. 1
    # forbids it: services.retail refuses ``bulk_to_consumer_forbidden``), not in the section any more; the
    # column stays
    retail_bulk_sale = models.CharField(
        max_length=8, choices=RETAIL_BULK_CHOICES, default=RETAIL_BULK_CONFIRM, db_default=RETAIL_BULK_CONFIRM
    )
    # who voids or refunds a counter sale (policy_roles)
    retail_void_roles = models.CharField(max_length=8, choices=ROLE_GROUP_CHOICES, default=ROLES_ADMINS, db_default=ROLES_ADMINS)

    # --- section "plant" (WH-I, §6.4; optional, read only) ---
    plant_ingest_enabled = models.BooleanField(default=False, db_default=False)
    # a temperature tag writes at most one reading of the milling every these seconds
    plant_temperature_interval_seconds = models.PositiveSmallIntegerField(
        default=60, db_default=60, validators=[MinValueValidator(10), MaxValueValidator(3600)]
    )
    # the raw samples are kept these days, then only their summaries
    plant_sample_retention_days = models.PositiveSmallIntegerField(
        default=30, db_default=30, validators=[MinValueValidator(1), MaxValueValidator(365)]
    )
    # the flow meter's oil differing from the oil recorded by more than this % warns (``plant_oil_mismatch``)
    plant_oil_mismatch_percent = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("5.00"), db_default=Decimal("5.00"),
        validators=[MinValueValidator(Decimal("0.01")), MaxValueValidator(Decimal("100.00"))],
    )

    # The fields of each section (the PATCH of a section accepts only its own) and the
    # configurable role fields (``admins`` | ``staff``). Wave F adds the sections bottling and sian;
    # wave G (G0-3) quality, spreading, einvoicing and haccp, and extends byproducts with the pomace;
    # wave H (H0-7) own_account, cooperative, booking, labels, retail and plant.
    SECTIONS = {
        "compliance": (
            "self_use_cap_kg", "self_use_prewarning_ratio", "self_use_policy", "forecast_yield_mode",
            "forecast_yield_percent", "forecast_yield_fallback_percent", "oil_correction_roles",
            "oil_correction_four_eyes_percent", "oil_edit_lock", "self_use_previous_weighings_days",
        ),
        "stock": (
            "default_milling_destination", "multi_owner_tank_policy", "stock_adjustment_roles", "molenda_tank_required",
            "mixed_origin_tank_policy", "sian_no_broadband",
        ),
        "credits": (
            "payment_terms_b2b_days", "payment_terms_private_days", "member_due_rule", "member_payment_terms_days",
            "pickup_open_balance_policy", "cash_split_window_days", "payment_document_policy",
            "reconciliation_close_roles", "reconciliation_item_policies", "reconciliation_reminder_days",
            "document_unmatched_grace_days", "price_list_vat_mode", "milling_certification_grace_days",
        ),
        "notifications": (
            "reminder_min_interval_days", "reminder_requires_consent", "push_staff_events", "staff_digest_enabled",
        ),
        "bottling": (
            "lot_format", "packaged_max_liters", "packaged_max_liters_catering", "bottling_density_min",
            "bottling_density_max", "bottling_autoclose", "bottling_default_labelled",
        ),
        "sian": (
            "sian_confirm_roles", "sian_four_eyes", "sian_due_warning_days", "sian_check_policies",
            "sian_export_adapter", "sian_establishment_code", "sian_operator_cuaa", "sian_registry_start_date",
            "sian_default_origin_code", "sian_rettifica_four_eyes", "sian_measured_tolerance_percent",
        ),
        # wave G (G0-3): byproducts with the pomace, then the new sections
        "byproducts": (
            "byproduct_unverified_sale", "sian_pomace_percent", "pomace_ownership_default", "pomace_value_per_tonne",
        ),
        "spreading": ("spreading_region", "av_storage_warning_days"),
        "quality": (
            "classification_analysis_required", "classification_analysis_required_lampante",
            "analysis_sample_after_last_load", "analysis_max_age_days", "lab_accreditation_check",
            "panel_recognition_check", "cold_flag_mode", "quality_document_retention_years",
            "cold_declaration_submitted_on", "cold_declaration_ref", "cold_declaration_withdrawn_on",
            # fix round of wave G (Q-2, Q-3, Q-7)
            "analysis_parameters_required", "analysis_representativeness", "cold_temperature_points",
        ),
        "einvoicing": ("einvoice_adapter", "rt_adapter", "einvoice_retention_years", "bollo_charged_to_customer"),
        "haccp": ("haccp_retention_years", "haccp_expiry_warning_days", "haccp_storage_min_celsius",
                  "haccp_storage_max_celsius"),
        # wave H (H0-7)
        "own_account": (
            "own_milling_pooling", "own_milling_codes", "a1_aggregation", "purchase_contract_required", "perishable_olives",
            "bulk_sale_unclassified", "bulk_sale_invoice_mode", "self_invoice_deferred", "einvoice_ali_comp",
            "supplier_payment_due_warning_days", "supplier_payment_void_roles",
        ),
        "cooperative": (
            "cooperative_mode", "member_delivery_default", "share_nominal_value", "share_value_min", "share_value_max",
            "advance_max_ratio", "member_invoice_mode", "ristorno_withholding", "prevalence_warning_ratio",
            "member_price_vat_mode", "cooperative_vat_regime", "social_year_start_month",
        ),
        "booking": (
            "booking_enabled", "booking_confirmation", "booking_capacity_ratio", "booking_window_days", "booking_cutoff_hours",
            "booking_cancel_cutoff_hours", "booking_no_show_limit", "booking_queue_priority", "booking_overbooking_ratio",
            "booking_retention_days",
        ),
        "labels": ("tmc_default_months", "tmc_warning_months", "third_party_label_mode", "label_quantity_min_digit_mm"),
        "retail": (
            "retail_require_rt_document", "retail_s0_period", "retail_return_restock", "retail_void_roles",
        ),
        "plant": (
            "plant_ingest_enabled", "plant_temperature_interval_seconds", "plant_sample_retention_days",
            "plant_oil_mismatch_percent",
        ),
    }
    # columns kept but no rule of any section any more (never removed: the migrations stay as they are):
    # the bulk oil to a consumer, forbidden by Reg. UE 2022/2104 art. 4 (the domain review of wave H)
    RETIRED_FIELDS = ("retail_bulk_sale",)
    ROLE_FIELDS = (
        "oil_correction_roles", "stock_adjustment_roles", "reconciliation_close_roles", "sian_confirm_roles",
        # wave H (H0-7)
        "retail_void_roles", "supplier_payment_void_roles",
    )

    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        verbose_name = "Administrative policy"
        verbose_name_plural = "Administrative policies"
        constraints = [
            models.CheckConstraint(condition=models.Q(id=1), name="admin_policy_single_row"),
            models.CheckConstraint(
                condition=models.Q(self_use_prewarning_ratio__gte=Decimal("0.50"), self_use_prewarning_ratio__lte=Decimal("0.99")),
                name="admin_policy_prewarning_ratio_range",
            ),
            models.CheckConstraint(
                condition=models.Q(oil_correction_roles__in=["admins", "staff"]), name="admin_policy_oil_correction_roles"
            ),
            models.CheckConstraint(
                condition=models.Q(stock_adjustment_roles__in=["admins", "staff"]), name="admin_policy_stock_adjustment_roles"
            ),
            models.CheckConstraint(
                condition=models.Q(reconciliation_close_roles__in=["admins", "staff"]),
                name="admin_policy_reconciliation_close_roles",
            ),
            # wave F (ADM-3): a positive packaged limit that the catering one never lowers, and a
            # density range that is one
            models.CheckConstraint(
                condition=models.Q(
                    packaged_max_liters__gt=0, packaged_max_liters_catering__gte=models.F("packaged_max_liters")
                ),
                name="admin_policy_packaged_max_liters",
            ),
            models.CheckConstraint(
                condition=models.Q(bottling_density_min__gt=0, bottling_density_max__gt=models.F("bottling_density_min")),
                name="admin_policy_bottling_density_range",
            ),
            # wave F (ADM-4)
            models.CheckConstraint(
                condition=models.Q(sian_confirm_roles__in=["admins", "staff"]), name="admin_policy_sian_confirm_roles"
            ),
            # wave G (G0-3): a withdrawal never precedes the declaration it withdraws
            models.CheckConstraint(
                condition=models.Q(cold_declaration_withdrawn_on__isnull=True)
                | models.Q(cold_declaration_submitted_on__isnull=False,
                           cold_declaration_withdrawn_on__gte=models.F("cold_declaration_submitted_on")),
                name="admin_policy_cold_declaration_dates",
            ),
            models.CheckConstraint(
                condition=models.Q(quality_document_retention_years__gte=1), name="admin_policy_quality_retention",
            ),
            models.CheckConstraint(
                condition=models.Q(sian_pomace_percent__isnull=True)
                | models.Q(sian_pomace_percent__gt=0, sian_pomace_percent__lte=100),
                name="admin_policy_sian_pomace_percent_range",
            ),
            models.CheckConstraint(
                condition=models.Q(pomace_value_per_tonne__isnull=True) | models.Q(pomace_value_per_tonne__gte=0),
                name="admin_policy_pomace_value_not_negative",
            ),
            models.CheckConstraint(condition=models.Q(av_storage_warning_days__gte=1), name="admin_policy_av_warning_days"),
            models.CheckConstraint(condition=models.Q(einvoice_retention_years__gte=1), name="admin_policy_einvoice_retention"),
            models.CheckConstraint(
                condition=models.Q(haccp_retention_years__gte=1, haccp_expiry_warning_days__gte=1),
                name="admin_policy_haccp_days",
            ),
            models.CheckConstraint(
                condition=models.Q(haccp_storage_min_celsius__isnull=True) | models.Q(haccp_storage_max_celsius__isnull=True)
                | models.Q(haccp_storage_min_celsius__lt=models.F("haccp_storage_max_celsius")),
                name="admin_policy_haccp_storage_range",
            ),
            # wave H (H0-7): the role fields hold a group, the ratios and days stay in their range
            models.CheckConstraint(
                condition=models.Q(supplier_payment_void_roles__in=["admins", "staff"]),
                name="admin_policy_supplier_payment_void_roles",
            ),
            models.CheckConstraint(
                condition=models.Q(retail_void_roles__in=["admins", "staff"]), name="admin_policy_retail_void_roles"
            ),
            models.CheckConstraint(
                condition=models.Q(supplier_payment_due_warning_days__gte=1), name="admin_policy_supplier_payment_warning_days"
            ),
            models.CheckConstraint(
                condition=models.Q(advance_max_ratio__gt=0, advance_max_ratio__lte=1, prevalence_warning_ratio__gt=0,
                                   prevalence_warning_ratio__lte=1),
                name="admin_policy_cooperative_ratios",
            ),
            models.CheckConstraint(
                condition=models.Q(share_value_min__isnull=True) | models.Q(share_value_max__isnull=True)
                | models.Q(share_value_min__lte=models.F("share_value_max")),
                name="admin_policy_share_value_range",
            ),
            models.CheckConstraint(
                condition=models.Q(booking_capacity_ratio__gt=0, booking_capacity_ratio__lte=1, booking_overbooking_ratio__gte=1,
                                   booking_window_days__gte=1, booking_no_show_limit__gte=1, booking_retention_days__gte=1),
                name="admin_policy_booking_limits",
            ),
            models.CheckConstraint(
                condition=models.Q(tmc_default_months__gte=1, tmc_warning_months__gte=models.F("tmc_default_months")),
                name="admin_policy_tmc_months",
            ),
            models.CheckConstraint(
                condition=models.Q(plant_temperature_interval_seconds__gte=1, plant_sample_retention_days__gte=1,
                                   plant_oil_mismatch_percent__gt=0),
                name="admin_policy_plant_limits",
            ),
        ]

    @classmethod
    def get_current(cls):
        policy, _ = cls.objects.get_or_create(pk=1)
        return policy


class RegulatoryThreshold(models.Model):
    """A legal threshold with its source and validity (wave E, E0; payments §2.3): the value in
    force on a day is the row with the latest ``valid_from`` not after it
    (``services.thresholds.value``). Only the superuser changes them, with a new dated version;
    seeded by migration 0061. The oil density is not here: its only source is
    ``AppConfiguration.oil_density_kg_per_l`` (F1)."""

    UNIT_EUR = "EUR"
    UNIT_KG = "KG"
    UNIT_DAYS = "DAYS"
    UNIT_KG_L = "KG_L"
    UNIT_RATIO = "RATIO"
    UNIT_PERCENT = "PERCENT"
    # wave G (G0-1): the "a freddo" limit (°C) and the spreading limits (m³ per hectare per year)
    UNIT_CELSIUS = "CELSIUS"
    UNIT_M3_HA = "M3_HA"
    # wave H (H0-6): the six hours of the olive traders, the minimum length of an agricultural
    # contract (months), the x-height of the origin on the label (mm)
    UNIT_HOURS = "HOURS"
    UNIT_MONTHS = "MONTHS"
    UNIT_MM = "MM"
    UNIT_CHOICES = [
        (UNIT_EUR, "EUR"), (UNIT_KG, "kg"), (UNIT_DAYS, "Days"), (UNIT_KG_L, "kg/L"), (UNIT_RATIO, "Ratio"),
        (UNIT_PERCENT, "Percent"), (UNIT_CELSIUS, "°C"), (UNIT_M3_HA, "m³/ha"), (UNIT_HOURS, "Hours"),
        (UNIT_MONTHS, "Months"), (UNIT_MM, "mm"),
    ]
    PERIOD_OPERATION = "operation"
    PERIOD_CAMPAIGN = "campaign"
    PERIOD_YEAR = "year"
    PERIOD_CHOICES = [(PERIOD_OPERATION, "Per operation"), (PERIOD_CAMPAIGN, "Per campaign"), (PERIOD_YEAR, "Per year")]

    code = models.CharField(max_length=48)
    value = models.DecimalField(max_digits=14, decimal_places=4)
    unit = models.CharField(max_length=8, choices=UNIT_CHOICES)
    period = models.CharField(max_length=12, choices=PERIOD_CHOICES)
    valid_from = models.DateField()
    valid_to = models.DateField(null=True, blank=True)
    source_title = models.CharField(max_length=200, blank=True, default="", db_default="")
    source_url = models.URLField(max_length=500, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")

    class Meta:
        ordering = ["code", "-valid_from"]
        constraints = [
            models.UniqueConstraint(fields=["code", "valid_from"], name="uq_threshold_code_valid_from"),
            models.CheckConstraint(
                condition=models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from")),
                name="threshold_valid_to_after_from",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.code} {self.value} ({self.valid_from})"


class PushSubscription(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="push_subscriptions")
    endpoint = models.URLField(max_length=2048, unique=True)
    p256dh = models.CharField(max_length=255)
    auth = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]


class ScaleConfiguration(models.Model):
    TRANSPORT_TCP_LISTEN = "tcp_listen"
    TRANSPORT_TCP_CONNECT = "tcp_connect"
    TRANSPORT_SERIAL = "serial"

    TRANSPORT_CHOICES = [
        (TRANSPORT_TCP_LISTEN, "TCP Server (la bilancia si connette al software)"),
        (TRANSPORT_TCP_CONNECT, "TCP Client (il software si connette alla bilancia)"),
        (TRANSPORT_SERIAL, "Porta seriale"),
    ]

    transport_mode = models.CharField(
        max_length=20, choices=TRANSPORT_CHOICES, default=TRANSPORT_TCP_LISTEN
    )

    # TCP settings
    scale_host = models.CharField(
        max_length=255, default="", blank=True,
        help_text="Indirizzo IP bilancia (modalità TCP Client)"
    )
    scale_port = models.PositiveIntegerField(default=9001)
    listen_host = models.CharField(
        max_length=255, default="0.0.0.0", blank=True,
        help_text="Interfaccia di ascolto (modalità TCP Server)"
    )

    # Serial settings
    serial_port = models.CharField(
        max_length=100, default="", blank=True,
        help_text="Porta seriale, es. /dev/ttyUSB0 o COM1"
    )
    baudrate = models.PositiveIntegerField(default=9600)
    parity = models.CharField(
        max_length=1, default="N", blank=True,
        help_text="N=None, E=Even, O=Odd"
    )
    data_bits = models.PositiveSmallIntegerField(default=8)
    stop_bits = models.CharField(max_length=3, default="1", help_text="1, 1.5 o 2")

    # Parsing / filtering (frames are recognised by their length; one weighing per load:
    # the reader's WeightCapture replaced the old time-window dedupe)
    only_stable = models.BooleanField(
        default=True,
        help_text="Processa solo frame stabili (stability=ST)"
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Scale Configuration"
        verbose_name_plural = "Scale Configurations"

    @classmethod
    def get_current(cls):
        config = cls.objects.first()
        if config is None:
            config = cls.objects.create()
        return config


class DeviceToken(models.Model):
    """Credential of a field device (scale reader, forklift log daemon) for the ingest API.

    Only a SHA-256 hash of the key is stored; ``key_prefix`` (first 8 characters) is
    indexed for lookup. Each token acts as its own service ``user`` (no usable password),
    so permissions and audit treat device writes like any other actor. ``allowed_sources``
    limits which ``Weighing.source`` values the device may write; ``scopes`` the endpoints
    it may call ("ingest", "scale_config"). ``last_used_at`` doubles as a heartbeat.
    """

    SCOPE_INGEST = "ingest"
    SCOPE_SCALE_CONFIG = "scale_config"

    name = models.CharField(max_length=64, unique=True)
    user = models.OneToOneField(User, on_delete=models.PROTECT, related_name="device_token")
    key_prefix = models.CharField(max_length=8, db_index=True)
    key_hash = models.CharField(max_length=64)
    allowed_sources = models.JSONField(default=list, blank=True)
    scopes = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return f"{self.name} ({self.key_prefix}…)"


class PublicLink(models.Model):
    """Unguessable public link to a weighing's status page (QR code on the TV/receipt).

    Public pages used to take sequential ids (``?weighing_id=12``), so anybody could
    enumerate every customer's weighings. The token is random (22 url-safe chars) and the
    link stays valid until the oil is collected, then for ``VALID_AFTER_PICKUP`` more days
    (or ``VALID_WITHOUT_TICKET`` for weighings that never reached the queue).
    """

    VALID_AFTER_PICKUP_DAYS = 30
    VALID_WITHOUT_TICKET_DAYS = 60

    token = models.CharField(max_length=32, unique=True)
    weighing = models.OneToOneField(Weighing, on_delete=models.CASCADE, related_name="public_link")
    created_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    # Name-unlock attempts, in the database (the cache was per process and reset on restart):
    # wrong answers since the last success, and the end of the current lockout. The receipt
    # PIN (F4/F5) counts on the same counters.
    unlock_failures = models.PositiveSmallIntegerField(default=0, db_default=0)
    unlock_locked_until = models.DateTimeField(null=True, blank=True)
    # PIN printed on the customer copy of the delivery receipt (F4): only its hash
    # (services.pins); a new print issues a new PIN and the previous one stops working.
    pin_hash = models.CharField(max_length=128, blank=True, default="", db_default="")
    pin_issued_at = models.DateTimeField(null=True, blank=True)

    def __str__(self) -> str:
        return f"PublicLink({self.token[:6]}…, weighing={self.weighing_id})"

    @staticmethod
    def new_token() -> str:
        import secrets

        return secrets.token_urlsafe(16)

    @classmethod
    def for_weighing(cls, weighing):
        link, _ = cls.objects.get_or_create(weighing=weighing, defaults={"token": cls.new_token()})
        return link

    def reissue(self):
        """New token (the printed/old QR stops working), lockout and revocation cleared, PIN
        removed (with it every portal key: a new receipt print issues a new PIN)."""
        self.token = self.new_token()
        self.revoked_at = None
        self.unlock_failures = 0
        self.unlock_locked_until = None
        self.pin_hash = ""
        self.pin_issued_at = None
        self.save(
            update_fields=["token", "revoked_at", "unlock_failures", "unlock_locked_until", "pin_hash", "pin_issued_at"]
        )

    def is_valid(self, now=None) -> bool:
        from datetime import timedelta

        now = now or timezone.now()
        if self.revoked_at is not None:
            return False
        ticket = self.weighing.queue_ticket  # the partita of this delivery, if any
        if ticket is None:
            return now - self.created_at <= timedelta(days=self.VALID_WITHOUT_TICKET_DAYS)
        if ticket.status == QueueTicket.STATUS_COLLECTED:
            return now - ticket.updated_at <= timedelta(days=self.VALID_AFTER_PICKUP_DAYS)
        return True


class DeliveryReceipt(models.Model):
    """Delivery receipt of a weighing (F4, not a fiscal document): numbered per campaign at the
    first print (``numbering.allocate("receipt:<campaign>")``, the campaign of the weighing's
    local date); reprints keep the number. Numbers may have gaps: a deleted weighing takes its
    receipt along, and the number stays in the ``weighing.deleted`` audit event."""

    weighing = models.OneToOneField(Weighing, on_delete=models.CASCADE, related_name="receipt")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="receipts")
    number = models.PositiveIntegerField()
    first_printed_at = models.DateTimeField(auto_now_add=True)
    last_printed_at = models.DateTimeField(null=True, blank=True)
    print_count = models.PositiveIntegerField(default=0, db_default=0)

    class Meta:
        ordering = ["campaign", "number"]
        constraints = [
            models.UniqueConstraint(fields=["campaign", "number"], name="uq_receipt_number_per_campaign"),
        ]

    def __str__(self) -> str:
        return f"Ricevuta {self.number} ({self.campaign_id})"


class OilSettlement(models.Model):
    """The delivery of a partita's oil and how its charges were paid (F6): in cash, or partly
    in oil (molenda, as a percentage of the oil or at a value per kg). Recorded once per
    partita (``services.molenda``): it moves the partita to "collected" and closes the charges;
    while it exists the partita cannot go back to "completed" (``services.queue.transition``)
    except through the delivery's own undo. ``amount_due_cash`` is what the payments package
    collects. Kilos and amounts with 2 decimals, in the price list's terms (with VAT or without,
    ``AdminPolicy.price_list_vat_mode``): the gross amounts come from services.pricing."""

    PAYMENT_CASH = "cash"
    PAYMENT_OIL = "oil"
    PAYMENT_MODE_CHOICES = [(PAYMENT_CASH, "Cash"), (PAYMENT_OIL, "Oil (molenda)")]

    ticket = models.OneToOneField(QueueTicket, on_delete=models.PROTECT, related_name="settlement")
    payment_mode = models.CharField(max_length=8, choices=PAYMENT_MODE_CHOICES)
    oil_produced_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    molenda_mode = models.CharField(
        max_length=8, choices=PriceList.MOLENDA_MODE_CHOICES, blank=True, default="", db_default=""
    )
    molenda_rate = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)  # %, EUR/kg or kg/quintal
    molenda_kg_computed = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal("0"), db_default=Decimal("0")
    )
    molenda_kg = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0"), db_default=Decimal("0"))
    override_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    # a delivery registered more than the SIAN term after its real date (``delivered_at``, domain
    # review B4): the reason of the late registration
    late_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    oil_returned_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    # T0B partite (ADM-2): the customer's oil left in the tank after the molenda and the withdrawal
    oil_kept_in_stock_kg = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal("0"), db_default=Decimal("0")
    )
    amount_total = models.DecimalField(max_digits=10, decimal_places=2)
    amount_settled_in_oil = models.DecimalField(
        max_digits=10, decimal_places=2, default=Decimal("0"), db_default=Decimal("0")
    )
    amount_due_cash = models.DecimalField(max_digits=10, decimal_places=2)
    # the molenda loaded into the mill's tank, if any (removed with the delivery's undo)
    tank_movement = models.ForeignKey(TankMovement, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    delivered_at = models.DateTimeField(default=timezone.now)
    delivered_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    notes = models.TextField(blank=True, default="", db_default="")
    # the partita was already collected (picked up without a delivery) when the delivery was
    # recorded: its undo leaves it collected (services.molenda.undo)
    collected_before = models.BooleanField(default=False, db_default=False)
    # the delivery closed the charges (they were open): only then its undo reopens them
    charges_closed_by_delivery = models.BooleanField(default=False, db_default=False)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(oil_kept_in_stock_kg__gte=0), name="settlement_kept_in_stock_not_negative"),
        ]

    def __str__(self) -> str:
        return f"Consegna partita {self.ticket_id} ({self.payment_mode})"


class NotificationTemplate(models.Model):
    """Text of a customer notice (F8) for an event, a channel and a language, with the
    placeholders of services.notices. ``event`` has no choices: the service validates it, so a
    new event (e.g. ``payment_reminder``) needs no migration. Seeded by migration 0056."""

    CHANNEL_EMAIL = "email"
    CHANNEL_SMS = "sms"
    CHANNEL_CHOICES = [(CHANNEL_EMAIL, "Email"), (CHANNEL_SMS, "SMS")]
    EVENT_OIL_READY = "oil_ready"

    event = models.CharField(max_length=32)
    channel = models.CharField(max_length=8, choices=CHANNEL_CHOICES)
    language = models.CharField(max_length=2, choices=Customer.LANGUAGE_CHOICES, default="it", db_default="it")
    subject = models.CharField(max_length=150, blank=True, default="")
    body = models.TextField()
    is_active = models.BooleanField(default=True, db_default=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        ordering = ["event", "channel", "language"]
        constraints = [
            models.UniqueConstraint(fields=["event", "channel", "language"], name="uq_notification_template"),
        ]

    def __str__(self) -> str:
        return f"{self.event}/{self.channel}/{self.language}"


class CustomerNotification(models.Model):
    """One notice to the customer of a partita (F8) and its outcome. Neither the text nor the
    recipient is stored (personal data): template, channel, language, status and a stable
    ``error_code`` (``no_consent``, ``smtp_error``...), never the provider's error text.

    Wave H (WH-B, §3.2 point 8): a notice is of a partita (``ticket``) or of a booking (``booking``:
    the verification code, the confirmation, the reminder, the cancellation, sent to the booking's
    contact by services.booking_notices), exactly one of the two
    (``customer_notification_ticket_or_booking``)."""

    STATUS_QUEUED = "queued"
    STATUS_SENT = "sent"
    STATUS_FAILED = "failed"
    STATUS_SKIPPED = "skipped"
    STATUS_CHOICES = [
        (STATUS_QUEUED, "Queued"),
        (STATUS_SENT, "Sent"),
        (STATUS_FAILED, "Failed"),
        (STATUS_SKIPPED, "Skipped"),
    ]

    ticket = models.ForeignKey(QueueTicket, on_delete=models.CASCADE, null=True, blank=True, related_name="notifications")
    booking = models.ForeignKey("Booking", on_delete=models.CASCADE, null=True, blank=True, related_name="notifications")
    template = models.ForeignKey(
        NotificationTemplate, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    event = models.CharField(max_length=32)
    channel = models.CharField(max_length=8, choices=NotificationTemplate.CHANNEL_CHOICES)
    language = models.CharField(max_length=2, choices=Customer.LANGUAGE_CHOICES, default="it")
    status = models.CharField(max_length=8, choices=STATUS_CHOICES)
    error_code = models.CharField(max_length=40, blank=True, default="", db_default="")
    requested_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            # wave H (WH-B): a partita's notice or a booking's, never both, never neither
            models.CheckConstraint(
                condition=models.Q(ticket__isnull=False, booking__isnull=True)
                | models.Q(ticket__isnull=True, booking__isnull=False),
                name="customer_notification_ticket_or_booking",
            ),
        ]

    def __str__(self) -> str:
        owner = f"partita {self.ticket_id}" if self.ticket_id is not None else f"prenotazione {self.booking_id}"
        return f"{self.event}/{self.channel} {owner}: {self.status}"


class IdempotencyKey(models.Model):
    """Outcome of a write sent with ``Idempotency-Key`` (oilmill.idempotency): the same key of
    the same user produces one mutation, and a retry gets the stored outcome back.
    ``response_body`` is a projection without personal data (ids, versions, states, kg).
    CASCADE: the keys are a retry cache of their user, worthless without it; purged after
    ``IDEMPOTENCY_TTL_HOURS`` (tasks.purge_idempotency_keys)."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="idempotency_keys")
    key = models.UUIDField()
    method = models.CharField(max_length=8)
    path = models.CharField(max_length=255)
    fingerprint = models.CharField(max_length=64)  # sha256 of method, path, If-Match and canonical JSON body
    response_status = models.PositiveSmallIntegerField(null=True, blank=True)
    response_body = models.JSONField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "key"], name="uq_idempotency_user_key")]
        indexes = [models.Index(fields=["created_at"], name="idempotency_created")]

    def __str__(self) -> str:
        return f"{self.method} {self.path} ({self.key})"


# --- Phase 2, wave E (docs/specs/amministrazione-sian-pacchetti.md): schema written by E0, -------
# completed by the packages through their services (ADM-1, F6+ADM-2, WP-PAG+ADM-5, WP-NOT).


class CustomerCampaignProfile(models.Model):
    """What the office collects about a customer for a campaign (ADM-1, §3.2): where the oil
    goes, the fascicolo aziendale, the oil milled elsewhere and a prudent yield. Written only
    by services.compliance (the PATCH creates it when missing). ``exempt_declared`` (the
    customer declares self-use only) counts as no fascicolo in the computation."""

    DESTINATION_UNKNOWN = "unknown"
    DESTINATION_SELF_USE = "self_use"
    DESTINATION_SALE_OWN = "sale_own"
    DESTINATION_SOLD_TO_MILL = "sold_to_mill"
    DESTINATION_MIXED = "mixed"
    DESTINATION_CHOICES = [
        (DESTINATION_UNKNOWN, "Unknown"),
        (DESTINATION_SELF_USE, "Self-use"),
        (DESTINATION_SALE_OWN, "Sold by the producer"),
        (DESTINATION_SOLD_TO_MILL, "Sold to the mill"),
        (DESTINATION_MIXED, "Mixed"),
    ]
    FASCICOLO_UNKNOWN = "unknown"
    FASCICOLO_ABSENT = "absent"
    FASCICOLO_PRESENT = "present"
    FASCICOLO_VERIFIED = "verified"
    FASCICOLO_EXEMPT_DECLARED = "exempt_declared"
    # present or verified in the previous campaign, not confirmed yet in this one (domain review A8):
    # written by services.compliance when the profile of the new campaign is created, never by a user
    FASCICOLO_TO_RECONFIRM = "to_reconfirm"
    FASCICOLO_CHOICES = [
        (FASCICOLO_UNKNOWN, "Unknown"),
        (FASCICOLO_ABSENT, "Absent"),
        (FASCICOLO_PRESENT, "Present"),
        (FASCICOLO_VERIFIED, "Verified"),
        (FASCICOLO_EXEMPT_DECLARED, "Self-use declared"),
        (FASCICOLO_TO_RECONFIRM, "To be confirmed again"),
    ]

    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, related_name="campaign_profiles")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="customer_profiles")
    oil_destination = models.CharField(
        max_length=16, choices=DESTINATION_CHOICES, default=DESTINATION_UNKNOWN, db_default=DESTINATION_UNKNOWN
    )
    fascicolo_status = models.CharField(
        max_length=16, choices=FASCICOLO_CHOICES, default=FASCICOLO_UNKNOWN, db_default=FASCICOLO_UNKNOWN
    )
    fascicolo_checked_on = models.DateField(null=True, blank=True)
    external_oil_kg = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0"), db_default=Decimal("0"))
    forecast_yield_percent = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    collected_at = models.DateTimeField(null=True, blank=True)
    collected_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    notes = models.TextField(blank=True, default="", db_default="")
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        ordering = ["campaign", "customer"]
        constraints = [
            models.UniqueConstraint(fields=["customer", "campaign"], name="uq_customer_campaign_profile"),
            models.CheckConstraint(condition=models.Q(external_oil_kg__gte=0), name="profile_external_oil_not_negative"),
            models.CheckConstraint(
                condition=models.Q(forecast_yield_percent__isnull=True)
                | models.Q(forecast_yield_percent__gt=0, forecast_yield_percent__lte=60),
                name="profile_forecast_yield_range",
            ),
        ]

    def __str__(self) -> str:
        return f"Profilo {self.customer_id} {self.campaign_id}"


class OilCorrection(models.Model):
    """A traced correction of the oil measured by a milling (ADM-1, §3.3): requested with a
    reason, applied at once or after a second approval (four eyes), never deleted. ``before_*``
    and ``after_*`` keep both values (2 decimals) with the batch's density. At most one
    ``pending`` correction per batch."""

    STATUS_PENDING = "pending"
    STATUS_APPLIED = "applied"
    STATUS_REJECTED = "rejected"
    STATUS_CANCELLED = "cancelled"
    STATUS_CHOICES = [
        (STATUS_PENDING, "Pending"),
        (STATUS_APPLIED, "Applied"),
        (STATUS_REJECTED, "Rejected"),
        (STATUS_CANCELLED, "Cancelled"),
    ]

    batch = models.ForeignKey(MillingBatch, on_delete=models.PROTECT, related_name="oil_corrections")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_PENDING, db_default=STATUS_PENDING)
    reason = models.CharField(max_length=300)
    measured_unit = models.CharField(max_length=2, choices=MillingBatch.UNIT_CHOICES)
    before_kg = models.DecimalField(max_digits=10, decimal_places=2)
    before_liters = models.DecimalField(max_digits=10, decimal_places=2)
    before_unit = models.CharField(max_length=2, choices=MillingBatch.UNIT_CHOICES, blank=True, default="", db_default="")
    density = models.DecimalField(max_digits=5, decimal_places=4)
    after_kg = models.DecimalField(max_digits=10, decimal_places=2)
    after_liters = models.DecimalField(max_digits=10, decimal_places=2)
    deviation_percent = models.DecimalField(max_digits=7, decimal_places=2)
    # domain review A2: the oil measured at the completion (the first correction's before) and the
    # deviation from it after this correction; A3: whether it crosses the fascicolo threshold of a
    # producer without one. Null for the corrections recorded before them.
    baseline_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    cumulative_deviation_percent = models.DecimalField(max_digits=7, decimal_places=2, null=True, blank=True)
    crosses_fascicolo_threshold = models.BooleanField(default=False, db_default=False)
    requires_second_approval = models.BooleanField(default=False, db_default=False)
    requested_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    requested_by_username = models.CharField(max_length=150, blank=True, default="", db_default="")
    requested_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    decided_at = models.DateTimeField(null=True, blank=True)
    decision_note = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-requested_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["batch"], condition=models.Q(status="pending"), name="uq_oil_correction_one_pending"
            ),
            models.CheckConstraint(condition=models.Q(after_kg__gt=0), name="oil_correction_after_kg_positive"),
            models.CheckConstraint(
                condition=models.Q(requires_second_approval=False)
                | models.Q(decided_by__isnull=True)
                | models.Q(requested_by__isnull=True)
                | ~models.Q(decided_by=models.F("requested_by")),
                name="oil_correction_four_eyes",
            ),
        ]

    def __str__(self) -> str:
        return f"Correzione {self.id} batch {self.batch_id} ({self.status})"


MONEY = {"max_digits": 10, "decimal_places": 2}


class PartitaCreditQuerySet(models.QuerySet):
    """The queries the credits, the staff alerts and the reconciliation share (§1.5)."""

    def with_residual(self):
        """Annotates ``allocated`` (Σ the allocations of payments not voided, 0.00 without any)
        and ``residual`` (``amount_due`` − ``allocated``), in one query: a subquery per credit,
        so it composes with other annotations without multiplying rows."""
        allocated = (
            PaymentAllocation.objects.filter(credit=models.OuterRef("pk"), payment__voided_at__isnull=True)
            .order_by()
            .values("credit")
            .annotate(total=models.Sum("amount"))
            .values("total")
        )
        money = models.DecimalField(**MONEY)
        return self.annotate(
            allocated=Coalesce(
                models.Subquery(allocated, output_field=money), models.Value(Decimal("0.00"), output_field=money)
            ),
        ).annotate(residual=models.ExpressionWrapper(models.F("amount_due") - models.F("allocated"), output_field=money))

    def open(self):
        return self.filter(status=PartitaCredit.STATUS_OPEN)

    def overdue(self, day=None):
        """Open credits past their due date on ``day`` (default: today, Europe/Rome)."""
        day = day or timezone.localdate()
        return self.open().filter(due_date__lt=day)


class PartitaCredit(models.Model):
    """What a partita owes the mill (WP-PAG+ADM-5, payments §2.2-§2.3): born at the delivery,
    or provisional at a pickup without delivery. Never deleted: cancelled. The fiscal documents
    are linked through ``FiscalDocumentCredit``; the residual is ``amount_due`` minus the
    allocations of payments not voided (``PartitaCredit.objects.with_residual()``)."""

    STATUS_OPEN = "open"
    STATUS_SETTLED = "settled"
    STATUS_CANCELLED = "cancelled"
    STATUS_CHOICES = [(STATUS_OPEN, "Open"), (STATUS_SETTLED, "Settled"), (STATUS_CANCELLED, "Cancelled")]
    TERMS_B2B = "b2b"
    TERMS_PRIVATE = "private"
    TERMS_MEMBER = "member"
    TERMS_CUSTOMER = "customer"
    TERMS_AGREEMENT = "agreement"
    TERMS_CHOICES = [
        (TERMS_B2B, "Between businesses"),
        (TERMS_PRIVATE, "Private customer"),
        (TERMS_MEMBER, "Member"),
        (TERMS_CUSTOMER, "Customer's own terms"),
        (TERMS_AGREEMENT, "Agreement"),
    ]

    ticket = models.OneToOneField(QueueTicket, on_delete=models.PROTECT, related_name="credit")
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="credits")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="credits")
    amount_due = models.DecimalField(**MONEY)
    is_provisional = models.BooleanField(default=False, db_default=False)
    due_date = models.DateField(null=True, blank=True)
    terms_days = models.PositiveSmallIntegerField(default=0, db_default=0)
    terms_basis = models.CharField(max_length=12, choices=TERMS_CHOICES, blank=True, default="", db_default="")
    agreement_note = models.CharField(max_length=200, blank=True, default="", db_default="")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_OPEN, db_default=STATUS_OPEN)
    settled_at = models.DateTimeField(null=True, blank=True)
    overdue_notified_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    objects = PartitaCreditQuerySet.as_manager()

    class Meta:
        ordering = ["due_date", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount_due__gte=0), name="credit_amount_due_not_negative"),
        ]
        indexes = [
            models.Index(fields=["customer", "status"], name="credit_customer_status"),
            models.Index(fields=["status", "due_date"], name="credit_status_due_date"),
        ]

    def __str__(self) -> str:
        return f"Credito partita {self.ticket_id} ({self.status})"


VOID_ENTRY_ERROR = "entry_error"
VOID_FISCAL_CANCELLATION = "fiscal_cancellation"
# why a payment or a fiscal document is voided (review C4): a data entry error, or a fiscal
# cancellation, which names its corrective document (RT void or return, credit note art. 26)
VOID_KIND_CHOICES = [(VOID_ENTRY_ERROR, "Data entry error"), (VOID_FISCAL_CANCELLATION, "Fiscal cancellation")]


class FiscalDocument(models.Model):
    """A fiscal document issued by the mill (ADM-5, §5.2): the commercial document of the
    electronic cash register, an invoice, or another one. Immutable (number, date and amount
    never change): a mistake is voided with a reason and a new document is created.

    Review of wave E: an ``other`` document has a subtype (``other_kind``: self-invoice, exempt
    operation, other) and a note (C3); one of subtype ``other`` certifies nothing until an
    administrator confirms it (``confirmed_at``). A void says why (``void_kind``, C4), with the
    number and date of the corrective document for a fiscal cancellation."""

    KIND_COMMERCIAL = "commercial"
    KIND_INVOICE = "invoice"
    KIND_OTHER = "other"
    KIND_CHOICES = [(KIND_COMMERCIAL, "Commercial document"), (KIND_INVOICE, "Invoice"), (KIND_OTHER, "Other")]
    OTHER_SELF_INVOICE = "self_invoice"
    OTHER_EXEMPT = "exempt_operation"
    OTHER_OTHER = "other"
    OTHER_KIND_CHOICES = [(OTHER_SELF_INVOICE, "Self-invoice"), (OTHER_EXEMPT, "Exempt operation"), (OTHER_OTHER, "Other")]
    # the subtypes of ``other`` that certify without a confirmation
    OTHER_KINDS_CERTIFYING = (OTHER_SELF_INVOICE, OTHER_EXEMPT)
    SOURCE_MANUAL = "manual"
    SOURCE_FIC_IMPORT = "fic_import"
    # wave G (WG-F, §3.4): an e-invoice issued by the mill through the SdI (its ``einvoice``); it
    # certifies only once delivered or issued without delivery (``EInvoice.CERTIFYING_STATUSES``)
    SOURCE_SDI = "sdi"
    SOURCE_CHOICES = [(SOURCE_MANUAL, "Manual"), (SOURCE_FIC_IMPORT, "Fatture in Cloud import"), (SOURCE_SDI, "E-invoice (SdI)")]
    # wave G (WG-F, §3.6): what a commercial document of the cash register (RT) is, the original of
    # a void or a return, the payment split (gross: cash, electronic, not collected; their sum is
    # the amount) and the VAT breakdown ``[{"vat_rate", "nature", "taxable", "vat"}]`` (decimals as
    # text)
    RT_SALE = "sale"
    RT_VOID = "void"
    RT_RETURN = "return"
    RT_DOCUMENT_KIND_CHOICES = [("", "Not an RT document"), (RT_SALE, "Sale"), (RT_VOID, "Void"), (RT_RETURN, "Return")]

    kind = models.CharField(max_length=12, choices=KIND_CHOICES)
    number = models.CharField(max_length=40)
    rt_serial = models.CharField(max_length=20, blank=True, default="", db_default="")  # serial of the cash register
    issued_on = models.DateField()
    amount = models.DecimalField(**MONEY)
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="fiscal_documents")
    source = models.CharField(max_length=12, choices=SOURCE_CHOICES, default=SOURCE_MANUAL, db_default=SOURCE_MANUAL)
    external_id = models.CharField(max_length=64, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    other_kind = models.CharField(max_length=16, choices=OTHER_KIND_CHOICES, blank=True, default="", db_default="")
    confirmed_at = models.DateTimeField(null=True, blank=True)
    confirmed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_kind = models.CharField(max_length=20, choices=VOID_KIND_CHOICES, blank=True, default="", db_default="")
    corrective_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    corrective_date = models.DateField(null=True, blank=True)
    rt_document_kind = models.CharField(
        max_length=8, choices=RT_DOCUMENT_KIND_CHOICES, blank=True, default="", db_default=""
    )
    rt_original = models.ForeignKey(
        "self", on_delete=models.PROTECT, null=True, blank=True, related_name="rt_corrections"
    )
    amount_cash = models.DecimalField(**MONEY, null=True, blank=True)
    amount_electronic = models.DecimalField(**MONEY, null=True, blank=True)
    amount_not_collected = models.DecimalField(**MONEY, null=True, blank=True)
    vat_breakdown = models.JSONField(null=True, blank=True)

    class Meta:
        ordering = ["-issued_on", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="fiscal_document_amount_positive"),
            models.UniqueConstraint(
                fields=["kind", "rt_serial", "number", "issued_on"],
                condition=models.Q(voided_at__isnull=True),
                name="uq_fiscal_document_active",
            ),
            # wave G (WG-F, §3.6): only a commercial document is an RT document; a void or a return
            # names its original; the split is never negative and adds up to the amount
            models.CheckConstraint(
                condition=models.Q(rt_document_kind="") | models.Q(kind="commercial"), name="fiscal_document_rt_kind",
            ),
            models.CheckConstraint(
                condition=~models.Q(rt_document_kind__in=["void", "return"]) | models.Q(rt_original__isnull=False),
                name="fiscal_document_rt_original",
            ),
            models.CheckConstraint(
                condition=(models.Q(amount_cash__isnull=True) | models.Q(amount_cash__gte=0))
                & (models.Q(amount_electronic__isnull=True) | models.Q(amount_electronic__gte=0))
                & (models.Q(amount_not_collected__isnull=True) | models.Q(amount_not_collected__gte=0)),
                name="fiscal_document_split_not_negative",
            ),
            models.CheckConstraint(
                condition=models.Q(amount_cash__isnull=True, amount_electronic__isnull=True, amount_not_collected__isnull=True)
                | models.Q(amount=Coalesce(models.F("amount_cash"), Decimal("0"))
                           + Coalesce(models.F("amount_electronic"), Decimal("0"))
                           + Coalesce(models.F("amount_not_collected"), Decimal("0"))),
                name="fiscal_document_split_sum",
            ),
        ]
        indexes = [models.Index(fields=["customer", "issued_on"], name="fiscal_document_customer_date")]

    def __str__(self) -> str:
        return f"{self.kind} {self.number} ({self.issued_on})"

    @property
    def needs_confirmation(self) -> bool:
        """An ``other`` document that is not a self-invoice nor an exempt operation (C3)."""
        return self.kind == self.KIND_OTHER and self.other_kind not in self.OTHER_KINDS_CERTIFYING

    @property
    def certifies(self) -> bool:
        """Not voided, and confirmed when it needs it: it certifies its payments and partite. An
        e-invoice of the SdI (wave G) certifies only once delivered (RC) or issued without delivery
        (MC): one generated and not sent yet, or rejected (NS), certifies nothing (§3.4)."""
        if self.voided_at is not None:
            return False
        if self.source == self.SOURCE_SDI:
            try:
                return self.einvoice.status in EInvoice.CERTIFYING_STATUSES
            except ObjectDoesNotExist:
                return False
        return not self.needs_confirmation or self.confirmed_at is not None

    @classmethod
    def certifying_q(cls, prefix=""):
        """The ``Q`` of the documents that certify (``certifies``), through ``prefix`` (e.g.
        ``"document__"``)."""
        return models.Q(**{f"{prefix}voided_at__isnull": True}) & (
            ~models.Q(**{f"{prefix}kind": cls.KIND_OTHER})
            | models.Q(**{f"{prefix}other_kind__in": cls.OTHER_KINDS_CERTIFYING})
            | models.Q(**{f"{prefix}confirmed_at__isnull": False})
        ) & (
            ~models.Q(**{f"{prefix}source": cls.SOURCE_SDI})
            | models.Q(**{f"{prefix}einvoice__status__in": EInvoice.CERTIFYING_STATUSES})
        )


class Payment(models.Model):
    """A payment received from a customer (WP-PAG+ADM-5, payments §2.3): never deleted, voided
    (ADMINS, with ``void_kind``: review C4). Its fiscal document is ``fiscal_document``; without
    one the payment carries the reason the document is still to be issued and a reconciliation
    item is open. ``oil`` is a method of the past only: a payment in oil goes through the molenda
    at the delivery (review B2), ``POST /payments/`` refuses it."""

    METHOD_CASH = "cash"
    METHOD_POS = "pos"
    METHOD_BANK_TRANSFER = "bank_transfer"
    METHOD_CHEQUE = "cheque"
    METHOD_OIL = "oil"
    METHOD_OTHER = "other"
    METHOD_CHOICES = [
        (METHOD_CASH, "Cash"),
        (METHOD_POS, "Card (POS)"),
        (METHOD_BANK_TRANSFER, "Bank transfer"),
        (METHOD_CHEQUE, "Cheque"),
        (METHOD_OIL, "Oil"),
        (METHOD_OTHER, "Other"),
    ]

    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="payments")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="payments")  # of ``received_on``
    received_on = models.DateField()
    amount = models.DecimalField(**MONEY)
    method = models.CharField(max_length=16, choices=METHOD_CHOICES)
    oil_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    oil_value_per_kg = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    reference = models.CharField(max_length=64, blank=True, default="", db_default="")  # CRO/TRN, POS, cheque number
    fiscal_document = models.ForeignKey(
        FiscalDocument, on_delete=models.PROTECT, null=True, blank=True, related_name="payments"
    )
    document_pending_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    recorded_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    recorded_by_username = models.CharField(max_length=150, blank=True, default="", db_default="")
    recorded_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    void_kind = models.CharField(max_length=20, choices=VOID_KIND_CHOICES, blank=True, default="", db_default="")
    corrective_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    corrective_date = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ["-received_on", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="payment_amount_positive"),
            models.CheckConstraint(
                condition=(
                    models.Q(method="oil", oil_kg__isnull=False, oil_value_per_kg__isnull=False)
                    | (~models.Q(method="oil") & models.Q(oil_kg__isnull=True, oil_value_per_kg__isnull=True))
                ),
                name="payment_oil_fields",
            ),
        ]
        indexes = [models.Index(fields=["customer", "received_on"], name="payment_customer_received")]

    def __str__(self) -> str:
        return f"Incasso {self.id} ({self.method} {self.amount})"


class PaymentAllocation(models.Model):
    """The part of a payment allocated to a credit (payments §2.4) or, wave H (WH-P,
    docs/specs/parere-ondata-h.md §1.2 point 9; migration 0130), to a bulk oil sale of the mill
    (``bulk_sale``: the buyer pays its total): never above its residual. Exactly one of the two."""

    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, related_name="allocations")
    credit = models.ForeignKey(PartitaCredit, on_delete=models.PROTECT, null=True, blank=True, related_name="allocations")
    bulk_sale = models.ForeignKey("BulkOilSale", on_delete=models.PROTECT, null=True, blank=True, related_name="allocations")
    amount = models.DecimalField(**MONEY)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["payment", "credit"], name="uq_payment_allocation"),
            models.UniqueConstraint(fields=["payment", "bulk_sale"], name="uq_payment_allocation_bulk_sale"),
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="payment_allocation_amount_positive"),
            models.CheckConstraint(
                condition=models.Q(credit__isnull=False, bulk_sale__isnull=True)
                | models.Q(credit__isnull=True, bulk_sale__isnull=False),
                name="payment_allocation_one_target",
            ),
        ]


# --- wave H, H0-3 and H0-12: the olives of the mill and the payments to the suppliers (schema only) ---


class OliveIntake(models.Model):
    """The olives that became the mill's (wave H, H0-3; docs/specs/parere-ondata-h.md §1.2 point 4,
    §2.2 point 1): a purchase, a member's contribution (conferimento) or the mill's own harvest, born
    from one validated weighing of account ``own``. The same effect in the register (a load of
    olives of the mill: A1/A2/A3 by the supplier's area, AP for the own harvest) and the same prices.
    The schema only: WH-P owns the service (``services.purchases``: the intake at the validation,
    its valuation and its reversal), WH-C creates the contributions. WH-P adds the link to its
    purchase contract (``contract``, a nullable FK of migration 0114+).

    ``supplier``: the counterparty (null only for ``own_harvest``); ``kg`` and ``received_at``
    copied from the weighing (net kg, 3 decimals; ``occurred_at``). The valuation: ``price_status``
    ``open`` → ``priced`` → ``approved`` (frozen: ``price_approved_immutable``), with the yield used
    for the price (never written on the batch nor on the B3: §1.2 point 3), the category, the unit
    price and the amount. A mistake is voided with a reason (the A1 gets its cancellation). Audit
    ``purchase.*`` with ids, kg and amounts, never the supplier's name."""

    KIND_PURCHASE = "purchase"
    KIND_CONTRIBUTION = "contribution"
    KIND_OWN_HARVEST = "own_harvest"
    KIND_CHOICES = [
        (KIND_PURCHASE, "Purchase"),
        (KIND_CONTRIBUTION, "Member's contribution"),
        (KIND_OWN_HARVEST, "Own harvest"),
    ]
    PRICE_OPEN = "open"
    PRICE_PRICED = "priced"
    PRICE_APPROVED = "approved"
    PRICE_STATUS_CHOICES = [(PRICE_OPEN, "Open"), (PRICE_PRICED, "Priced"), (PRICE_APPROVED, "Approved")]
    # the yield the price uses (§1.2 point 3): the partita's industrial yield, a laboratory's, or one
    # agreed by contract (kept apart: ``price_yield_differs_from_register``)
    YIELD_INDUSTRIAL = "industrial"
    YIELD_LAB = "lab"
    YIELD_CONVENTIONAL = "conventional"
    YIELD_BASIS_CHOICES = [
        ("", "Not used"), (YIELD_INDUSTRIAL, "Industrial (the partita's)"), (YIELD_LAB, "Laboratory"),
        (YIELD_CONVENTIONAL, "Agreed by contract"),
    ]

    weighing = models.OneToOneField(Weighing, on_delete=models.PROTECT, related_name="olive_intake")
    kind = models.CharField(max_length=16, choices=KIND_CHOICES)
    supplier = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="olive_intakes")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="olive_intakes")  # of ``received_at``
    kg = models.DecimalField(max_digits=10, decimal_places=3)
    received_at = models.DateTimeField()
    price_status = models.CharField(max_length=10, choices=PRICE_STATUS_CHOICES, default=PRICE_OPEN, db_default=PRICE_OPEN)
    yield_percent = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    yield_basis = models.CharField(max_length=12, choices=YIELD_BASIS_CHOICES, blank=True, default="", db_default="")
    category = models.CharField(max_length=16, blank=True, default="", db_default="")  # oil_categories, for per_quality
    unit_price = models.DecimalField(max_digits=10, decimal_places=4, null=True, blank=True)  # € per the price's unit
    amount = models.DecimalField(**MONEY, null=True, blank=True)
    priced_at = models.DateTimeField(null=True, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())
    # --- WH-P (migration 0114, §1.2 points 2-4): the contract, the valuation and the register key ---
    # the purchase contract the olives are delivered under (null: none, ``contract_missing``)
    contract = models.ForeignKey(
        "PurchaseContract", on_delete=models.PROTECT, null=True, blank=True, related_name="intakes"
    )
    # the price mode used (the contract's at the valuation), the oil attributed to the intake (its
    # partita's when the partita is of one supplier), the analysis of a ``per_quality`` price, the
    # day the amount was established (D.Lgs. 198/2021 art. 4: the payment term runs from the later of
    # the delivery and this day) and the lines of the valuation (base and premiums, decimals as text)
    price_mode = models.CharField(max_length=16, blank=True, default="", db_default="")
    oil_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    analysis = models.ForeignKey(
        "OilAnalysis", on_delete=models.PROTECT, null=True, blank=True, related_name="olive_intakes"
    )
    amount_fixed_on = models.DateField(null=True, blank=True)
    price_lines = models.JSONField(default=list, db_default=[], blank=True)
    # the warnings found when the intake was recorded (codes and ids only: ``contract_missing``,
    # ``FASCICOLO_REQUIRED``, ``olive_trader_delivery_late``...), the ones confirmed and why
    warnings = models.JSONField(default=list, db_default=[], blank=True)
    acknowledged = models.JSONField(default=list, db_default=[], blank=True)
    confirmation_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    # the SIAN key of its A1/A2/A3 (AP), chosen when recorded (``a1_aggregation``) and never changed:
    # ``intake:<id>`` or ``intake_day:<supplier>:<aaaammgg>``
    sian_key = models.CharField(max_length=64, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-received_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(kg__gt=0), name="olive_intake_kg_positive"),
            # the own harvest has no counterparty (AP), a purchase and a contribution have one (A1-A3)
            models.CheckConstraint(
                condition=models.Q(kind="own_harvest", supplier__isnull=True)
                | (~models.Q(kind="own_harvest") & models.Q(supplier__isnull=False)),
                name="olive_intake_supplier",
            ),
            models.CheckConstraint(
                condition=~models.Q(price_status="approved") | models.Q(amount__isnull=False, approved_at__isnull=False),
                name="olive_intake_approved_has_amount",
            ),
            models.CheckConstraint(condition=models.Q(amount__isnull=True) | models.Q(amount__gte=0),
                                   name="olive_intake_amount_not_negative"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="olive_intake_void_reason"),
        ]
        indexes = [
            models.Index(fields=["supplier", "received_at"], name="olive_intake_supplier_received"),
            models.Index(fields=["sian_key"], name="olive_intake_sian_key"),
        ]

    def __str__(self) -> str:
        return f"Assunzione di olive {self.id} ({self.kind})"


class SupplierPayment(models.Model):
    """A payment made by the mill to a supplier (wave H, H0-12; §1.2 point 10): olives or bulk oil
    bought, a member's settlement (WH-C). The schema only: WH-P owns the service (the cash limit of
    D.Lgs. 231/2007 art. 49, which applies to the mill paying too: 409 ``cash_limit``; the due dates
    of D.Lgs. 198/2021 art. 4). Never deleted: voided with ``void_kind`` and a reason
    (``supplier_payment_void_roles``, ADMINS by default). The method as ``Payment``'s, without
    ``oil``. Audit ``supplier_payment.*`` with ids and amounts, never the supplier's name."""

    METHOD_CASH = Payment.METHOD_CASH
    METHOD_POS = Payment.METHOD_POS
    METHOD_BANK_TRANSFER = Payment.METHOD_BANK_TRANSFER
    METHOD_CHEQUE = Payment.METHOD_CHEQUE
    METHOD_OTHER = Payment.METHOD_OTHER
    METHOD_CHOICES = [choice for choice in Payment.METHOD_CHOICES if choice[0] != Payment.METHOD_OIL]

    supplier = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="supplier_payments")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="supplier_payments")  # of ``paid_on``
    paid_on = models.DateField()
    amount = models.DecimalField(**MONEY)
    method = models.CharField(max_length=16, choices=METHOD_CHOICES)
    reference = models.CharField(max_length=64, blank=True, default="", db_default="")  # CRO/TRN, cheque number
    notes = models.TextField(blank=True, default="", db_default="")
    recorded_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    recorded_at = models.DateTimeField(default=timezone.now, db_default=Now())
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    void_kind = models.CharField(max_length=20, choices=VOID_KIND_CHOICES, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-paid_on", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="supplier_payment_amount_positive"),
            models.CheckConstraint(condition=~models.Q(method="oil"), name="supplier_payment_method_not_oil"),
            models.CheckConstraint(
                condition=models.Q(voided_at__isnull=True) | (~models.Q(void_reason="") & ~models.Q(void_kind="")),
                name="supplier_payment_void_reason",
            ),
        ]
        indexes = [models.Index(fields=["supplier", "paid_on"], name="supplier_payment_supplier_paid")]

    def __str__(self) -> str:
        return f"Pagamento al fornitore {self.id} ({self.method} {self.amount})"


class SupplierPaymentAllocation(models.Model):
    """The part of a supplier payment allocated to what it pays (wave H, H0-12): an ``OliveIntake``, a bulk
    oil purchase (WH-P) or a member's settlement (WH-C), exactly one of them
    (``supplier_payment_allocation_target``). Never above what is due (WH-P's service)."""

    payment = models.ForeignKey(SupplierPayment, on_delete=models.PROTECT, related_name="allocations")
    intake = models.ForeignKey(OliveIntake, on_delete=models.PROTECT, null=True, blank=True, related_name="allocations")
    # WH-P (migration 0114): a bulk oil purchase (a supplier's, or a customer's oil bought by the mill)
    oil_purchase = models.ForeignKey(
        "OilPurchase", on_delete=models.PROTECT, null=True, blank=True, related_name="allocations"
    )
    # WH-C (migration 0121): what the cooperative owes a member (an advance, a balance, a ristorno paid)
    member_settlement = models.ForeignKey(
        "MemberSettlement", on_delete=models.PROTECT, null=True, blank=True, related_name="allocations"
    )
    # WH-C fix round (migration 0123, domain review B-2): with ``member_invoice_mode=member_issues`` the
    # member's own invoice of this payment (every payment is an operation effected, art. 34 c. 7)
    member_document = models.ForeignKey(
        "PurchaseDocument", on_delete=models.PROTECT, null=True, blank=True, related_name="member_allocations"
    )
    amount = models.DecimalField(**MONEY)
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="supplier_payment_allocation_amount_positive"),
            # WH-P, widened by WH-C: exactly one of the targets (an intake, an oil purchase, a member's settlement)
            models.CheckConstraint(
                condition=models.Q(intake__isnull=False, oil_purchase__isnull=True, member_settlement__isnull=True)
                | models.Q(intake__isnull=True, oil_purchase__isnull=False, member_settlement__isnull=True)
                | models.Q(intake__isnull=True, oil_purchase__isnull=True, member_settlement__isnull=False),
                name="supplier_payment_allocation_target",
            ),
            models.UniqueConstraint(fields=["payment", "intake"], condition=models.Q(intake__isnull=False),
                                    name="uq_supplier_payment_allocation_intake"),
            models.UniqueConstraint(fields=["payment", "oil_purchase"], condition=models.Q(oil_purchase__isnull=False),
                                    name="uq_supplier_payment_allocation_oil_purchase"),
            models.UniqueConstraint(fields=["payment", "member_settlement"], condition=models.Q(member_settlement__isnull=False),
                                    name="uq_supplier_payment_allocation_member_settlement"),
        ]


# --- wave H, WH-P: the own account's contracts, bulk oil bought and sold, suppliers' documents (0114) ---


class PurchaseContract(models.Model):
    """A written contract of transfer of agricultural products (WH-P, docs/specs/parere-ondata-h.md
    §1.2 point 2; D.Lgs. 198/2021 art. 3): the mill buys olives or bulk oil from a supplier, or
    sells bulk oil (``bulk_oil_sale``: the mill is then the "fornitore", art. 2 lett. i). Numbered
    per year of ``start_date`` (``numbering.allocate("contract:<aaaa>")``). A duration below
    ``AGRI_CONTRACT_MIN_MONTHS`` needs ``derogation_reason`` (art. 3 c. 4: otherwise it counts as
    twelve months). Prices versioned by day in ``PurchaseContractPrice``. Never deleted: voided with a
    reason while no intake nor purchase uses it. ``signed_file``: the signed copy (personal data,
    served only to the STAFF with ``no-store``). Audit ``purchase.contract_*`` with ids, codes, kg and
    amounts, never the counterparty's name."""

    SUBJECT_OLIVES = "olives"
    SUBJECT_BULK_OIL = "bulk_oil"
    SUBJECT_BULK_OIL_SALE = "bulk_oil_sale"
    SUBJECT_CHOICES = [
        (SUBJECT_OLIVES, "Olives bought"), (SUBJECT_BULK_OIL, "Bulk oil bought"), (SUBJECT_BULK_OIL_SALE, "Bulk oil sold"),
    ]
    PRICE_PER_KG_OLIVES = "per_kg_olives"
    PRICE_PER_YIELD = "per_yield"
    PRICE_PER_KG_OIL = "per_kg_oil"
    PRICE_PER_QUALITY = "per_quality"
    PRICE_TO_BE_FIXED = "to_be_fixed"
    PRICE_MODE_CHOICES = [
        (PRICE_PER_KG_OLIVES, "EUR per kg of olives"),
        (PRICE_PER_YIELD, "EUR per kg of olives per point of yield"),
        (PRICE_PER_KG_OIL, "EUR per kg of oil obtained"),
        (PRICE_PER_QUALITY, "EUR per kg of oil by category"),
        (PRICE_TO_BE_FIXED, "Determinable price, fixed later"),
    ]
    # the modes that need the individual yield of the supplier's olives (``yield_not_individual``)
    YIELD_MODES = (PRICE_PER_YIELD, PRICE_PER_KG_OIL, PRICE_PER_QUALITY)
    YIELD_INDUSTRIAL = "industrial"
    YIELD_LAB = "lab"
    YIELD_BASIS_CHOICES = [(YIELD_INDUSTRIAL, "Industrial yield of the partita"), (YIELD_LAB, "Laboratory yield")]

    counterparty = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="purchase_contracts")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="purchase_contracts")
    year = models.PositiveSmallIntegerField()
    number = models.PositiveIntegerField()
    subject = models.CharField(max_length=16, choices=SUBJECT_CHOICES)
    start_date = models.DateField()
    end_date = models.DateField()
    expected_kg = models.DecimalField(max_digits=12, decimal_places=3, null=True, blank=True)
    max_kg = models.DecimalField(max_digits=12, decimal_places=3, null=True, blank=True)
    cultivar = models.ForeignKey("Cultivar", on_delete=models.PROTECT, null=True, blank=True, related_name="purchase_contracts")
    is_organic = models.BooleanField(default=False, db_default=False)
    certification = models.CharField(max_length=3, blank=True, default="", db_default="")
    certification_name = models.CharField(max_length=120, blank=True, default="", db_default="")
    harvest_method = models.CharField(max_length=12, blank=True, default="", db_default="")
    max_days_harvest_to_delivery = models.PositiveSmallIntegerField(null=True, blank=True)
    price_mode = models.CharField(max_length=16, choices=PRICE_MODE_CHOICES)
    # ``to_be_fixed``: the criterion and the day the price is fixed (art. 3 c. 2, "determinabile")
    price_criterion = models.TextField(blank=True, default="", db_default="")
    price_fixing_date = models.DateField(null=True, blank=True)
    yield_basis = models.CharField(max_length=12, choices=YIELD_BASIS_CHOICES, default=YIELD_INDUSTRIAL,
                                   db_default=YIELD_INDUSTRIAL)
    # a yield agreed by contract, kept apart from the register (``price_yield_differs_from_register``)
    conventional_yield_percent = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    payment_terms_days = models.PositiveSmallIntegerField(null=True, blank=True)
    payment_terms = models.TextField(blank=True, default="", db_default="")
    delivery_terms = models.TextField(blank=True, default="", db_default="")
    signed_on = models.DateField(null=True, blank=True)
    signed_file = models.ForeignKey(
        "ProtectedFile", on_delete=models.PROTECT, null=True, blank=True, related_name="purchase_contracts"
    )
    derogation_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-start_date", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["year", "number"], name="uq_purchase_contract_number_per_year"),
            models.CheckConstraint(condition=models.Q(end_date__gte=models.F("start_date")), name="purchase_contract_dates"),
            models.CheckConstraint(condition=models.Q(max_kg__isnull=True) | models.Q(max_kg__gt=0),
                                   name="purchase_contract_max_kg_positive"),
            models.CheckConstraint(condition=models.Q(expected_kg__isnull=True) | models.Q(expected_kg__gt=0),
                                   name="purchase_contract_expected_kg_positive"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="purchase_contract_void_reason"),
        ]
        indexes = [models.Index(fields=["counterparty", "start_date"], name="purchase_contract_party_start")]

    def __str__(self) -> str:
        return f"Contratto {self.number}/{self.year}"


class PurchaseContractPrice(models.Model):
    """A price of a contract from a day on (WH-P, §1.2 point 3): the ``base`` price of its mode (EUR
    per kg of olives, per point of yield, per kg of oil; for ``per_quality`` one row per category of
    the oil), or a ``premium`` agreed by contract (organic, DOP/IGP, a cultivar) added per kg of the
    same basis. 4 decimals. Immutable: a new price is a new row with a later ``valid_from``."""

    KIND_BASE = "base"
    KIND_PREMIUM = "premium"
    KIND_CHOICES = [(KIND_BASE, "Base price"), (KIND_PREMIUM, "Contractual premium")]
    PREMIUM_ORGANIC = "organic"
    PREMIUM_CERTIFIED = "certified"
    PREMIUM_CULTIVAR = "cultivar"
    PREMIUM_CHOICES = [("", "Not a premium"), (PREMIUM_ORGANIC, "Organic"), (PREMIUM_CERTIFIED, "DOP/IGP"),
                       (PREMIUM_CULTIVAR, "Cultivar")]

    contract = models.ForeignKey(PurchaseContract, on_delete=models.PROTECT, related_name="prices")
    valid_from = models.DateField()
    kind = models.CharField(max_length=8, choices=KIND_CHOICES, default=KIND_BASE, db_default=KIND_BASE)
    category = models.CharField(max_length=16, blank=True, default="", db_default="")  # oil_categories, per_quality
    premium = models.CharField(max_length=12, choices=PREMIUM_CHOICES, blank=True, default="", db_default="")
    cultivar = models.ForeignKey("Cultivar", on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    unit_price = models.DecimalField(max_digits=10, decimal_places=4)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["contract", "-valid_from", "kind", "category", "premium", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(unit_price__gte=0), name="purchase_contract_price_not_negative"),
            models.CheckConstraint(
                condition=(models.Q(kind="base") & models.Q(premium=""))
                | (models.Q(kind="premium") & ~models.Q(premium="") & models.Q(category="")),
                name="purchase_contract_price_kind",
            ),
            models.CheckConstraint(condition=models.Q(cultivar__isnull=True) | models.Q(premium="cultivar"),
                                   name="purchase_contract_price_cultivar"),
        ]


class OilPurchase(models.Model):
    """Bulk oil the mill bought (WH-P, §1.2 points 6-7), loaded into one of its tanks with a
    ``purchase_load`` (C0/C1/C2 by the seller's area, ``movement:<id>`` of the load):

    - ``supplier``: from a company, with the category it declares, its origin (the register's one,
      ``origin_code``, may be the destination tank's designation after a confirmation:
      ``origin_tank_mismatch``, guida v6 p. 56), its DDT and the analysis it sent;
    - ``customer_tank``: a customer's oil in deposit (T0B) bought by the mill: the
      ``sold_to_mill_unload`` (T6, "vedasi note", guida v6 p. 82) of the customer's oil and the C0 of
      the mill, the same tank or another;
    - ``customer_milling``: the oil of a partita given back at once (T0A) and bought in part: the C0 of
      the part bought (the T0A registers all the oil).

    Never edited: voided with a reason (its movements reversed). Audit ``purchase.oil_*`` with ids,
    kg, codes and amounts, never a name."""

    SOURCE_SUPPLIER = "supplier"
    SOURCE_CUSTOMER_TANK = "customer_tank"
    SOURCE_CUSTOMER_MILLING = "customer_milling"
    SOURCE_CHOICES = [
        (SOURCE_SUPPLIER, "Bought from a supplier"),
        (SOURCE_CUSTOMER_TANK, "A customer's oil in deposit bought by the mill"),
        (SOURCE_CUSTOMER_MILLING, "A customer's oil bought at the milling (T0A)"),
    ]

    source = models.CharField(max_length=16, choices=SOURCE_CHOICES)
    supplier = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="oil_sales_to_mill")
    contract = models.ForeignKey(PurchaseContract, on_delete=models.PROTECT, null=True, blank=True, related_name="oil_purchases")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="oil_purchases")
    purchased_at = models.DateTimeField()
    tank = models.ForeignKey(StorageTank, on_delete=models.PROTECT, related_name="oil_purchases")
    kg = models.DecimalField(max_digits=10, decimal_places=2)
    category = models.CharField(max_length=16)
    declared_origin_code = models.CharField(max_length=2, blank=True, default="", db_default="")
    declared_origin_specific = models.CharField(max_length=60, blank=True, default="", db_default="")
    origin_code = models.CharField(max_length=2, blank=True, default="", db_default="")
    origin_specific = models.CharField(max_length=60, blank=True, default="", db_default="")
    is_organic = models.BooleanField(default=False, db_default=False)
    certification = models.CharField(max_length=3, blank=True, default="", db_default="")
    certification_name = models.CharField(max_length=120, blank=True, default="", db_default="")
    ddt_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    ddt_date = models.DateField(null=True, blank=True)
    analysis_file = models.ForeignKey(
        "ProtectedFile", on_delete=models.PROTECT, null=True, blank=True, related_name="oil_purchases"
    )
    unit_price = models.DecimalField(max_digits=10, decimal_places=4, null=True, blank=True)
    amount = models.DecimalField(**MONEY, null=True, blank=True)
    amount_fixed_on = models.DateField(null=True, blank=True)
    from_tank = models.ForeignKey(StorageTank, on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    ticket = models.ForeignKey(QueueTicket, on_delete=models.PROTECT, null=True, blank=True, related_name="oil_purchases")
    load_movement = models.OneToOneField(
        TankMovement, on_delete=models.PROTECT, null=True, blank=True, related_name="oil_purchase_load"
    )
    unload_movement = models.OneToOneField(
        TankMovement, on_delete=models.PROTECT, null=True, blank=True, related_name="oil_purchase_unload"
    )
    warnings = models.JSONField(default=list, db_default=[], blank=True)
    acknowledged = models.JSONField(default=list, db_default=[], blank=True)
    confirmation_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["-purchased_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(kg__gt=0), name="oil_purchase_kg_positive"),
            models.CheckConstraint(condition=models.Q(amount__isnull=True) | models.Q(amount__gte=0),
                                   name="oil_purchase_amount_not_negative"),
            models.CheckConstraint(condition=~models.Q(source="customer_tank") | models.Q(from_tank__isnull=False),
                                   name="oil_purchase_customer_tank_source"),
            models.CheckConstraint(condition=~models.Q(source="customer_milling") | models.Q(ticket__isnull=False),
                                   name="oil_purchase_customer_milling_ticket"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="oil_purchase_void_reason"),
        ]
        indexes = [models.Index(fields=["supplier", "purchased_at"], name="oil_purchase_supplier_at")]

    def __str__(self) -> str:
        return f"Acquisto di olio {self.id} ({self.source})"


class BulkOilSale(models.Model):
    """Bulk oil the mill sold (WH-P, §1.2 point 9): its lines per tank, each a ``sale_unload`` with
    its register line ``sale:<line id>`` (S1/S2/S3 by the buyer's area; S5 to a third party's deposit,
    the oil still the mill's; S4 to another establishment of the company). ``recipient``: who receives
    the goods when it is not the buyer (a triangulation, guida v6 p. 83: the line's ``customer`` is the
    recipient, ``principal_customer`` the buyer). Oil "in attesa di classificazione" is not sold
    (``category_unclassified_sale``, policy ``bulk_sale_unclassified``). The DDT (``DeliveryNote`` of
    kind ``oil_sale``) and the invoice (TD01 within 12 days, or TD24 with the month's DDTs: policy
    ``bulk_sale_invoice_mode``) follow. Never edited: voided with a reason (its movements reversed,
    409 ``sale_in_ddt`` while its DDT is issued)."""

    DEST_SALE = "sale"
    DEST_THIRD_PARTY_DEPOSIT = "third_party_deposit"
    DEST_OWN_SITE = "own_site"
    DESTINATION_CHOICES = [
        (DEST_SALE, "Sale (S1/S2/S3)"),
        (DEST_THIRD_PARTY_DEPOSIT, "To a third party's deposit (S5)"),
        (DEST_OWN_SITE, "To another establishment of the company (S4)"),
    ]

    buyer = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="bulk_oil_purchases")
    recipient = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="bulk_oil_receptions")
    contract = models.ForeignKey(PurchaseContract, on_delete=models.PROTECT, null=True, blank=True, related_name="bulk_sales")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="bulk_oil_sales")
    destination = models.CharField(max_length=20, choices=DESTINATION_CHOICES, default=DEST_SALE, db_default=DEST_SALE)
    delivered_at = models.DateTimeField()
    taxable_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    vat_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    delivery_note = models.ForeignKey(
        "DeliveryNote", on_delete=models.PROTECT, null=True, blank=True, related_name="bulk_sales"
    )
    warnings = models.JSONField(default=list, db_default=[], blank=True)
    acknowledged = models.JSONField(default=list, db_default=[], blank=True)
    confirmation_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["-delivered_at", "-id"]
        constraints = [
            # a sale and a deposit have their counterparty; a transfer between the company's sites none
            models.CheckConstraint(
                condition=models.Q(destination="own_site", buyer__isnull=True, recipient__isnull=True)
                | (~models.Q(destination="own_site") & models.Q(buyer__isnull=False)),
                name="bulk_oil_sale_parties",
            ),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="bulk_oil_sale_void_reason"),
        ]
        indexes = [models.Index(fields=["buyer", "delivered_at"], name="bulk_oil_sale_buyer_at")]

    def __str__(self) -> str:
        return f"Vendita di olio sfuso {self.id}"


class BulkOilSaleLine(models.Model):
    """A tank of a bulk sale (WH-P): its kg, the register's category of the oil there and its
    provenance at the sale, the analysis it refers to, the price per kg (4 decimals), the net amount
    and the VAT rate (explicit and saved: ``DEFAULT_VAT_RATE`` is the milling's, never a sale's)."""

    sale = models.ForeignKey(BulkOilSale, on_delete=models.CASCADE, related_name="lines")
    tank = models.ForeignKey(StorageTank, on_delete=models.PROTECT, related_name="bulk_sale_lines")
    kg = models.DecimalField(max_digits=10, decimal_places=2)
    category = models.CharField(max_length=16, blank=True, default="", db_default="")
    origin_code = models.CharField(max_length=2, blank=True, default="", db_default="")
    origin_specific = models.CharField(max_length=60, blank=True, default="", db_default="")
    is_organic = models.BooleanField(default=False, db_default=False)
    certification = models.CharField(max_length=3, blank=True, default="", db_default="")
    certification_name = models.CharField(max_length=120, blank=True, default="", db_default="")
    analysis = models.ForeignKey("OilAnalysis", on_delete=models.PROTECT, null=True, blank=True, related_name="bulk_sale_lines")
    unit_price = models.DecimalField(max_digits=10, decimal_places=4, null=True, blank=True)
    amount = models.DecimalField(**MONEY, null=True, blank=True)
    vat_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    vat_nature = models.CharField(max_length=6, blank=True, default="", db_default="")
    tank_movement = models.OneToOneField(
        TankMovement, on_delete=models.PROTECT, null=True, blank=True, related_name="bulk_sale_line"
    )

    class Meta:
        ordering = ["sale", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(kg__gt=0), name="bulk_oil_sale_line_kg_positive"),
            models.CheckConstraint(condition=models.Q(amount__isnull=True) | models.Q(amount__gte=0),
                                   name="bulk_oil_sale_line_amount_not_negative"),
            models.CheckConstraint(
                condition=models.Q(vat_rate__isnull=True) | models.Q(vat_rate__gte=0, vat_rate__lte=100),
                name="bulk_oil_sale_line_vat_rate_range",
            ),
        ]


class PurchaseDocument(models.Model):
    """A document of a supplier the mill received (WH-P, §1.2 point 8): the purchase invoice (TD01, or
    TD24 with the month's DDTs) of a supplier in the special, ordinary or flat-rate regime, with its
    amounts and its file (``purchase_document``, personal data). Linked to the intakes and the oil
    purchases it bills (``PurchaseDocumentLink``). The self-invoice of an exempt producer is the
    mill's own e-invoice (series AF), not this. Voided with a reason, never deleted."""

    TYPE_CHOICES = [("TD01", "TD01 invoice"), ("TD24", "TD24 deferred invoice"), ("TD02", "TD02 advance invoice"),
                    ("TD04", "TD04 credit note"), ("other", "Other document")]

    supplier = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="purchase_documents")
    document_type = models.CharField(max_length=5, choices=TYPE_CHOICES, default="TD01", db_default="TD01")
    number = models.CharField(max_length=40)
    issued_on = models.DateField()
    received_on = models.DateField(null=True, blank=True)
    taxable_amount = models.DecimalField(max_digits=12, decimal_places=2)
    vat_amount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0"), db_default=Decimal("0"))
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    file = models.ForeignKey("ProtectedFile", on_delete=models.PROTECT, null=True, blank=True, related_name="purchase_documents")
    notes = models.TextField(blank=True, default="", db_default="")
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["-issued_on", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["supplier", "number", "issued_on"], condition=models.Q(voided_at__isnull=True),
                                    name="uq_purchase_document_active"),
            models.CheckConstraint(condition=models.Q(taxable_amount__gte=0, vat_amount__gte=0, total_amount__gt=0),
                                   name="purchase_document_amounts"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="purchase_document_void_reason"),
        ]

    def __str__(self) -> str:
        return f"Documento del fornitore {self.number} ({self.issued_on})"


class PurchaseDocumentLink(models.Model):
    """What a supplier's document bills: one intake or one oil purchase per link (WH-P)."""

    document = models.ForeignKey(PurchaseDocument, on_delete=models.PROTECT, related_name="links")
    intake = models.ForeignKey(OliveIntake, on_delete=models.PROTECT, null=True, blank=True, related_name="document_links")
    oil_purchase = models.ForeignKey(OilPurchase, on_delete=models.PROTECT, null=True, blank=True, related_name="document_links")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(intake__isnull=False, oil_purchase__isnull=True)
                | models.Q(intake__isnull=True, oil_purchase__isnull=False),
                name="purchase_document_link_target",
            ),
            models.UniqueConstraint(fields=["document", "intake"], condition=models.Q(intake__isnull=False),
                                    name="uq_purchase_document_link_intake"),
            models.UniqueConstraint(fields=["document", "oil_purchase"], condition=models.Q(oil_purchase__isnull=False),
                                    name="uq_purchase_document_link_oil_purchase"),
        ]


# --- wave H, WH-C: the cooperative (docs/specs/parere-ondata-h.md §2; migration 0121) ------------------


class Member(models.Model):
    """A member in the cooperative's members' book (libro soci, WH-C §2.2 point 2): one per customer,
    numbered once and never reused (``numbering.allocate("member")``, or the number of the paper book
    given at the admission, 409 ``member_number_taken``). The admission (the application, the board's
    resolution, its date and files in the protected archive, kind ``member_document``) and the exit
    (``withdrawn``, ``excluded``, ``deceased``, with the date, the cause and the resolution).
    ``Customer.is_member`` follows the status (only services.cooperative writes it). Personal and
    economic data: the ADMINS only (``cooperative.members``), never in the portal, the events or the
    audit (the audit names the member's number and ids)."""

    CATEGORY_COOPERATOR = "cooperator"
    CATEGORY_INVESTOR = "investor"  # socio sovventore (L. 59/1992, not read)
    CATEGORY_CHOICES = [(CATEGORY_COOPERATOR, "Cooperator"), (CATEGORY_INVESTOR, "Investor (sovventore)")]
    STATUS_ACTIVE = "active"
    STATUS_WITHDRAWN = "withdrawn"
    STATUS_EXCLUDED = "excluded"
    STATUS_DECEASED = "deceased"
    STATUS_CHOICES = [
        (STATUS_ACTIVE, "Active"), (STATUS_WITHDRAWN, "Withdrawn (recesso)"), (STATUS_EXCLUDED, "Excluded"),
        (STATUS_DECEASED, "Deceased"),
    ]
    EXIT_STATUSES = (STATUS_WITHDRAWN, STATUS_EXCLUDED, STATUS_DECEASED)

    customer = models.OneToOneField(Customer, on_delete=models.PROTECT, related_name="member")
    number = models.PositiveIntegerField(unique=True)
    category = models.CharField(max_length=12, choices=CATEGORY_CHOICES, default=CATEGORY_COOPERATOR,
                                db_default=CATEGORY_COOPERATOR)
    application_date = models.DateField(null=True, blank=True)
    application_file = models.ForeignKey(
        "ProtectedFile", on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    admission_date = models.DateField()
    admission_resolution = models.CharField(max_length=120)  # e.g. "Delibera del CdA n. 12"
    admission_resolution_date = models.DateField(null=True, blank=True)
    admission_file = models.ForeignKey("ProtectedFile", on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_ACTIVE, db_default=STATUS_ACTIVE)
    exit_date = models.DateField(null=True, blank=True)
    exit_cause = models.CharField(max_length=200, blank=True, default="", db_default="")
    exit_resolution = models.CharField(max_length=120, blank=True, default="", db_default="")
    exit_resolution_date = models.DateField(null=True, blank=True)
    exit_file = models.ForeignKey("ProtectedFile", on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    # WH-C fix round (migration 0123, domain review A-3): the member may have the 12.50 % withheld on its
    # ristorni to capital (DL 63/2002 art. 6 c. 2; from 2027 TU imposte sui redditi art. 266 c. 2): a
    # natural person, not an entrepreneur of art. 65 c. 1 TUIR. Proposed from the data
    # (services.cooperative.withholding_proposal), confirmed by the user: null until confirmed
    withholding_eligible = models.BooleanField(null=True, blank=True)
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["number"]
        constraints = [
            models.CheckConstraint(condition=models.Q(number__gte=1), name="member_number_positive"),
            # an active member has no exit; one who left has its date
            models.CheckConstraint(
                condition=models.Q(status="active", exit_date__isnull=True)
                | (~models.Q(status="active") & models.Q(exit_date__isnull=False)),
                name="member_exit_date",
            ),
            models.CheckConstraint(
                condition=models.Q(exit_date__isnull=True) | models.Q(exit_date__gte=models.F("admission_date")),
                name="member_exit_after_admission",
            ),
        ]

    def __str__(self) -> str:
        return f"Socio n. {self.number}"

    def active_on(self, day) -> bool:
        """Whether the member was in the cooperative on ``day``: admitted, not yet out."""
        return self.admission_date <= day and (self.exit_date is None or day < self.exit_date)


class MemberShareMovement(models.Model):
    """A movement of a member's shares (quote, §2.2 point 2), never changed: voided with a reason.
    ``subscription`` (the shares subscribed, the nominal value × shares when the statute's
    ``share_nominal_value`` is set), ``payment`` (what the member paid of them), ``refund`` (paid
    back at the exit), ``ristorno_capital`` (a ristorno assigned to the capital: only the ristorno's
    approval writes it), ``revaluation`` (TU imposte sui redditi art. 264). The subscribed capital is
    subscriptions + ristorni to capital + revaluations − refunds; the paid capital the same with the
    payments. Outside the statute's ``share_value_min``/``share_value_max`` it asks a confirmation
    (``share_value_out_of_statute``: no legal value is seeded, art. 2525 c.c. not read)."""

    KIND_SUBSCRIPTION = "subscription"
    KIND_PAYMENT = "payment"
    KIND_REFUND = "refund"
    KIND_RISTORNO_CAPITAL = "ristorno_capital"
    KIND_REVALUATION = "revaluation"
    KIND_CHOICES = [
        (KIND_SUBSCRIPTION, "Subscription"), (KIND_PAYMENT, "Payment"), (KIND_REFUND, "Refund"),
        (KIND_RISTORNO_CAPITAL, "Ristorno to capital"), (KIND_REVALUATION, "Revaluation (art. 264)"),
    ]

    member = models.ForeignKey(Member, on_delete=models.PROTECT, related_name="share_movements")
    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    occurred_on = models.DateField()
    shares = models.PositiveIntegerField(null=True, blank=True)  # the number of shares, when counted
    amount = models.DecimalField(**MONEY)
    reference = models.CharField(max_length=64, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    warnings = models.JSONField(default=list, db_default=[], blank=True)
    acknowledged = models.JSONField(default=list, db_default=[], blank=True)
    confirmation_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["occurred_on", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="member_share_movement_amount_positive"),
            models.CheckConstraint(condition=models.Q(shares__isnull=True) | models.Q(shares__gte=1),
                                   name="member_share_movement_shares_positive"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="member_share_movement_void_reason"),
        ]

    def __str__(self) -> str:
        return f"Movimento quote {self.id} ({self.kind} {self.amount})"


class MemberCommitment(models.Model):
    """A member's commitment for a campaign (§2.2 point 3): the hectares, the kg expected and the
    statute's obligation (``all_production`` or a ``quota``), the way its deliveries go when the
    weighing does not say (``delivery_mode``: "" the policy's ``member_delivery_default``). Delivering
    less than expected warns ``commitment_shortfall`` at the end of the campaign."""

    OBLIGATION_ALL = "all_production"
    OBLIGATION_QUOTA = "quota"
    OBLIGATION_CHOICES = [(OBLIGATION_ALL, "All the production"), (OBLIGATION_QUOTA, "A quota")]
    DELIVERY_CHOICES = [("", "The policy's default"), ("contribution", "Contribution"), ("service", "Service")]

    member = models.ForeignKey(Member, on_delete=models.PROTECT, related_name="commitments")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="member_commitments")
    hectares = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    expected_kg = models.DecimalField(max_digits=10, decimal_places=3, null=True, blank=True)
    obligation = models.CharField(max_length=16, choices=OBLIGATION_CHOICES, default=OBLIGATION_ALL, db_default=OBLIGATION_ALL)
    delivery_mode = models.CharField(max_length=12, choices=DELIVERY_CHOICES, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["campaign", "member"]
        constraints = [
            models.UniqueConstraint(fields=["member", "campaign"], name="uq_member_commitment_campaign"),
            models.CheckConstraint(condition=models.Q(hectares__isnull=True) | models.Q(hectares__gt=0),
                                   name="member_commitment_hectares_positive"),
            models.CheckConstraint(condition=models.Q(expected_kg__isnull=True) | models.Q(expected_kg__gt=0),
                                   name="member_commitment_expected_kg_positive"),
        ]


class SettlementPlan(models.Model):
    """The settlement (liquidazione) of a campaign's contributions (§2.2 point 4): its pools with their
    prices (deliberated by the cooperative's board and entered: never computed as an accounting fact),
    the lines per contribution, then the approval (ADMINS), after which it is immutable
    (``settlement_approved_immutable``): a correction is an ``adjustment`` plan of the approved one,
    whose lines are only the differences. One regular plan per campaign; the approval writes each
    member's balance (``MemberSettlement`` ``balance``: value − advances)."""

    KIND_REGULAR = "regular"
    KIND_ADJUSTMENT = "adjustment"
    KIND_CHOICES = [(KIND_REGULAR, "Regular"), (KIND_ADJUSTMENT, "Adjustment")]
    STATUS_DRAFT = "draft"
    STATUS_APPROVED = "approved"
    STATUS_CHOICES = [(STATUS_DRAFT, "Draft"), (STATUS_APPROVED, "Approved")]

    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="settlement_plans")
    kind = models.CharField(max_length=12, choices=KIND_CHOICES, default=KIND_REGULAR, db_default=KIND_REGULAR)
    adjusts = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True, related_name="adjustments")
    name = models.CharField(max_length=120, blank=True, default="", db_default="")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_DRAFT, db_default=STATUS_DRAFT)
    computed_at = models.DateTimeField(null=True, blank=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    warnings = models.JSONField(default=list, db_default=[], blank=True)
    acknowledged = models.JSONField(default=list, db_default=[], blank=True)
    confirmation_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["campaign"], condition=models.Q(kind="regular"),
                                    name="uq_settlement_plan_regular_campaign"),
            models.CheckConstraint(
                condition=models.Q(kind="regular", adjusts__isnull=True) | models.Q(kind="adjustment", adjusts__isnull=False),
                name="settlement_plan_adjusts",
            ),
            models.CheckConstraint(condition=~models.Q(status="approved") | models.Q(approved_at__isnull=False),
                                   name="settlement_plan_approved_at"),
        ]

    def __str__(self) -> str:
        return f"Piano di liquidazione {self.id} ({self.kind})"


class SettlementPool(models.Model):
    """A pool (comparto) of a settlement plan: category × organic × certification (a category "" takes
    any), with its method and price: ``per_kg_olives`` (€/kg of olives), ``per_yield`` (€/kg of the
    oil the member's own partita yielded: ``yield_not_individual`` for a pooled partita),
    ``per_quality`` (€/kg of oil × the coefficient of ``quality_grid`` for the analysis' free
    acidity), ``points`` (kg × coefficient × € per point). ``quality_grid``: ``[{"acidity_max":
    "0.50", "coefficient": "1.0000"}, ...]``, no legal value."""

    METHOD_PER_KG_OLIVES = "per_kg_olives"
    METHOD_PER_YIELD = "per_yield"
    METHOD_PER_QUALITY = "per_quality"
    METHOD_POINTS = "points"
    METHOD_CHOICES = [
        (METHOD_PER_KG_OLIVES, "Per kg of olives"), (METHOD_PER_YIELD, "Per kg of oil (the member's yield)"),
        (METHOD_PER_QUALITY, "Per kg of oil × quality coefficient"), (METHOD_POINTS, "Points (kg × coefficient)"),
    ]

    plan = models.ForeignKey(SettlementPlan, on_delete=models.CASCADE, related_name="pools")
    name = models.CharField(max_length=80, blank=True, default="", db_default="")
    category = models.CharField(max_length=16, blank=True, default="", db_default="")  # oil_categories; "" any
    is_organic = models.BooleanField(default=False, db_default=False)
    certification = models.CharField(max_length=3, blank=True, default="", db_default="")
    method = models.CharField(max_length=16, choices=METHOD_CHOICES)
    unit_price = models.DecimalField(max_digits=10, decimal_places=4)
    quality_grid = models.JSONField(default=list, db_default=[], blank=True)

    class Meta:
        ordering = ["plan", "id"]
        constraints = [
            models.UniqueConstraint(fields=["plan", "category", "is_organic", "certification"],
                                    name="uq_settlement_pool_key"),
            models.CheckConstraint(condition=models.Q(unit_price__gt=0), name="settlement_pool_price_positive"),
        ]


class SettlementLine(models.Model):
    """A contribution in a settlement plan: its pool, kg, the oil and yield of its partita (for the
    methods on the oil), the category and analysis, the coefficient, the price and the value. In an
    adjustment plan ``value`` is the difference against the plans it corrects (``base_value``)."""

    plan = models.ForeignKey(SettlementPlan, on_delete=models.CASCADE, related_name="lines")
    pool = models.ForeignKey(SettlementPool, on_delete=models.PROTECT, related_name="lines")
    member = models.ForeignKey(Member, on_delete=models.PROTECT, related_name="settlement_lines")
    intake = models.ForeignKey(OliveIntake, on_delete=models.PROTECT, related_name="settlement_lines")
    kg = models.DecimalField(max_digits=10, decimal_places=3)
    oil_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    yield_percent = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    category = models.CharField(max_length=16, blank=True, default="", db_default="")
    analysis = models.ForeignKey("OilAnalysis", on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    coefficient = models.DecimalField(max_digits=6, decimal_places=4, null=True, blank=True)
    unit_price = models.DecimalField(max_digits=10, decimal_places=4)
    gross_value = models.DecimalField(**MONEY)  # the value at this plan's prices
    base_value = models.DecimalField(**MONEY, null=True, blank=True)  # adjustment: what the earlier plans gave
    value = models.DecimalField(**MONEY)  # regular: gross_value; adjustment: gross_value − base_value
    warnings = models.JSONField(default=list, db_default=[], blank=True)

    class Meta:
        ordering = ["plan", "member", "intake"]
        constraints = [models.UniqueConstraint(fields=["plan", "intake"], name="uq_settlement_line_intake")]


class MemberSettlement(models.Model):
    """What the cooperative owes a member and pays with ``SupplierPayment`` (§2.2 points 4-6): an
    ``advance`` (acconto: flat, or per kg contributed, at a date; above ``advance_max_ratio`` of the
    estimated value it asks a confirmation, ``advance_exceeds_estimate``), the ``balance`` (saldo: the
    approved plan's value − the advances; negative it is the member's debt, ``negative_balance``, never
    paid nor invoiced automatically) or the cash part of a ``ristorno``. Every payment of it is an
    operation effected (DPR 633/72 art. 34 c. 7): with ``member_invoice_mode=cooperative_issues`` a
    draft e-invoice on the member's behalf; with ``member_issues`` the member's own invoice
    (``member_document``, else ``MEMBER_INVOICE_MISSING`` after 12 days). Voided with a reason while
    unpaid."""

    KIND_ADVANCE = "advance"
    KIND_BALANCE = "balance"
    KIND_RISTORNO = "ristorno"
    KIND_CHOICES = [(KIND_ADVANCE, "Advance"), (KIND_BALANCE, "Balance"), (KIND_RISTORNO, "Ristorno (cash)")]
    BASIS_FLAT = "flat"
    BASIS_PER_KG = "per_kg"
    BASIS_CHOICES = [("", "Not an advance"), (BASIS_FLAT, "Flat"), (BASIS_PER_KG, "Per kg contributed")]

    member = models.ForeignKey(Member, on_delete=models.PROTECT, related_name="settlements")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="member_settlements")
    kind = models.CharField(max_length=10, choices=KIND_CHOICES)
    plan = models.ForeignKey(SettlementPlan, on_delete=models.PROTECT, null=True, blank=True, related_name="settlements")
    ristorno_allocation = models.OneToOneField(
        "RistornoAllocation", on_delete=models.PROTECT, null=True, blank=True, related_name="settlement"
    )
    basis = models.CharField(max_length=8, choices=BASIS_CHOICES, blank=True, default="", db_default="")
    rate_per_kg = models.DecimalField(max_digits=10, decimal_places=4, null=True, blank=True)
    kg = models.DecimalField(max_digits=10, decimal_places=3, null=True, blank=True)
    amount = models.DecimalField(**MONEY)
    estimate_value = models.DecimalField(**MONEY, null=True, blank=True)  # the member's estimate at the advance
    # WH-C fix round (migration 0123; domain review B-1, to be verified with the commercialista): ``amount`` is
    # the value as deliberated, a taxable (``net``) or VAT included (``gross``), the policy
    # ``member_price_vat_mode`` at the creation. The rate of the operation on the member's behalf is frozen
    # at the first payment that resolves it (``vat_rate``, 0 for a private person), with the taxable and
    # what the cooperative owes (``payable_amount``: net, amount × (1 + rate); gross, amount); null until
    # then (services.cooperative_settlement.vat_terms previews them)
    vat_mode = models.CharField(max_length=5, choices=[("net", "Taxable"), ("gross", "VAT included")], default="net",
                                db_default="net")
    vat_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    taxable_amount = models.DecimalField(**MONEY, null=True, blank=True)
    payable_amount = models.DecimalField(**MONEY, null=True, blank=True)
    due_on = models.DateField()
    warnings = models.JSONField(default=list, db_default=[], blank=True)
    acknowledged = models.JSONField(default=list, db_default=[], blank=True)
    confirmation_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    member_document = models.ForeignKey(
        PurchaseDocument, on_delete=models.PROTECT, null=True, blank=True, related_name="member_settlements"
    )
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["due_on", "id"]
        constraints = [
            # a balance may be the member's debt (negative), never zero; the others are owed (positive)
            models.CheckConstraint(
                condition=(models.Q(kind="balance") & ~models.Q(amount=0)) | (~models.Q(kind="balance") & models.Q(amount__gt=0)),
                name="member_settlement_amount",
            ),
            models.CheckConstraint(
                condition=(models.Q(kind="advance") & ~models.Q(basis="")) | (~models.Q(kind="advance") & models.Q(basis="")),
                name="member_settlement_advance_basis",
            ),
            models.CheckConstraint(
                condition=~models.Q(basis="per_kg") | models.Q(rate_per_kg__gt=0, kg__gt=0),
                name="member_settlement_per_kg",
            ),
            models.CheckConstraint(
                condition=models.Q(kind="ristorno", ristorno_allocation__isnull=False)
                | (~models.Q(kind="ristorno") & models.Q(ristorno_allocation__isnull=True)),
                name="member_settlement_ristorno",
            ),
            models.CheckConstraint(condition=~models.Q(kind="balance") | models.Q(plan__isnull=False),
                                   name="member_settlement_balance_plan"),
            # the VAT of the operation is frozen at once: the rate with the taxable and the amount owed
            models.CheckConstraint(
                condition=models.Q(vat_rate__isnull=True, taxable_amount__isnull=True, payable_amount__isnull=True)
                | models.Q(vat_rate__gte=0, taxable_amount__isnull=False, payable_amount__isnull=False),
                name="member_settlement_vat_frozen",
            ),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="member_settlement_void_reason"),
        ]
        indexes = [models.Index(fields=["member", "campaign"], name="member_settlement_member_camp")]

    def __str__(self) -> str:
        return f"Liquidazione al socio {self.id} ({self.kind} {self.amount})"


class Ristorno(models.Model):
    """A ristorno deliberated by the members' meeting (§2.2 point 6): its date and reference, the total,
    the basis of the allocation (``value`` or ``kg`` of the contributions of the campaign, ``services``
    the value of the services the members bought; the statute's criteria, art. 2545-sexies c.c., are
    not read: the choice is the user's), the part to capital (``capital_percent``) and to cash. The
    allocation never exceeds the resolution (``ristorno_exceeds_resolution``); the approval writes the
    ristorni to capital (``MemberShareMovement``) and the cash to pay (``MemberSettlement``); with the
    policy ``ristorno_withholding`` the optional 12.50 % withholding on the capital part of the members
    who are private persons (TU imposte sui redditi art. 266 c. 2). Deduction: art. 12 DPR 601/1973,
    from 1/1/2027 art. 266 D.Lgs. 117/2026 (``coop_ristorni_deduction``)."""

    BASIS_VALUE = "value"
    BASIS_KG = "kg"
    BASIS_SERVICES = "services"
    BASIS_CHOICES = [(BASIS_VALUE, "Value of the contributions"), (BASIS_KG, "Kg contributed"),
                     (BASIS_SERVICES, "Value of the services bought")]
    STATUS_DRAFT = "draft"
    STATUS_APPROVED = "approved"
    STATUS_CHOICES = [(STATUS_DRAFT, "Draft"), (STATUS_APPROVED, "Approved")]

    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="ristorni")
    resolution_date = models.DateField()
    resolution_ref = models.CharField(max_length=120)
    total_amount = models.DecimalField(**MONEY)
    basis = models.CharField(max_length=10, choices=BASIS_CHOICES, default=BASIS_VALUE, db_default=BASIS_VALUE)
    capital_percent = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("0"), db_default=Decimal("0"))
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_DRAFT, db_default=STATUS_DRAFT)
    withholding = models.BooleanField(default=False, db_default=False)  # the policy at the approval
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["-resolution_date", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(total_amount__gt=0), name="ristorno_total_positive"),
            models.CheckConstraint(condition=models.Q(capital_percent__gte=0, capital_percent__lte=100),
                                   name="ristorno_capital_percent_range"),
            models.CheckConstraint(condition=~models.Q(status="approved") | models.Q(approved_at__isnull=False),
                                   name="ristorno_approved_at"),
        ]

    def __str__(self) -> str:
        return f"Ristorno {self.id} ({self.total_amount})"


class RistornoAllocation(models.Model):
    """A member's part of a ristorno: its basis (value or kg), the amount and its split to capital and
    cash, the withholding on the capital part (when it applies) and, once approved, the movement of
    the shares (``ristorno_capital``) and the cash to pay (``MemberSettlement`` ``ristorno``)."""

    ristorno = models.ForeignKey(Ristorno, on_delete=models.CASCADE, related_name="allocations")
    member = models.ForeignKey(Member, on_delete=models.PROTECT, related_name="ristorno_allocations")
    basis_amount = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal("0"), db_default=Decimal("0"))
    amount = models.DecimalField(**MONEY)
    capital_amount = models.DecimalField(**MONEY)
    cash_amount = models.DecimalField(**MONEY)
    withholding_amount = models.DecimalField(**MONEY, null=True, blank=True)
    share_movement = models.OneToOneField(
        MemberShareMovement, on_delete=models.PROTECT, null=True, blank=True, related_name="ristorno_allocation"
    )

    class Meta:
        ordering = ["ristorno", "member"]
        constraints = [
            models.UniqueConstraint(fields=["ristorno", "member"], name="uq_ristorno_allocation_member"),
            models.CheckConstraint(condition=models.Q(amount__gt=0, capital_amount__gte=0, cash_amount__gte=0),
                                   name="ristorno_allocation_amounts"),
            models.CheckConstraint(condition=models.Q(amount=models.F("capital_amount") + models.F("cash_amount")),
                                   name="ristorno_allocation_split"),
        ]


class FiscalDocumentCredit(models.Model):
    """How much of a fiscal document certifies a partita (ADM-5: invoice → partita). Review C1:
    the link names the partita (``ticket``, always set) and its credit when it has one; a
    partita paid only with the molenda has no credit, and its document links to it alone. The
    amount to certify is the delivery's total (cash plus the molenda's value)."""

    document = models.ForeignKey(FiscalDocument, on_delete=models.PROTECT, related_name="credit_links")
    credit = models.ForeignKey(
        PartitaCredit, on_delete=models.PROTECT, null=True, blank=True, related_name="document_links"
    )
    ticket = models.ForeignKey(
        QueueTicket, on_delete=models.PROTECT, null=True, blank=True, related_name="fiscal_document_links"
    )
    amount = models.DecimalField(**MONEY)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["document", "credit"], name="uq_fiscal_document_credit"),
            models.UniqueConstraint(
                fields=["document", "ticket"], condition=models.Q(ticket__isnull=False), name="uq_fiscal_document_ticket"
            ),
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="fiscal_document_credit_amount_positive"),
            models.CheckConstraint(
                condition=models.Q(credit__isnull=False) | models.Q(ticket__isnull=False),
                name="fiscal_document_link_has_partita",
            ),
        ]

    def save(self, *args, **kwargs):
        if self.ticket_id is None and self.credit_id is not None:
            self.ticket_id = PartitaCredit.objects.filter(pk=self.credit_id).values_list("ticket_id", flat=True).first()
        super().save(*args, **kwargs)


class ReconciliationItem(models.Model):
    """An open point of the reconciliation (ADM-5, §5.3), recomputed by
    services.reconciliation: it resolves itself when its cause disappears, or is closed by hand
    with a reason. At most one ``open`` item per (``code``, ``subject_key``, e.g. ``payment:12``).
    ``details`` holds ids, amounts and kg only. Wave F adds ``sian_operation`` and ``sale``."""

    STATUS_OPEN = "open"
    STATUS_RESOLVED = "resolved"
    STATUS_CLOSED = "closed"
    STATUS_CHOICES = [(STATUS_OPEN, "Open"), (STATUS_RESOLVED, "Resolved"), (STATUS_CLOSED, "Closed")]
    SEVERITY_WARNING = "warning"
    SEVERITY_HIGH = "high"  # review C6: a POS payment without a document (the RT sees the POS)
    SEVERITY_BLOCK = "block"
    SEVERITY_CHOICES = [(SEVERITY_WARNING, "Warning"), (SEVERITY_HIGH, "High"), (SEVERITY_BLOCK, "Blocks the delivery")]

    code = models.CharField(max_length=40)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_OPEN, db_default=STATUS_OPEN)
    severity = models.CharField(max_length=8, choices=SEVERITY_CHOICES, default=SEVERITY_WARNING, db_default=SEVERITY_WARNING)
    subject_key = models.CharField(max_length=64)
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="reconciliation_items")
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="reconciliation_items")
    ticket = models.ForeignKey(QueueTicket, on_delete=models.PROTECT, null=True, blank=True, related_name="reconciliation_items")
    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, null=True, blank=True, related_name="reconciliation_items")
    document = models.ForeignKey(
        FiscalDocument, on_delete=models.PROTECT, null=True, blank=True, related_name="reconciliation_items"
    )
    # wave F: the SIAN line of a SIAN item (ADM-4) and the by-product sale of a sale item (ADM-6)
    sian_operation = models.ForeignKey(
        "SianOperation", on_delete=models.PROTECT, null=True, blank=True, related_name="reconciliation_items"
    )
    sale = models.ForeignKey(
        "ByProductSale", on_delete=models.PROTECT, null=True, blank=True, related_name="reconciliation_items"
    )
    # wave G (WG-S, §2.3): the vegetation water container of ``AV_STORAGE_OVER_30_DAYS`` (L. 574/1996 art. 6)
    vegetation_water_container = models.ForeignKey(
        "VegetationWaterContainer", on_delete=models.PROTECT, null=True, blank=True, related_name="reconciliation_items"
    )
    # wave H (WH-R, §5.2 points 4 and 8): the counter sale of RETAIL_WITHOUT_RT_DOCUMENT, the daily close
    # of RT_DAILY_TOTAL_MISMATCH
    retail_sale = models.ForeignKey(
        "RetailSale", on_delete=models.PROTECT, null=True, blank=True, related_name="reconciliation_items"
    )
    rt_daily_close = models.ForeignKey(
        "RtDailyClose", on_delete=models.PROTECT, null=True, blank=True, related_name="reconciliation_items"
    )
    details = models.JSONField(default=dict, db_default={}, blank=True)
    detected_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    closed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    close_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    last_reminded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-detected_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["code", "subject_key"], condition=models.Q(status="open"), name="uq_reconciliation_item_open"
            ),
        ]
        indexes = [
            models.Index(fields=["status", "code"], name="recon_item_status_code"),
            models.Index(fields=["customer", "status"], name="recon_item_customer_status"),
        ]

    def __str__(self) -> str:
        return f"{self.code} {self.subject_key} ({self.status})"


# --- wave F, ADM-3: bottling on request, lots and delivery notes (§8.2, migration 0079) ---------


class PackagingFormat(models.Model):
    """A packaging format of the catalogue (ADM-3): a can, a bottle... of ``capacity_liters``.
    It is "packaged" (guida v6 §7.5) up to ``AdminPolicy.packaged_max_liters``, or up to
    ``packaged_max_liters_catering`` with ``for_catering`` (services.bottling). A format in use is
    deactivated, never deleted (PROTECT from the lines). ``price_list_item_code`` only suggests
    the F3 item of a manual charge. Seeded by migration 0080."""

    KIND_CAN = "can"
    KIND_BOTTLE = "bottle"
    KIND_BAG_IN_BOX = "bag_in_box"
    KIND_OTHER = "other"
    KIND_CHOICES = [(KIND_CAN, "Can"), (KIND_BOTTLE, "Bottle"), (KIND_BAG_IN_BOX, "Bag in box"), (KIND_OTHER, "Other")]

    code = models.CharField(max_length=16, unique=True)
    name = models.CharField(max_length=80)
    kind = models.CharField(max_length=12, choices=KIND_CHOICES)
    capacity_liters = models.DecimalField(max_digits=6, decimal_places=3)
    for_catering = models.BooleanField(default=False, db_default=False)
    is_active = models.BooleanField(default=True, db_default=True)
    price_list_item_code = models.CharField(max_length=32, blank=True, default="", db_default="")
    position = models.PositiveSmallIntegerField(default=0, db_default=0)
    # wave H (WH-E, docs/specs/parere-ondata-h.md §4.2 point 9): a catering format at the table needs a
    # closure that shows its opening and prevents the refill (L. 9/2013 art. 7 c. 2): without it the
    # labels warn ``catering_closure_missing``
    anti_refill_closure = models.BooleanField(default=False, db_default=False)
    # the environmental label of the package per component (D.Lgs. 152/2006 art. 219 c. 5), entered by
    # the user: ``[{"component": "bottle", "material_code": "GL 70", "disposal": "Raccolta vetro"}]``
    # (the codes of decision 97/129/CE, never seeded); empty: the warning ``environmental_label_missing``
    environmental_label = models.JSONField(default=list, db_default=[], blank=True)

    class Meta:
        ordering = ["position", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(capacity_liters__gt=0), name="packaging_format_capacity_positive"),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class ProductArticle(models.Model):
    """A finished product of the mill (wave H, H0-10; docs/specs/parere-ondata-h.md §4.2 point 1): a
    sales name in a packaging format, of one category. The base schema only: WH-E adds the fields of
    the label (sales denomination, brand, EAN, texts, the food business operator, the nutrition
    declaration, the environmental label), WH-R and WH-E sell it (``PriceListItem.product_article``).
    ``category`` is a packageable code of ``oilmill.oil_categories`` (``evo`` or ``virgin``: never
    the lampante, ``category_not_packageable``). Deactivated, never deleted once used (PROTECT)."""

    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=120)
    CATEGORY_CHOICES = [("evo", "Olio extra vergine di oliva"), ("virgin", "Olio di oliva vergine")]
    category = models.CharField(max_length=16, choices=CATEGORY_CHOICES)
    format = models.ForeignKey(PackagingFormat, on_delete=models.PROTECT, related_name="articles")
    is_active = models.BooleanField(default=True, db_default=True)
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    # --- wave H, WH-E (§4.2 point 1): the label of the article (services.labels) ---
    # who answers for the food (Reg. UE 1169/2011 art. 8, not reread): the mill, the customer whose
    # lot it is, or "Confezionato da <mill> per <customer>" (to be verified)
    FBO_MILL = "mill"
    FBO_CUSTOMER = "customer"
    FBO_PACKED_FOR = "packed_for"
    FBO_CHOICES = [(FBO_MILL, "The mill"), (FBO_CUSTOMER, "The customer"), (FBO_PACKED_FOR, "Packed by the mill for the customer")]
    # the basis of the nutrition declaration per 100 ml, or an exemption declared with its reason
    # (Reg. UE 1169/2011 annex V point 19, to be verified): never a default
    NUTRITION_ANALYSIS = "analysis"
    NUTRITION_CALCULATION = "calculation"
    NUTRITION_GENERALLY_ACCEPTED = "generally_accepted"
    NUTRITION_EXEMPT = "exempt"
    NUTRITION_CHOICES = [("", "Not declared"), (NUTRITION_ANALYSIS, "Analysis"), (NUTRITION_CALCULATION, "Calculation"),
                         (NUTRITION_GENERALLY_ACCEPTED, "Generally accepted data"), (NUTRITION_EXEMPT, "Exempt")]
    brand = models.CharField(max_length=120, blank=True, default="", db_default="")
    ean = models.CharField(max_length=14, blank=True, default="", db_default="")  # GTIN-8/12/13/14, optional
    storage_text = models.CharField(max_length=300, blank=True, default="", db_default="")  # conditions of storage
    fbo_mode = models.CharField(max_length=12, choices=FBO_CHOICES, default=FBO_MILL, db_default=FBO_MILL)
    # the optional statements: each one blocks a print whose lot does not support it (§4.2 point 4)
    claim_cold = models.BooleanField(default=False, db_default=False)  # "estratto"/"prima spremitura a freddo"
    claim_vintage = models.BooleanField(default=False, db_default=False)  # the harvest campaign as a claim
    claim_acidity = models.BooleanField(default=False, db_default=False)  # acidity with peroxides, waxes, UV
    organoleptic_terms = models.CharField(max_length=300, blank=True, default="", db_default="")
    claim_organic = models.BooleanField(default=False, db_default=False)  # the EU organic logo
    organic_control_code = models.CharField(max_length=40, blank=True, default="", db_default="")  # e.g. IT-BIO-009
    # domain fix of wave H (A-4): the file of the EU organic logo the label prints (Reg. UE 2018/848 art. 32
    # par. 1 lett. b, art. 33), in the protected archive (``label_asset``): required with ``claim_organic``
    organic_logo = models.ForeignKey("ProtectedFile", on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    claim_dop = models.BooleanField(default=False, db_default=False)  # the DOP/IGP denomination of a certified lot
    nutrition_basis = models.CharField(max_length=20, choices=NUTRITION_CHOICES, blank=True, default="", db_default="")
    # per 100 ml, decimals as text: energy_kj, energy_kcal, fat, saturates, carbohydrate, sugars, protein, salt
    nutrition = models.JSONField(default=dict, db_default={}, blank=True)
    nutrition_exempt_reason = models.CharField(max_length=300, blank=True, default="", db_default="")
    # the template a print of this article starts from (a print names its own)
    template = models.ForeignKey("LabelTemplate", on_delete=models.SET_NULL, null=True, blank=True, related_name="articles")
    updated_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["code"]
        constraints = [
            models.CheckConstraint(condition=models.Q(category__in=["evo", "virgin"]), name="product_article_category"),
            models.CheckConstraint(condition=~models.Q(code=""), name="product_article_code"),
            models.CheckConstraint(condition=models.Q(fbo_mode__in=["mill", "customer", "packed_for"]),
                                   name="product_article_fbo_mode"),
            # an exemption names its reason
            models.CheckConstraint(condition=~models.Q(nutrition_basis="exempt") | ~models.Q(nutrition_exempt_reason=""),
                                   name="product_article_nutrition_exempt_reason"),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class BottlingOrder(models.Model):
    """A customer's request to bottle oil of their stock (ADM-3, §8.3): formats × quantities. It
    closes when every lot not reversed has a zero balance (services.bottling); ``campaign`` is the
    campaign of the request's local date."""

    STATUS_OPEN = "open"
    STATUS_CLOSED = "closed"
    STATUS_CANCELLED = "cancelled"
    STATUS_CHOICES = [(STATUS_OPEN, "Open"), (STATUS_CLOSED, "Closed"), (STATUS_CANCELLED, "Cancelled")]

    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="bottling_orders")
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="bottling_orders")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_OPEN, db_default=STATUS_OPEN)
    preferred_tank = models.ForeignKey(
        StorageTank, on_delete=models.PROTECT, null=True, blank=True, related_name="bottling_orders"
    )
    requested_at = models.DateTimeField(auto_now_add=True)
    requested_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    closed_at = models.DateTimeField(null=True, blank=True)
    closed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    cancel_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")

    class Meta:
        ordering = ["-requested_at", "-id"]

    def __str__(self) -> str:
        return f"Richiesta di confezionamento {self.id} ({self.status})"


class BottlingOrderLine(models.Model):
    """A format and how many units of it the customer asked for."""

    order = models.ForeignKey(BottlingOrder, on_delete=models.CASCADE, related_name="lines")
    format = models.ForeignKey(PackagingFormat, on_delete=models.PROTECT, related_name="order_lines")
    quantity = models.PositiveIntegerField()

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(quantity__gt=0), name="bottling_order_line_quantity_positive"),
            models.UniqueConstraint(fields=["order", "format"], name="uq_bottling_order_line_format"),
        ]


class BottlingRun(models.Model):
    """A bottling run (ADM-3, §8.3): one lot, one TL at the SIAN. One owner, one tank, one day:
    a lot is never shared (D.Lgs. 231/2017 art. 17). ``bulk_kg`` is the bulk oil measured out of
    the tank (its ``bottling_unload`` movement, ``tank_movement``); ``liters_obtained`` is Σ units ×
    capacity of the lines, never kg / density; ``density_implied`` = bulk_kg / liters_obtained.
    The lot number comes from ``numbering.allocate("lot:<yy>")`` and is never reused, also after
    a reversal. Provenance (``is_organic``, ``certification``, ``certification_name``) from the
    tank; ``category`` is a code of ``oilmill.oil_categories`` (``evo`` or ``virgin``, ``pending``
    with a confirmation). A TL1 lot (``labelled`` False) is labelled later (``labelled_at``: the
    TL2); a DOP/IGP lot is never a TL1 (guida v6 p. 105)."""

    # wave H (H0-11): a lot of the mill (its own oil, conto proprio) has no owner and no request
    # (``bottling_run_owner_order``): its SIAN line is L or L1 under the same key ``run:<id>``, and L2
    # for ``run:<id>:TL2`` (guida v6 §8.11.6); a customer's lot has both, as before
    order = models.ForeignKey(BottlingOrder, on_delete=models.PROTECT, null=True, blank=True, related_name="runs")
    owner = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="bottling_runs")
    tank = models.ForeignKey(StorageTank, on_delete=models.PROTECT, related_name="bottling_runs")
    lot_year = models.PositiveSmallIntegerField()
    lot_number = models.PositiveIntegerField()
    lot_code = models.CharField(max_length=24, unique=True)
    performed_on = models.DateField()
    performed_at = models.DateTimeField()
    bulk_kg = models.DecimalField(max_digits=10, decimal_places=2)
    liters_obtained = models.DecimalField(max_digits=10, decimal_places=2)
    density_implied = models.DecimalField(max_digits=5, decimal_places=4)
    category = models.CharField(max_length=16, blank=True, default="", db_default="")
    # the classification of the tank's oil that took the lot out of "in attesa": its reversal puts it back
    reclassified_by = models.ForeignKey("OilClassification", on_delete=models.SET_NULL, null=True, blank=True,
                                        related_name="reclassified_lots")
    is_organic = models.BooleanField(default=False, db_default=False)
    certification = models.CharField(
        max_length=3, choices=Weighing.CERTIFICATION_CHOICES, blank=True, default="", db_default=""
    )
    # the DOP/IGP denomination of a certified lot, from the tank's provenance: the "origine
    # specifica" of the origin 13 "atto a divenire DOP/IGP" (guida v6 §7.6 p. 55, §11.2 p. 104)
    certification_name = models.CharField(max_length=120, blank=True, default="", db_default="")
    # packaged and labelled (TL), or packaged only (TL1, labelled later: TL2), guida v6 §8.13.9
    labelled = models.BooleanField(default=True, db_default=True)
    # the TL2 of a TL1 lot: when its packages were labelled and by whom (null: not yet, or a TL)
    labelled_at = models.DateTimeField(null=True, blank=True)
    labelled_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    best_before = models.DateField(null=True, blank=True)  # the minimum durability date (TMC)
    harvest_campaign = models.CharField(max_length=9, blank=True, default="", db_default="")  # e.g. "2026/2027"
    origin_code = models.CharField(max_length=2, blank=True, default="", db_default="")  # SIAN origin macro-area
    # wave H (WH-E, §4.2 point 2): the "a freddo" of the oil bottled, the tank's before the unload
    # (services.quality_cold.run_cold), frozen with the lot: the only ground of the label's statements
    # "estratto a freddo" and "prima spremitura a freddo" (Reg. UE 2022/2104 art. 10 lett. a, b)
    cold_extraction = models.BooleanField(default=False, db_default=False)
    first_cold_pressing = models.BooleanField(default=False, db_default=False)
    # domain fix of wave H (A-5): the maximum values foreseen at the TMC that a label declaring the acidity
    # prints, entered by the user (Reg. UE 2022/2104 art. 10 lett. d): never below the analysis of the lot
    tmc_max_acidity = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)  # % oleic acid
    tmc_max_peroxides = models.DecimalField(max_digits=5, decimal_places=1, null=True, blank=True)  # meq O2/kg
    tmc_max_waxes = models.DecimalField(max_digits=6, decimal_places=0, null=True, blank=True)  # mg/kg
    tmc_max_k232 = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    tmc_max_k270 = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)  # K268 or K270
    tank_movement = models.OneToOneField(TankMovement, on_delete=models.PROTECT, related_name="bottling_run")
    performed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    reversed_at = models.DateTimeField(null=True, blank=True)
    reversed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    reverse_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")

    class Meta:
        ordering = ["-performed_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["lot_year", "lot_number"], name="uq_bottling_run_lot_number"),
            models.CheckConstraint(condition=models.Q(bulk_kg__gt=0), name="bottling_run_bulk_kg_positive"),
            models.CheckConstraint(condition=models.Q(liters_obtained__gt=0), name="bottling_run_liters_positive"),
            # the TL2 labels a TL1 lot only
            models.CheckConstraint(condition=models.Q(labelled_at__isnull=True) | models.Q(labelled=False),
                                   name="bottling_run_tl2_of_tl1"),
            # wave H (H0-11): owner null ⇔ a lot of the mill, which comes from no customer's request
            models.CheckConstraint(
                condition=models.Q(owner__isnull=True, order__isnull=True) | models.Q(owner__isnull=False, order__isnull=False),
                name="bottling_run_owner_order",
            ),
        ]

    def __str__(self) -> str:
        return f"Lotto {self.lot_code}"

    @property
    def is_mill_lot(self) -> bool:
        """A lot of the mill's own oil (H0-11): no owner."""
        return self.owner_id is None


class BottlingRunLine(models.Model):
    """The units of a format a run produced; ``liters`` = units × capacity (2 decimals)."""

    run = models.ForeignKey(BottlingRun, on_delete=models.CASCADE, related_name="lines")
    format = models.ForeignKey(PackagingFormat, on_delete=models.PROTECT, related_name="run_lines")
    units = models.PositiveIntegerField()
    liters = models.DecimalField(max_digits=10, decimal_places=2)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(units__gt=0), name="bottling_run_line_units_positive"),
            models.UniqueConstraint(fields=["run", "format"], name="uq_bottling_run_line_format"),
        ]


class FinishedGoodsMovement(models.Model):
    """A movement of the finished product of a lot, per format and in units (wave H, H0-11;
    docs/specs/parere-ondata-h.md §4.2 point 8): the stock of the packaged oil of the mill, read and
    written by ``services.finished_goods`` (WH-E; WH-R sells from it). The schema only. Immutable:
    a mistake is reversed (``reversal`` with ``reverses``), never edited or deleted.

    - ``production`` (in): the units of a lot of the mill (L or L1);
    - out: ``wholesale`` (S1/S2/S3 in litres with the lot, with a DDT ``product_sale``), ``gift``
      (S6), ``shop_transfer`` (S9), ``retail_sale`` (WH-R), ``emptying`` (X: the litres back to a tank
      as bulk), ``breakage`` (no code yet: ``needs_code``, F-ICQRF-3);
    - ``return`` (in): packaged oil given back (C8), in ``quarantine`` until restocked;
    - ``reversal``: the opposite of the movement it ``reverses``.

    ``liters`` = units × the format's capacity (2 decimals). The stock of a (lot, format) never goes
    below zero under the lot's lock (``lot_stock_negative``). WH-R adds the link to its counter sale
    (``retail_sale``, a nullable FK of migration 0129+). No personal data."""

    KIND_PRODUCTION = "production"
    KIND_WHOLESALE = "wholesale"
    KIND_GIFT = "gift"
    KIND_SHOP_TRANSFER = "shop_transfer"
    KIND_RETAIL_SALE = "retail_sale"
    KIND_RETURN = "return"
    KIND_EMPTYING = "emptying"
    KIND_BREAKAGE = "breakage"
    KIND_REVERSAL = "reversal"
    # wave H (WH-R, §5.2 point 6): a return put back on sale, as a pair of the same units out of the
    # quarantine (direction -1, ``quarantine``) and into the stock (+1): only services.retail writes it
    KIND_RESTOCK = "restock"
    KIND_CHOICES = [
        (KIND_PRODUCTION, "Production of a lot"),
        (KIND_WHOLESALE, "Wholesale"),
        (KIND_GIFT, "Gift"),
        (KIND_SHOP_TRANSFER, "Transfer to a shop of the company"),
        (KIND_RETAIL_SALE, "Counter sale"),
        (KIND_RETURN, "Return"),
        (KIND_EMPTYING, "Emptying back to bulk"),
        (KIND_BREAKAGE, "Breakage"),
        (KIND_REVERSAL, "Reversal"),
        (KIND_RESTOCK, "Return put back on sale"),
    ]
    # the direction of each kind but the reversal (the opposite of its original's) and the restock (a pair)
    DIRECTIONS = {
        KIND_PRODUCTION: 1, KIND_RETURN: 1, KIND_WHOLESALE: -1, KIND_GIFT: -1, KIND_SHOP_TRANSFER: -1,
        KIND_RETAIL_SALE: -1, KIND_EMPTYING: -1, KIND_BREAKAGE: -1,
    }
    DIRECTION_IN = 1
    DIRECTION_OUT = -1
    DIRECTION_CHOICES = [(DIRECTION_IN, "In"), (DIRECTION_OUT, "Out")]

    run = models.ForeignKey(BottlingRun, on_delete=models.PROTECT, related_name="finished_goods_movements")
    format = models.ForeignKey(PackagingFormat, on_delete=models.PROTECT, related_name="finished_goods_movements")
    units = models.PositiveIntegerField()
    liters = models.DecimalField(max_digits=10, decimal_places=2)
    kind = models.CharField(max_length=16, choices=KIND_CHOICES)
    direction = models.SmallIntegerField(choices=DIRECTION_CHOICES)
    occurred_at = models.DateTimeField()
    # a return waits in quarantine until it is put back on sale (``retail_return_restock``, WH-R):
    # not available stock
    quarantine = models.BooleanField(default=False, db_default=False)
    delivery_note = models.ForeignKey(
        "DeliveryNote", on_delete=models.PROTECT, null=True, blank=True, related_name="finished_goods_movements"
    )
    reverses = models.OneToOneField("self", on_delete=models.PROTECT, null=True, blank=True, related_name="reversed_by")
    reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())
    # wave H (WH-E): an ``emptying`` names the load of the bulk into its tank (``emptying_load``, its kg)
    # and the category of the bulk at the end (X, guida v6 §8.11.6: category at the start and at the end)
    tank_movement = models.OneToOneField(
        TankMovement, on_delete=models.PROTECT, null=True, blank=True, related_name="finished_goods_movement"
    )
    category_end = models.CharField(max_length=16, blank=True, default="", db_default="")
    # wave H (WH-R, migration 0129): the counter sale of a ``retail_sale``, of the ``return`` of one and
    # of a ``restock`` of that return (services.retail)
    retail_sale = models.ForeignKey(
        "RetailSale", on_delete=models.PROTECT, null=True, blank=True, related_name="finished_goods_movements"
    )
    # domain fix of wave H (M-2): the return of a wholesale customer names it and its transport document
    # (the C8's subject and document, guida v6 p. 68: "vedi note" only without a document)
    counterparty = models.ForeignKey(
        "Customer", on_delete=models.PROTECT, null=True, blank=True, related_name="finished_goods_returns"
    )
    document_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    document_date = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ["-occurred_at", "-id"]
        constraints = [
            # an emptying names its load, and only an emptying (or its reversal) has one
            models.CheckConstraint(condition=models.Q(tank_movement__isnull=True) | models.Q(kind__in=["emptying", "reversal"]),
                                   name="finished_goods_movement_tank_of_emptying"),
            models.CheckConstraint(condition=models.Q(units__gt=0), name="finished_goods_movement_units_positive"),
            models.CheckConstraint(condition=models.Q(liters__gt=0), name="finished_goods_movement_liters_positive"),
            models.CheckConstraint(condition=models.Q(direction__in=[1, -1]), name="finished_goods_movement_direction"),
            models.CheckConstraint(
                condition=(models.Q(kind="reversal", reverses__isnull=False) | (~models.Q(kind="reversal") & models.Q(reverses__isnull=True))),
                name="finished_goods_movement_reversal_target",
            ),
            models.CheckConstraint(
                condition=models.Q(kind__in=["reversal", "restock"])
                | models.Q(kind__in=["production", "return"], direction=1)
                | models.Q(kind__in=["wholesale", "gift", "shop_transfer", "retail_sale", "emptying", "breakage"], direction=-1),
                name="finished_goods_movement_kind_direction",
            ),
            # a return in quarantine, the reversal of one (it cancels inside the quarantine) or the side of
            # a restock that takes it out of the quarantine (wave H, WH-R)
            models.CheckConstraint(
                condition=models.Q(quarantine=False) | models.Q(kind__in=["return", "reversal"])
                | models.Q(kind="restock", direction=-1),
                name="finished_goods_movement_quarantine_return",
            ),
            # wave H (WH-R): the restock takes out of the quarantine (-1) and puts into the stock (+1)
            models.CheckConstraint(
                condition=~models.Q(kind="restock") | models.Q(direction=-1, quarantine=True) | models.Q(direction=1, quarantine=False),
                name="finished_goods_movement_restock_sides",
            ),
        ]
        indexes = [models.Index(fields=["run", "format"], name="finished_goods_run_format")]

    def __str__(self) -> str:
        return f"Prodotto finito {self.kind} {self.units} ({self.run_id})"


class LabelText(models.Model):
    """The base of a mandatory wording of the labels (wave H, WH-E; docs/specs/parere-ondata-h.md §4.2
    point 1): **none is seeded** (Reg. UE 2022/2104 not reread in the opinion). The owner enters them
    with the consultant; ``verified`` False until confirmed (the warning ``label_text_unverified``):
    a change of the text takes the verification away. One active text per code; the old ones stay
    (a print froze its text in its snapshot)."""

    text = models.TextField()
    verified = models.BooleanField(default=False, db_default=False)
    verified_at = models.DateTimeField(null=True, blank=True)
    verified_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    source = models.CharField(max_length=200, blank=True, default="", db_default="")  # the norm, the consultant's opinion
    is_active = models.BooleanField(default=True, db_default=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())
    updated_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        abstract = True


class CategoryLabelText(LabelText):
    """The wording of a category on the label (the sales denomination and its description, e.g. "Olio
    extra vergine di oliva" with "olio d'oliva di categoria superiore…"): ``evo`` or ``virgin``."""

    category = models.CharField(max_length=16, choices=ProductArticle.CATEGORY_CHOICES)

    class Meta:
        ordering = ["category", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["category"], condition=models.Q(is_active=True), name="uq_category_label_text_active"),
            models.CheckConstraint(condition=models.Q(category__in=["evo", "virgin"]), name="category_label_text_category"),
            models.CheckConstraint(condition=models.Q(verified=False) | models.Q(verified_at__isnull=False),
                                   name="category_label_text_verified_at"),
        ]

    def __str__(self) -> str:
        return f"Testo della categoria {self.category}"


class OriginLabelText(LabelText):
    """The wording of an origin on the label (L. 9/2013 art. 1; Reg. UE 2022/2104, not reread) for a SIAN
    origin macro-area ``origin_code`` ("1"…"14", the lot's ``origin_code``)."""

    origin_code = models.CharField(max_length=2)

    class Meta:
        ordering = ["origin_code", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["origin_code"], condition=models.Q(is_active=True), name="uq_origin_label_text_active"),
            models.CheckConstraint(condition=models.Q(verified=False) | models.Q(verified_at__isnull=False),
                                   name="origin_label_text_verified_at"),
        ]

    def __str__(self) -> str:
        return f"Testo dell'origine {self.origin_code}"


class LabelTemplate(models.Model):
    """A label layout (wave H, WH-E, §4.2 points 5-6): the size of one label, the page (an A4 sheet of
    labels side by side, or a roll of one label per page) and, per field, its panel (``front`` or
    ``back``) and its body in points (``fields``, services.labels.FIELDS). Versioned: a change of a
    template already printed makes a new version (``version`` + 1, ``supersedes``) and leaves the old
    one inactive, so a print always names the layout it used. The sales denomination and the quantity
    are on the front; the origin's legibility is checked at the print (``origin_text_too_small``,
    ``origin_not_front``)."""

    PAGE_A4 = "a4"
    PAGE_ROLL = "roll"
    PAGE_CHOICES = [(PAGE_A4, "A4 sheet"), (PAGE_ROLL, "Roll")]

    code = models.CharField(max_length=32)
    name = models.CharField(max_length=120)
    version = models.PositiveSmallIntegerField(default=1, db_default=1)
    supersedes = models.OneToOneField("self", on_delete=models.PROTECT, null=True, blank=True, related_name="superseded_by")
    page = models.CharField(max_length=8, choices=PAGE_CHOICES, default=PAGE_A4, db_default=PAGE_A4)
    width_mm = models.DecimalField(max_digits=5, decimal_places=1)
    height_mm = models.DecimalField(max_digits=5, decimal_places=1)
    margin_mm = models.DecimalField(max_digits=4, decimal_places=1, default=Decimal("3.0"), db_default=Decimal("3.0"))
    # {field: {"panel": "front"|"back", "size_pt": "7.0"}} (services.labels.FIELDS; the missing ones the defaults)
    fields = models.JSONField(default=dict, db_default={}, blank=True)
    is_active = models.BooleanField(default=True, db_default=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["code", "-version"]
        constraints = [
            models.UniqueConstraint(fields=["code", "version"], name="uq_label_template_code_version"),
            models.UniqueConstraint(fields=["code"], condition=models.Q(is_active=True), name="uq_label_template_active"),
            models.CheckConstraint(condition=models.Q(width_mm__gt=0, height_mm__gt=0), name="label_template_size_positive"),
            models.CheckConstraint(condition=models.Q(page__in=["a4", "roll"]), name="label_template_page"),
            models.CheckConstraint(condition=~models.Q(code=""), name="label_template_code"),
        ]

    def __str__(self) -> str:
        return f"Modello {self.code} v{self.version}"


class LabelPrint(models.Model):
    """A print of labels from a lot (wave H, WH-E, §4.2 point 6): ``units`` of the lot's format plus
    ``spare``, with an article (a third party's lot with ``third_party_label_mode=lot_only`` has none:
    lot, TMC and campaign only), a template version, and the **snapshot** of what was printed, frozen:
    a reprint renders the snapshot again and is identical, whatever changed since in the article, its
    texts, the template or the lot. The snapshot may hold the name of the food business operator (a
    customer for ``fbo_mode`` customer/packed_for): printed on the label, never in the audit."""

    MODE_FULL = "full"
    MODE_LOT_ONLY = "lot_only"
    MODE_CHOICES = [(MODE_FULL, "Full label"), (MODE_LOT_ONLY, "Lot, TMC and campaign only")]

    run = models.ForeignKey(BottlingRun, on_delete=models.PROTECT, related_name="label_prints")
    format = models.ForeignKey(PackagingFormat, on_delete=models.PROTECT, related_name="label_prints")
    article = models.ForeignKey(ProductArticle, on_delete=models.PROTECT, null=True, blank=True, related_name="label_prints")
    template = models.ForeignKey(LabelTemplate, on_delete=models.PROTECT, related_name="prints")
    mode = models.CharField(max_length=8, choices=MODE_CHOICES)
    units = models.PositiveIntegerField()
    spare = models.PositiveIntegerField(default=0, db_default=0)
    snapshot = models.JSONField(default=dict, db_default={})
    warnings = models.JSONField(default=list, db_default=[], blank=True)
    print_count = models.PositiveIntegerField(default=0, db_default=0)  # the PDFs produced (the first print and the reprints)
    printed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    printed_at = models.DateTimeField(default=timezone.now, db_default=Now())
    last_printed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-printed_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(units__gt=0), name="label_print_units_positive"),
            models.CheckConstraint(condition=models.Q(mode__in=["full", "lot_only"]), name="label_print_mode"),
            models.CheckConstraint(condition=models.Q(mode="lot_only") | models.Q(article__isnull=False),
                                   name="label_print_article_of_full"),
        ]

    def __str__(self) -> str:
        return f"Stampa etichette {self.id} ({self.run_id})"


class DeliveryNote(models.Model):
    """A delivery note (DDT, DPR 472/1996 art. 1 c. 3) giving a customer's oil back (ADM-3,
    services.delivery_notes): numbered per year of ``issued_on`` (``numbering.allocate("ddt:<year>")``),
    immutable once issued. A mistake is voided (ADMINS, with a reason; the number is never
    reused) and a new one issued. It justifies the T9 of each lot and the T6 of the bulk."""

    TRANSPORT_SENDER = "sender"
    TRANSPORT_RECIPIENT = "recipient"
    TRANSPORT_CARRIER = "carrier"
    TRANSPORT_CHOICES = [(TRANSPORT_SENDER, "Sender"), (TRANSPORT_RECIPIENT, "Recipient"), (TRANSPORT_CARRIER, "Carrier")]
    STATUS_ISSUED = "issued"
    STATUS_VOIDED = "voided"
    STATUS_CHOICES = [(STATUS_ISSUED, "Issued"), (STATUS_VOIDED, "Voided")]
    # the causale of the oil of a deposit (T0B), as services.delivery_notes gives it by default
    DEFAULT_REASON = "Restituzione olio ottenuto da lavorazione conto terzi in conto deposito"
    # wave G (WG-S, §2.4): the DDT of the oil given back (every note before wave G) or of the pomace
    # sent away (its lines of kind ``pomace``; the default causale "Vendita sansa vergine di oliva"
    # or "Cessione…" is to be confirmed by the commercialista, the series too)
    KIND_OIL_RETURN = "oil_return"
    KIND_POMACE = "pomace"
    # wave H (WH-E, §4.2 point 8): the sale of packages of the mill's own lots to a buyer (its lines of
    # lots without owner; the S1/S2/S3 of ``ddt:<id>:run:<run id>``, the ``wholesale`` movements)
    KIND_PRODUCT_SALE = "product_sale"
    # WH-P (§1.2 point 9): the mill's bulk oil sold (or sent to a deposit, or to another site: no customer)
    KIND_OIL_SALE = "oil_sale"
    KIND_CHOICES = [(KIND_OIL_RETURN, "Oil given back"), (KIND_POMACE, "Pomace"), (KIND_PRODUCT_SALE, "Sale of packaged oil"),
                    (KIND_OIL_SALE, "Bulk oil sold")]
    OIL_SALE_REASON = "Vendita olio sfuso"
    POMACE_SALE_REASON = "Vendita sansa vergine di oliva"
    PRODUCT_SALE_REASON = "Vendita olio confezionato"

    kind = models.CharField(max_length=12, choices=KIND_CHOICES, default=KIND_OIL_RETURN, db_default=KIND_OIL_RETURN)
    year = models.PositiveSmallIntegerField()
    number = models.PositiveIntegerField()
    issued_on = models.DateField()
    # null only for a DDT of the pomace to the mill's own site (WG-S fix round, S-8: a G5 transfer
    # between the mill's sites or a G9 reuse in its company: the recipient is the mill itself)
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="delivery_notes")
    reason = models.CharField(max_length=120, default=DEFAULT_REASON, db_default=DEFAULT_REASON)
    transport_by = models.CharField(
        max_length=10, choices=TRANSPORT_CHOICES, default=TRANSPORT_RECIPIENT, db_default=TRANSPORT_RECIPIENT
    )
    carrier_name = models.CharField(max_length=120, blank=True, default="", db_default="")
    packages_count = models.PositiveIntegerField(null=True, blank=True)
    notes = models.TextField(blank=True, default="", db_default="")
    status = models.CharField(max_length=8, choices=STATUS_CHOICES, default=STATUS_ISSUED, db_default=STATUS_ISSUED)
    issued_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    print_count = models.PositiveIntegerField(default=0, db_default=0)
    # sender, recipient and carrier as they were at the issue: a reprint never changes when an
    # address changes later. Personal data: printed on the DDT, never in audit or events.
    snapshot = models.JSONField(default=dict, db_default={}, blank=True)

    class Meta:
        ordering = ["-year", "-number"]
        constraints = [
            models.UniqueConstraint(fields=["year", "number"], name="uq_delivery_note_number_per_year"),
            # WH-P: an oil sale to another site of the company has no customer either (S4)
            models.CheckConstraint(condition=models.Q(customer__isnull=False) | models.Q(kind__in=["pomace", "oil_sale"]),
                                   name="delivery_note_customer_unless_pomace"),
        ]

    def __str__(self) -> str:
        return f"DDT {self.number}/{self.year}"


class DeliveryNoteLine(models.Model):
    """A line of a delivery note: packaged oil of a lot (``run``, ``format``, ``units``,
    ``liters`` computed from the format) or bulk oil (the customer's ``return_bulk``
    ``tank_movement`` and its ``kg``). Wave G (WG-S): pomace, its ``kg`` and the exit ``weighing``
    (the PomaceMovement names the note)."""

    KIND_PACKAGED = "packaged"
    KIND_BULK = "bulk"
    KIND_POMACE = "pomace"
    KIND_CHOICES = [(KIND_PACKAGED, "Packaged"), (KIND_BULK, "Bulk"), (KIND_POMACE, "Pomace")]

    note = models.ForeignKey(DeliveryNote, on_delete=models.CASCADE, related_name="lines")
    kind = models.CharField(max_length=8, choices=KIND_CHOICES)
    run = models.ForeignKey(BottlingRun, on_delete=models.PROTECT, null=True, blank=True, related_name="delivery_note_lines")
    format = models.ForeignKey(
        PackagingFormat, on_delete=models.PROTECT, null=True, blank=True, related_name="delivery_note_lines"
    )
    units = models.PositiveIntegerField(null=True, blank=True)
    liters = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    tank_movement = models.ForeignKey(
        TankMovement, on_delete=models.PROTECT, null=True, blank=True, related_name="delivery_note_lines"
    )
    kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    weighing = models.ForeignKey(
        Weighing, on_delete=models.PROTECT, null=True, blank=True, related_name="delivery_note_lines"
    )

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(kind__in=["packaged", "bulk", "pomace"]), name="delivery_note_line_kind"),
            models.CheckConstraint(
                condition=~models.Q(kind="pomace") | models.Q(kg__isnull=False, kg__gt=0, run__isnull=True,
                                                             tank_movement__isnull=True),
                name="delivery_note_line_pomace_fields",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind="packaged")
                | models.Q(run__isnull=False, format__isnull=False, units__isnull=False, liters__isnull=False),
                name="delivery_note_line_packaged_fields",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind="bulk") | models.Q(tank_movement__isnull=False, kg__isnull=False),
                name="delivery_note_line_bulk_fields",
            ),
        ]


# --- wave F, ADM-4: the SIAN register (§9.2, migration 0081) --------------------------------------


class SianOperationCode(models.Model):
    """An operation code of the SIAN oil register with its validity (ADM-4): unit (bulk in kg,
    packaged in litres, or both for the packaging codes: the bulk unloaded in kg and the packaged
    oil loaded in litres, guida v6 §8.17), whether it needs a tank, a lot, a document, the
    category at the end of the operation, and whether it is a third-party (conto terzi) operation.
    Seeded by migration 0082 from the guide v6, all with ``verified=False`` until checked on the
    specification in force (check ``code_unverified``); only the superuser changes them."""

    UNIT_KG = "kg"
    UNIT_LITERS = "l"
    UNIT_KG_LITERS = "kg_l"
    # domain fix of wave H (B-1): the oil that leaves or enters as bulk in kg with its tank, or packaged in
    # litres with its lot (guida v6 p. 61 and §8.17 p. 88: the kg for the bulk oil, the litres for the
    # packaged): S1-S5, S7, S8, S10, C0-C3, C5 (migration 0133)
    UNIT_KG_OR_LITERS = "kg_or_l"
    UNIT_CHOICES = [(UNIT_KG, "kg"), (UNIT_LITERS, "L"), (UNIT_KG_LITERS, "kg and L"),
                    (UNIT_KG_OR_LITERS, "kg with the tank, or L with the lot")]

    code = models.CharField(max_length=8)
    description = models.CharField(max_length=200)
    unit = models.CharField(max_length=8, choices=UNIT_CHOICES)
    requires_tank = models.BooleanField(default=False, db_default=False)
    requires_lot = models.BooleanField(default=False, db_default=False)
    requires_document = models.BooleanField(default=False, db_default=False)
    # the category (and qualification) at the end of the operation too (guida v6 §8.11.2, §8.13.6)
    requires_category_end = models.BooleanField(default=False, db_default=False)
    third_party = models.BooleanField(default=False, db_default=False)
    valid_from = models.DateField()
    valid_to = models.DateField(null=True, blank=True)
    verified = models.BooleanField(default=False, db_default=False)
    source = models.CharField(max_length=200, blank=True, default="", db_default="")

    class Meta:
        ordering = ["code", "-valid_from"]
        constraints = [
            models.UniqueConstraint(fields=["code", "valid_from"], name="uq_sian_operation_code_valid_from"),
            models.CheckConstraint(
                condition=models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from")),
                name="sian_operation_code_valid_to_after_from",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.description}"


class SianSubmission(models.Model):
    """A file of confirmed SIAN lines produced by an export adapter (ADM-4, §9.3): generated,
    uploaded by hand to the SIAN portal, then its outcome imported. The file holds CUAA and names:
    it lives here (``content``), never under MEDIA_ROOT (served without authentication), and is
    downloaded only from an authenticated endpoint with ``Cache-Control: no-store``."""

    STATUS_GENERATED = "generated"
    STATUS_UPLOADED = "uploaded"
    STATUS_OUTCOME_IMPORTED = "outcome_imported"
    STATUS_CHOICES = [
        (STATUS_GENERATED, "Generated"),
        (STATUS_UPLOADED, "Uploaded"),
        (STATUS_OUTCOME_IMPORTED, "Outcome imported"),
    ]
    # the outcome of the whole file at the SIAN ("": none yet); the lines keep their own
    OUTCOME_ACQUIRED = "acquired"
    OUTCOME_ACQUIRED_WITH_ERRORS = "acquired_with_errors"
    OUTCOME_REJECTED = "rejected"
    OUTCOME_PROCESSING = "processing"
    OUTCOME_CHOICES = [
        ("", "No outcome yet"),
        (OUTCOME_ACQUIRED, "Acquired"),
        (OUTCOME_ACQUIRED_WITH_ERRORS, "Acquired with errors"),
        (OUTCOME_REJECTED, "Rejected"),
        (OUTCOME_PROCESSING, "Processing"),
    ]

    adapter = models.CharField(max_length=32)
    adapter_version = models.CharField(max_length=16)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_GENERATED, db_default=STATUS_GENERATED)
    content = models.BinaryField()
    filename = models.CharField(max_length=120)
    sha256 = models.CharField(max_length=64)
    line_count = models.PositiveIntegerField()
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    uploaded_at = models.DateTimeField(null=True, blank=True)
    uploaded_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    outcome_imported_at = models.DateTimeField(null=True, blank=True)
    outcome_imported_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    outcome_sha256 = models.CharField(max_length=64, blank=True, default="", db_default="")
    outcome_status = models.CharField(max_length=24, choices=OUTCOME_CHOICES, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"Invio SIAN {self.id} ({self.status})"


class SianOperation(models.Model):
    """A line of the SIAN register (ADM-4, §9.3): born as a draft from a fact of the system (the
    hooks of services.sian_hooks, ``source_key`` stable: ``batch:<id>``, ``movement:<id>``,
    ``run:<id>``, ``ddt:<id>:run:<run_id>``...), reviewed and confirmed by a person, exported by
    an adapter, then accepted or rejected. The quantities come from the source, never typed in.
    From ``exported`` on a line is immutable: a correction is a new ``revision`` that ``corrects``
    the head. ``customer`` null = the mill's own oil. ``code`` null only for a draft whose code is
    chosen by hand (``needs_code``). ``action``: what the line does at the SIAN (a new
    registration, the update or the cancellation of one already there). ``registration_seq``: the
    internal progressive of the register, unique and never reused, allocated by the SIAN service
    with ``numbering.allocate(REGISTRATION_COUNTER)`` under its lock (null until allocated).
    ``milling_batch`` is SET_NULL: the queue deletes a batch without oil when the partita goes
    back to the queue; the line keeps its partita (``ticket``) and ``source_key``.

    Wave G (G0-4, docs/specs/parere-ondata-g.md §0): the pomace lines (codes G*/TG*, seeded by
    migration 0091) carry their kg in ``pomace_kg``, never in ``oil_kg``; their source keys,
    registered by WG-S through services.sian: ``pomace:<PomaceMovement id>`` (an exit, G3/G4/G5/G9,
    or TG* for the customer's pomace) and ``pomace_inventory:<PomaceInventory id>`` (G6/G7 for the
    difference); ``classification:<id>`` stays, its line naming the analysis (``document_type``
    ``lab_report``). Placeholders until WG-S and WG-Q fill services/sian/sources.py."""

    REGISTRATION_COUNTER = "sian:registration"
    ACTION_INSERT = "insert"
    ACTION_UPDATE = "update"
    ACTION_CANCEL = "cancel"
    ACTION_CHOICES = [(ACTION_INSERT, "Insert"), (ACTION_UPDATE, "Update"), (ACTION_CANCEL, "Cancel")]

    STATUS_DRAFT = "draft"
    STATUS_AWAITING_SECOND = "awaiting_second"
    STATUS_CONFIRMED = "confirmed"
    STATUS_EXPORTED = "exported"
    STATUS_ACCEPTED = "accepted"
    STATUS_ACCEPTED_WITH_ERRORS = "accepted_with_errors"
    STATUS_REJECTED = "rejected"
    STATUS_CANCELLED = "cancelled"
    STATUS_CHOICES = [
        (STATUS_DRAFT, "Draft"),
        (STATUS_AWAITING_SECOND, "Awaiting the second confirmation"),
        (STATUS_CONFIRMED, "Confirmed"),
        (STATUS_EXPORTED, "Exported"),
        (STATUS_ACCEPTED, "Accepted"),
        (STATUS_ACCEPTED_WITH_ERRORS, "Accepted with errors"),
        (STATUS_REJECTED, "Rejected"),
        (STATUS_CANCELLED, "Cancelled"),
    ]
    # the states of a line sent to the SIAN: from a submission, or entered by hand on the portal
    SENT_STATUSES = (STATUS_EXPORTED, STATUS_ACCEPTED, STATUS_ACCEPTED_WITH_ERRORS, STATUS_REJECTED)
    DOCUMENT_TYPE_CHOICES = [
        ("", "Not set"),
        ("ddt", "Delivery note of the mill"),
        ("customer_ddt", "Delivery note of the customer"),
        ("invoice", "Invoice"),
        ("commercial", "Commercial document"),
        ("none", "None"),
        ("see_notes", "See the notes"),  # guida v6 §8.13.13: the T6 of the oil sold to the mill
        # wave G (G0-4): the test report of a classification (T10/O0, T11/O1; how the official adapter
        # maps it is question Q-ICQRF-2) and the waste form of a pomace or vegetation water sent away
        ("lab_report", "Laboratory test report"),
        ("fir", "Waste identification form (FIR)"),
        # wave H (H0-5): the mill's weighing or purchase receipt, the document of an A1 when the
        # supplier's DDT is missing and the invoice comes later (to be verified, Q-H-ICQRF-2)
        ("receipt", "Weighing or purchase receipt of the mill"),
        # domain fix of wave H (A-2): the certificate of the control body of a C9 (guida v6 p. 70 and
        # §11.2 p. 108: "il riferimento alla certificazione emessa dall'Organismo di Controllo")
        ("certificate", "Certificate of the control body"),
    ]

    code = models.ForeignKey(SianOperationCode, on_delete=models.PROTECT, null=True, blank=True, related_name="operations")
    status = models.CharField(max_length=24, choices=STATUS_CHOICES, default=STATUS_DRAFT, db_default=STATUS_DRAFT)
    action = models.CharField(max_length=8, choices=ACTION_CHOICES, default=ACTION_INSERT, db_default=ACTION_INSERT)
    source_key = models.CharField(max_length=64)
    revision = models.PositiveSmallIntegerField(default=0, db_default=0)
    registration_seq = models.PositiveIntegerField(null=True, blank=True, unique=True)
    operation_date = models.DateField()
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="sian_operations")
    due_date = models.DateField()
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="sian_operations")
    # wave H (H0-5): the "committente" of a triangulation of the own account (guida v6 §8.14.1 p. 83): who
    # buys (or sells) when another subject receives (or delivers) the goods, ``customer`` being the
    # latter (the "fornitore/destinatario"). Null: no triangulation
    principal_customer = models.ForeignKey(
        Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="principal_sian_operations"
    )
    is_third_party = models.BooleanField()
    tank = models.ForeignKey(StorageTank, on_delete=models.PROTECT, null=True, blank=True, related_name="sian_operations")
    tank_to = models.ForeignKey(StorageTank, on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    bottling_run = models.ForeignKey(
        BottlingRun, on_delete=models.PROTECT, null=True, blank=True, related_name="sian_operations"
    )
    delivery_note = models.ForeignKey(
        DeliveryNote, on_delete=models.PROTECT, null=True, blank=True, related_name="sian_operations"
    )
    ticket = models.ForeignKey(QueueTicket, on_delete=models.PROTECT, null=True, blank=True, related_name="sian_operations")
    milling_batch = models.ForeignKey(
        MillingBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name="sian_operations"
    )
    tank_movement = models.ForeignKey(
        TankMovement, on_delete=models.PROTECT, null=True, blank=True, related_name="sian_operations"
    )
    settlement = models.ForeignKey(
        OilSettlement, on_delete=models.SET_NULL, null=True, blank=True, related_name="sian_operations"
    )
    olives_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    oil_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    oil_liters = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    # wave G (G0-4): the pomace of the G*/TG* lines, in kg (guida v6 §9.5.3 p. 99), never in oil_kg
    pomace_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    category = models.CharField(max_length=16, blank=True, default="", db_default="")
    # the category at the end of the operation (the codes with ``requires_category_end``)
    category_end = models.CharField(max_length=16, blank=True, default="", db_default="")
    certification = models.CharField(
        max_length=3, choices=Weighing.CERTIFICATION_CHOICES, blank=True, default="", db_default=""
    )
    is_organic = models.BooleanField(default=False, db_default=False)
    # the origin: the SIAN macro-area ("1"-"14") and the specific origin when it asks for one
    origin_code = models.CharField(max_length=2, blank=True, default="", db_default="")
    origin_specific = models.CharField(max_length=60, blank=True, default="", db_default="")
    cold_extraction = models.BooleanField(default=False, db_default=False)  # "estratto a freddo"
    first_cold_pressing = models.BooleanField(default=False, db_default=False)  # "prima spremitura a freddo"
    # the qualification and the origin at the end of the operation (fix round of wave F, M9: the
    # transfers T12/T16/M1/M2 and the changes T10/T11/O0/O1/N carry both ends, guida v6 pp. 69,
    # 79); null/"" where the code has no end (a load, an unload)
    is_organic_end = models.BooleanField(null=True, blank=True)
    origin_code_end = models.CharField(max_length=2, blank=True, default="", db_default="")
    origin_specific_end = models.CharField(max_length=60, blank=True, default="", db_default="")
    # the fields of the DOP/IGP oil (guida v6 §11.2 pp. 105-106), filled where the system knows
    # them (the milling's day and time) and completed by the office (check dop_fields_required)
    harvest_date = models.DateField(null=True, blank=True)
    harvest_time = models.TimeField(null=True, blank=True)
    milling_date = models.DateField(null=True, blank=True)
    milling_time = models.TimeField(null=True, blank=True)
    vintage = models.PositiveSmallIntegerField(null=True, blank=True)  # "annata": the first year of the campaign
    collar_series_from = models.CharField(max_length=30, blank=True, default="", db_default="")
    collar_series_to = models.CharField(max_length=30, blank=True, default="", db_default="")
    package_capacity_liters = models.DecimalField(max_digits=6, decimal_places=3, null=True, blank=True)
    certificate_date = models.DateField(null=True, blank=True)
    certificate_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    document_type = models.CharField(max_length=12, choices=DOCUMENT_TYPE_CHOICES, blank=True, default="", db_default="")
    document_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    document_date = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True, default="", db_default="")
    corrects = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True, related_name="corrections")
    correction_reason = models.CharField(max_length=300, blank=True, default="", db_default="")
    needs_review = models.BooleanField(default=False, db_default=False)
    needs_code = models.BooleanField(default=False, db_default=False)
    check_results = models.JSONField(default=list, db_default=[], blank=True)
    content_snapshot = models.JSONField(null=True, blank=True)  # the exported fields, at the confirmation
    confirmed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    confirmed_at = models.DateTimeField(null=True, blank=True)
    second_confirmed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    second_confirmed_at = models.DateTimeField(null=True, blank=True)
    submission = models.ForeignKey(
        SianSubmission, on_delete=models.PROTECT, null=True, blank=True, related_name="operations"
    )
    sian_operation_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    outcome_message = models.CharField(max_length=500, blank=True, default="", db_default="")
    outcome_at = models.DateTimeField(null=True, blank=True)
    manual_entry = models.BooleanField(default=False, db_default=False)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["due_date", "operation_date", "id"]
        constraints = [
            models.UniqueConstraint(fields=["source_key", "revision"], name="uq_sian_operation_source_revision"),
            models.CheckConstraint(
                condition=models.Q(second_confirmed_by__isnull=True)
                | models.Q(confirmed_by__isnull=True)
                | ~models.Q(second_confirmed_by=models.F("confirmed_by")),
                name="sian_operation_four_eyes",
            ),
            models.CheckConstraint(
                condition=~models.Q(status__in=["exported", "accepted", "accepted_with_errors", "rejected"])
                | models.Q(submission__isnull=False)
                | models.Q(manual_entry=True),
                name="sian_operation_sent_has_submission",
            ),
            models.CheckConstraint(
                condition=models.Q(code__isnull=False) | models.Q(needs_code=True, status__in=["draft", "cancelled"]),
                name="sian_operation_code_required",
            ),
        ]
        indexes = [
            models.Index(fields=["status", "due_date"], name="sian_operation_status_due"),
            models.Index(fields=["customer", "operation_date"], name="sian_operation_customer_date"),
        ]

    def __str__(self) -> str:
        return f"SIAN {self.source_key} r{self.revision} ({self.status})"


class OilClassification(models.Model):
    """A classification of the oil of one owner in one tank (fix round of wave F, A1): the
    category attributed after the analysis to oil "in attesa di classificazione" (T10 for a
    customer's oil, O0 for the mill's), or a change of category of oil already classified (T11,
    O1), guida v6 §8.11.4 pp. 69-70 and §8.13.8 pp. 79-80. ``owner`` null = the mill. ``kg`` is the
    owner's stock in the tank at the end of ``classified_on`` when recorded. A fact like the
    movements: never edited nor deleted, only reversed (ADMINS, with a reason); its SIAN line is
    ``classification:<id>`` (services.sian.sources)."""

    tank = models.ForeignKey(StorageTank, on_delete=models.PROTECT, related_name="oil_classifications")
    owner = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="oil_classifications")
    classified_on = models.DateField()
    category_from = models.CharField(max_length=16)
    category_to = models.CharField(max_length=16)
    kg = models.DecimalField(max_digits=10, decimal_places=2)
    analysis_ref = models.CharField(max_length=60, blank=True, default="", db_default="")
    # wave G (WG-Q, §1.2): the analysis the classification rests on (``analysis_ref`` stays for the
    # history and is filled from it: "RdP n. X del gg/mm/aaaa – Lab"); PROTECT: an analysis in use is
    # not voided while the classification stands (``analysis_in_use``)
    analysis = models.ForeignKey(
        "OilAnalysis", on_delete=models.PROTECT, null=True, blank=True, related_name="classifications"
    )
    reason = models.CharField(max_length=300)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    reversed_at = models.DateTimeField(null=True, blank=True)
    reversed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    reverse_reason = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-classified_on", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(kg__gt=0), name="oil_classification_kg_positive"),
            models.CheckConstraint(condition=~models.Q(category_from=models.F("category_to")),
                                   name="oil_classification_category_changes"),
        ]
        indexes = [models.Index(fields=["tank", "classified_on"], name="oil_classification_tank_day")]

    def __str__(self) -> str:
        return f"Classificazione {self.id}: {self.category_from} -> {self.category_to}"


class DopCertification(models.Model):
    """The certification of the mill's DOP/IGP oil in a tank by the control body (domain fix of wave H,
    A-2; guida v6 §8.11.5 p. 70 and §11.2 pp. 104-108): the C9 that changes the origin from "13" (atto a
    divenire DOP/IGP) to "12" (DOP/IGP) for the oil in the tank. ``kg`` the oil certified, the
    certificate's number and date (the C9's ``certificate_*`` fields and its document), the certifying
    body (a company: no personal data). ``certified_at`` the moment of the change in the register: the
    oil of the tank is certified from then until its next load (``services.dop``). A fact like the
    classifications: never edited nor deleted, only voided with a reason (before any lot bottled as
    certified from it); its SIAN line is ``dop_cert:<id>``."""

    tank = models.ForeignKey(StorageTank, on_delete=models.PROTECT, related_name="dop_certifications")
    certified_at = models.DateTimeField()
    kg = models.DecimalField(max_digits=10, decimal_places=2)
    # the provenance certified, the tank's at the moment: "dop" or "igp" and the denomination
    certification = models.CharField(max_length=3)
    certification_name = models.CharField(max_length=120)
    certificate_number = models.CharField(max_length=40)
    certificate_date = models.DateField()
    certifying_body = models.CharField(max_length=120)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-certified_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(kg__gt=0), name="dop_certification_kg_positive"),
            models.CheckConstraint(condition=models.Q(certification__in=["dop", "igp"]), name="dop_certification_kind"),
            models.CheckConstraint(condition=~models.Q(certificate_number="") & ~models.Q(certifying_body=""),
                                   name="dop_certification_certificate"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="dop_certification_void_reason"),
        ]
        indexes = [models.Index(fields=["tank", "certified_at"], name="dop_certification_tank_at")]

    def __str__(self) -> str:
        return f"Certificazione {self.id}: {self.certification.upper()} {self.certification_name}"


# --- wave F, ADM-6: by-products, the pit (nocciolino) in bags (§10.2, migration 0083) -----------


class ByProduct(models.Model):
    """A by-product sold in units (ADM-6): e.g. "Nocciolino sacco 20 kg". Its stock is
    Σ units × direction of its movements, never below zero (services.byproducts, under the
    product's lock). ``classification``: until it is ``by_product`` (D.Lgs. 152/2006 art. 184-bis
    and Allegato X, checked by an administrator with a note) the UI warns; ``waste`` stops the
    sale. Not in the SIAN register."""

    KIND_NOCCIOLINO = "nocciolino"
    KIND_OTHER = "other"
    KIND_CHOICES = [(KIND_NOCCIOLINO, "Olive pit"), (KIND_OTHER, "Other")]
    CLASSIFICATION_UNVERIFIED = "unverified"
    CLASSIFICATION_BY_PRODUCT = "by_product"
    CLASSIFICATION_WASTE = "waste"
    CLASSIFICATION_CHOICES = [
        (CLASSIFICATION_UNVERIFIED, "Not verified"),
        (CLASSIFICATION_BY_PRODUCT, "By-product (art. 184-bis verified)"),
        (CLASSIFICATION_WASTE, "Waste"),
    ]

    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=80)
    kind = models.CharField(max_length=16, choices=KIND_CHOICES, default=KIND_NOCCIOLINO, db_default=KIND_NOCCIOLINO)
    unit_weight_kg = models.DecimalField(max_digits=8, decimal_places=3)
    is_active = models.BooleanField(default=True, db_default=True)
    classification = models.CharField(
        max_length=12, choices=CLASSIFICATION_CHOICES, default=CLASSIFICATION_UNVERIFIED,
        db_default=CLASSIFICATION_UNVERIFIED,
    )
    classification_note = models.CharField(max_length=300, blank=True, default="", db_default="")
    classified_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    classified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["code"]
        constraints = [
            models.CheckConstraint(condition=models.Q(unit_weight_kg__gt=0), name="by_product_unit_weight_positive"),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class ByProductSale(models.Model):
    """A sale of by-products paid on the spot (ADM-6, §10.3): lines priced from the price list
    of ``sold_on``, the fiscal document (or the reason it is still to be issued, which opens
    ``SALE_WITHOUT_DOCUMENT``), its ``sale`` movements. Never deleted: voided (ADMINS, with a
    reason), which reverses the movements. ``customer`` null: a passer-by, non-member price.
    ``amount`` is what the customer pays, VAT included: Σ the lines' ``amount_gross`` (payments
    and documents are gross, review of wave E C2)."""

    METHOD_CHOICES = [choice for choice in Payment.METHOD_CHOICES if choice[0] != Payment.METHOD_OIL]

    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="byproduct_sales")  # of ``sold_on``
    sold_on = models.DateField()
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="byproduct_sales")
    method = models.CharField(max_length=16, choices=METHOD_CHOICES)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    reference = models.CharField(max_length=64, blank=True, default="", db_default="")
    fiscal_document = models.ForeignKey(
        FiscalDocument, on_delete=models.PROTECT, null=True, blank=True, related_name="byproduct_sales"
    )
    document_pending_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    # wave H (WH-R, §5.2 point 1): the counter sale whose by-product lines this sale unloads (its fiscal
    # document is the counter sale's commercial document; RETAIL_WITHOUT_RT_DOCUMENT covers it)
    retail_sale = models.ForeignKey(
        "RetailSale", on_delete=models.PROTECT, null=True, blank=True, related_name="byproduct_sales"
    )

    class Meta:
        ordering = ["-sold_on", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="byproduct_sale_amount_positive"),
        ]

    def __str__(self) -> str:
        return f"Vendita sottoprodotti {self.id} ({self.amount})"


class ByProductSaleLine(models.Model):
    """A product of a sale: units × the unit price of its price list item (4 decimals, in the
    list's terms: with or without VAT, ``AdminPolicy.price_list_vat_mode``), the amount with 2.
    The VAT is frozen at the sale, as on the closed charges (review C2): ``vat_rate`` (percent),
    ``vat_included`` (whether ``unit_price`` and ``amount`` include it) and ``amount_gross``, what
    the customer pays for the line (= ``amount`` when included)."""

    sale = models.ForeignKey(ByProductSale, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey(ByProduct, on_delete=models.PROTECT, related_name="sale_lines")
    units = models.PositiveIntegerField()
    unit_price = models.DecimalField(max_digits=10, decimal_places=4)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    vat_rate = models.DecimalField(max_digits=5, decimal_places=2)
    vat_included = models.BooleanField()
    amount_gross = models.DecimalField(max_digits=10, decimal_places=2)
    price_list_item = models.ForeignKey(
        PriceListItem, on_delete=models.PROTECT, null=True, blank=True, related_name="byproduct_sale_lines"
    )

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(units__gt=0), name="byproduct_sale_line_units_positive"),
            models.CheckConstraint(
                condition=models.Q(vat_rate__gte=0, vat_rate__lte=100), name="byproduct_sale_line_vat_rate_range"
            ),
            models.CheckConstraint(
                condition=models.Q(amount_gross__gte=models.F("amount")), name="byproduct_sale_line_gross_not_below_amount"
            ),
            models.CheckConstraint(
                condition=models.Q(vat_included=False) | models.Q(amount_gross=models.F("amount")),
                name="byproduct_sale_line_gross_when_included",
            ),
        ]


class ByProductMovement(models.Model):
    """A movement of a by-product's stock (ADM-6): immutable, a mistake is reversed
    (``reversal``, which ``reverses`` it). ``kg`` = units × the product's unit weight."""

    KIND_PRODUCTION = "production"
    KIND_SALE = "sale"
    KIND_ADJUSTMENT_IN = "adjustment_in"
    KIND_ADJUSTMENT_OUT = "adjustment_out"
    KIND_REVERSAL = "reversal"
    KIND_CHOICES = [
        (KIND_PRODUCTION, "Production"),
        (KIND_SALE, "Sale"),
        (KIND_ADJUSTMENT_IN, "Adjustment in"),
        (KIND_ADJUSTMENT_OUT, "Adjustment out"),
        (KIND_REVERSAL, "Reversal"),
    ]
    DIRECTION_IN = 1
    DIRECTION_OUT = -1
    DIRECTION_CHOICES = [(DIRECTION_IN, "In"), (DIRECTION_OUT, "Out")]

    product = models.ForeignKey(ByProduct, on_delete=models.PROTECT, related_name="movements")
    kind = models.CharField(max_length=16, choices=KIND_CHOICES)
    direction = models.SmallIntegerField(choices=DIRECTION_CHOICES)
    units = models.PositiveIntegerField()
    kg = models.DecimalField(max_digits=10, decimal_places=2)
    occurred_at = models.DateTimeField()
    reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    sale = models.ForeignKey(ByProductSale, on_delete=models.PROTECT, null=True, blank=True, related_name="movements")
    reverses = models.OneToOneField("self", on_delete=models.PROTECT, null=True, blank=True, related_name="reversed_by")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-occurred_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(units__gt=0), name="byproduct_movement_units_positive"),
            models.CheckConstraint(condition=models.Q(direction__in=[1, -1]), name="byproduct_movement_direction"),
            models.CheckConstraint(
                condition=~models.Q(kind="reversal") | models.Q(reverses__isnull=False),
                name="byproduct_movement_reversal_target",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind="sale") | models.Q(sale__isnull=False), name="byproduct_movement_sale_target"
            ),
        ]
        indexes = [models.Index(fields=["product", "occurred_at"], name="byproduct_movement_product")]

    def __str__(self) -> str:
        return f"{self.product_id} {self.kind} {self.units * self.direction}"


# --- wave H, WH-R: the counter sale with the cash register (docs/specs/parere-ondata-h.md §5,
# migration 0129) ---------------------------------------------------------------------------------


class RetailSale(models.Model):
    """A sale at the counter (WH-R, §5.2 point 2; services.retail), in two phases: a ``draft`` books
    the stock of its lines under the lots' lock until ``expires_at`` (``finished_goods.available``
    leaves it out for every other exit); the confirmation records the commercial document of the
    cash register (``fiscal_document``, ``rt.record`` with ``retail_sale_id``), writes the
    ``retail_sale`` movements and its by-product sale, and dates the sale (``sold_on``, the day of the
    document). A sale confirmed without the document (``rt_document_pending``, "emesso dopo") opens
    ``RETAIL_WITHOUT_RT_DOCUMENT`` until the document is recorded. ``total_amount`` is what the
    customer pays, VAT included (Σ the lines' ``amount_gross``); the split is what was collected
    (cash, electronic through the POS, not collected) and adds up to it. ``customer``: null for an
    anonymous sale, required only for an invoice (``invoice_requested``). Never deleted: a draft is
    ``cancelled``, a confirmed sale ``voided`` (its movements reversed, the RT void in
    ``void_document``) or returned (``RetailReturn``). ``idempotency_key``: the key of a future
    driver that issues the document itself (``RtAdapter.issue``). No personal data."""

    STATUS_DRAFT = "draft"
    STATUS_CONFIRMED = "confirmed"
    STATUS_CANCELLED = "cancelled"
    STATUS_VOIDED = "voided"
    STATUS_CHOICES = [(STATUS_DRAFT, "Draft"), (STATUS_CONFIRMED, "Confirmed"), (STATUS_CANCELLED, "Cancelled"),
                      (STATUS_VOIDED, "Voided")]

    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_DRAFT, db_default=STATUS_DRAFT)
    sold_on = models.DateField(null=True, blank=True)
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="retail_sales")
    invoice_requested = models.BooleanField(default=False, db_default=False)
    total_amount = models.DecimalField(max_digits=10, decimal_places=2)
    amount_cash = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"), db_default=Decimal("0.00"))
    amount_electronic = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"), db_default=Decimal("0.00"))
    amount_not_collected = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"),
                                               db_default=Decimal("0.00"))
    fiscal_document = models.ForeignKey(
        FiscalDocument, on_delete=models.PROTECT, null=True, blank=True, related_name="retail_sales"
    )
    rt_document_pending = models.BooleanField(default=False, db_default=False)
    void_document = models.ForeignKey(
        FiscalDocument, on_delete=models.PROTECT, null=True, blank=True, related_name="retail_voids"
    )
    idempotency_key = models.UUIDField(default=uuid.uuid4, unique=True)
    # the warnings the operator confirmed at the draft (codes only)
    acknowledged = models.JSONField(default=list, db_default=[], blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    notes = models.CharField(max_length=300, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())
    confirmed_at = models.DateTimeField(null=True, blank=True)
    confirmed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    cancelled_at = models.DateTimeField(null=True, blank=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=["draft", "confirmed", "cancelled", "voided"]),
                                   name="retail_sale_status"),
            models.CheckConstraint(condition=models.Q(total_amount__gt=0), name="retail_sale_total_positive"),
            models.CheckConstraint(
                condition=models.Q(amount_cash__gte=0, amount_electronic__gte=0, amount_not_collected__gte=0),
                name="retail_sale_split_not_negative",
            ),
            models.CheckConstraint(
                condition=models.Q(total_amount=models.F("amount_cash") + models.F("amount_electronic")
                                   + models.F("amount_not_collected")),
                name="retail_sale_split_sum",
            ),
            # a sale is dated and confirmed from its confirmation on (a void keeps them)
            models.CheckConstraint(
                condition=models.Q(status__in=["draft", "cancelled"])
                | models.Q(sold_on__isnull=False, confirmed_at__isnull=False),
                name="retail_sale_confirmed_fields",
            ),
            models.CheckConstraint(condition=~models.Q(status="voided") | models.Q(voided_at__isnull=False),
                                   name="retail_sale_voided_at"),
            # an invoice is the customer's
            models.CheckConstraint(condition=models.Q(invoice_requested=False) | models.Q(customer__isnull=False),
                                   name="retail_sale_invoice_customer"),
            # a document to be issued is a sale without its document
            models.CheckConstraint(condition=models.Q(rt_document_pending=False) | models.Q(fiscal_document__isnull=True),
                                   name="retail_sale_pending_without_document"),
        ]
        indexes = [models.Index(fields=["status", "sold_on"], name="retail_sale_status_day")]

    def __str__(self) -> str:
        return f"Vendita al banco {self.id} ({self.status} {self.total_amount})"


class RetailSaleLine(models.Model):
    """A line of a counter sale: an article of the finished product from a lot of the mill
    (``finished_product``: article, lot and the article's format, ``liters`` = units × capacity) or a
    by-product (``byproduct``: its own ``ByProductSale`` is written at the confirmation,
    ``ByProductSale.retail_sale``). The price is frozen at the draft from the price list item
    (``unit_price`` in the list's terms, ``vat_included``), with its explicit ``vat_rate`` and the
    ``amount_gross`` the customer pays. ``s0_period``: the period of its S0 (``aaaa-Wss``,
    ``aaaammgg`` or ``sale-<id>``, the policy ``retail_s0_period`` at the confirmation; services/sian
    ``retail:<run id>:<period>``)."""

    KIND_FINISHED_PRODUCT = "finished_product"
    KIND_BYPRODUCT = "byproduct"
    KIND_CHOICES = [(KIND_FINISHED_PRODUCT, "Finished product"), (KIND_BYPRODUCT, "By-product")]

    sale = models.ForeignKey(RetailSale, on_delete=models.CASCADE, related_name="lines")
    kind = models.CharField(max_length=16, choices=KIND_CHOICES)
    article = models.ForeignKey("ProductArticle", on_delete=models.PROTECT, null=True, blank=True, related_name="retail_lines")
    run = models.ForeignKey("BottlingRun", on_delete=models.PROTECT, null=True, blank=True, related_name="retail_lines")
    format = models.ForeignKey("PackagingFormat", on_delete=models.PROTECT, null=True, blank=True, related_name="retail_lines")
    byproduct = models.ForeignKey(ByProduct, on_delete=models.PROTECT, null=True, blank=True, related_name="retail_lines")
    units = models.PositiveIntegerField()
    liters = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    unit_price = models.DecimalField(max_digits=10, decimal_places=4)
    vat_rate = models.DecimalField(max_digits=5, decimal_places=2)
    vat_included = models.BooleanField()
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    amount_gross = models.DecimalField(max_digits=10, decimal_places=2)
    price_list_item = models.ForeignKey(PriceListItem, on_delete=models.PROTECT, null=True, blank=True,
                                        related_name="retail_lines")
    s0_period = models.CharField(max_length=16, blank=True, default="", db_default="")

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(units__gt=0), name="retail_sale_line_units_positive"),
            models.CheckConstraint(condition=models.Q(vat_rate__gte=0, vat_rate__lte=100), name="retail_sale_line_vat_rate_range"),
            models.CheckConstraint(condition=models.Q(amount_gross__gte=models.F("amount")),
                                   name="retail_sale_line_gross_not_below_amount"),
            models.CheckConstraint(
                condition=models.Q(kind="finished_product", article__isnull=False, run__isnull=False, format__isnull=False,
                                   liters__isnull=False, byproduct__isnull=True)
                | models.Q(kind="byproduct", byproduct__isnull=False, article__isnull=True, run__isnull=True,
                           format__isnull=True),
                name="retail_sale_line_kind_fields",
            ),
            models.UniqueConstraint(fields=["sale", "run", "format"], condition=models.Q(kind="finished_product"),
                                    name="uq_retail_sale_line_lot_format"),
            models.UniqueConstraint(fields=["sale", "byproduct"], condition=models.Q(kind="byproduct"),
                                    name="uq_retail_sale_line_byproduct"),
        ]
        indexes = [models.Index(fields=["run", "s0_period"], name="retail_sale_line_run_period")]


class RetailReturn(models.Model):
    """A return of a confirmed counter sale by the consumer (§5.2 point 6): the RT's return document
    (``fiscal_document``, ``rt_document_kind=return`` naming the sale's document), its lines with the
    units given back and the ``return`` movements (C8, in quarantine unless ``restocked`` by the policy
    ``retail_return_restock``)."""

    sale = models.ForeignKey(RetailSale, on_delete=models.PROTECT, related_name="returns")
    fiscal_document = models.OneToOneField(FiscalDocument, on_delete=models.PROTECT, related_name="retail_return")
    returned_on = models.DateField()
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    restocked = models.BooleanField(default=False, db_default=False)
    reason = models.CharField(max_length=200)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [models.CheckConstraint(condition=models.Q(amount__gt=0), name="retail_return_amount_positive")]


class RetailReturnLine(models.Model):
    """The units of a sale's line given back, their refund and their ``return`` movement."""

    retail_return = models.ForeignKey(RetailReturn, on_delete=models.CASCADE, related_name="lines")
    sale_line = models.ForeignKey(RetailSaleLine, on_delete=models.PROTECT, related_name="return_lines")
    units = models.PositiveIntegerField()
    amount_gross = models.DecimalField(max_digits=10, decimal_places=2)
    movement = models.OneToOneField("FinishedGoodsMovement", on_delete=models.PROTECT, null=True, blank=True,
                                    related_name="retail_return_line")

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(units__gt=0), name="retail_return_line_units_positive"),
            models.CheckConstraint(condition=models.Q(amount_gross__gt=0), name="retail_return_line_amount_positive"),
        ]


class RtDailyClose(models.Model):
    """The daily close ("chiusura Z") of a cash register (§5.2 point 8): with the ``manual`` adapter the
    operator copies its totals. ``z_number`` is the close's progressive (the ``zzzz`` of the day's
    document numbers). services.retail compares it with the RT documents of that register and day
    (sales less voids and returns): a difference opens ``RT_DAILY_TOTAL_MISMATCH`` (a warning). One
    close per register and day; a mistake is voided with a reason and entered again."""

    closed_on = models.DateField()
    rt_serial = models.CharField(max_length=20)
    z_number = models.CharField(max_length=4)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    amount_cash = models.DecimalField(max_digits=12, decimal_places=2)
    amount_electronic = models.DecimalField(max_digits=12, decimal_places=2)
    amount_not_collected = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"),
                                               db_default=Decimal("0.00"))
    notes = models.CharField(max_length=300, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=200, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-closed_on", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["rt_serial", "closed_on"], condition=models.Q(voided_at__isnull=True),
                                    name="uq_rt_daily_close_active"),
            models.CheckConstraint(
                condition=models.Q(total_amount__gte=0, amount_cash__gte=0, amount_electronic__gte=0, amount_not_collected__gte=0),
                name="rt_daily_close_amounts_not_negative",
            ),
            models.CheckConstraint(
                condition=models.Q(total_amount=models.F("amount_cash") + models.F("amount_electronic")
                                   + models.F("amount_not_collected")),
                name="rt_daily_close_split_sum",
            ),
        ]

    def __str__(self) -> str:
        return f"Chiusura {self.rt_serial} {self.z_number} del {self.closed_on}"


# --- wave G, G0: the processing lines and the protected archive (docs/specs/parere-ondata-g.md §0,
# migration 0088) ----------------------------------------------------------------------------------


class ProcessingLine(models.Model):
    """A processing line of the mill (wave G, G0-2). Its extraction system decides which "a freddo"
    mention a milling may carry (Reg. UE 2022/2104 art. 10: ``press`` → "prima spremitura a freddo",
    lett. a; a centrifuge or the percolation → "estratto a freddo", lett. b; never both) and the
    spreading limit of its vegetation water (L. 574/1996 art. 2, traditional or continuous plant:
    WG-S). ``""``: not said yet; the line seeded by migration 0089 waits for the owner, and gives
    no "a freddo" flag. ``vegetation_water_m3_per_t`` and ``wet_pomace_kg_per_kg`` override the
    estimates by system (services.pomace, §2.3); ``capacity_t_per_8h`` is the potential the
    spreading notice asks for. A line in use is deactivated, never deleted (PROTECT from the
    millings and the readings). ``plant_changed_at``: when the line was created or its extraction
    system or capacity changed through services.quality_cold (fix round of wave G, Q-8: the notes or
    the name are no variation of the plant); after the cold declaration it makes it outdated
    (``cold_declaration_outdated``, WG-Q). Null: never changed since this field (the seeded line)."""

    SYSTEM_UNSET = ""
    SYSTEM_PRESS = "press"
    SYSTEM_CENTRIFUGE_2PH = "centrifuge_2ph"
    SYSTEM_CENTRIFUGE_3PH = "centrifuge_3ph"
    SYSTEM_CENTRIFUGE_2_5PH = "centrifuge_2_5ph"
    SYSTEM_PERCOLATION = "percolation"
    SYSTEM_CHOICES = [
        (SYSTEM_UNSET, "Not set"),
        (SYSTEM_PRESS, "Hydraulic press"),
        (SYSTEM_CENTRIFUGE_2PH, "Two-phase centrifuge"),
        (SYSTEM_CENTRIFUGE_3PH, "Three-phase centrifuge"),
        (SYSTEM_CENTRIFUGE_2_5PH, "Two-and-a-half-phase centrifuge"),
        (SYSTEM_PERCOLATION, "Percolation"),
    ]
    # Reg. UE 2022/2104 art. 10 lett. a) and b)
    FIRST_COLD_PRESSING_SYSTEMS = (SYSTEM_PRESS,)
    COLD_EXTRACTION_SYSTEMS = (SYSTEM_CENTRIFUGE_2PH, SYSTEM_CENTRIFUGE_3PH, SYSTEM_CENTRIFUGE_2_5PH, SYSTEM_PERCOLATION)

    code = models.CharField(max_length=16, unique=True)
    name = models.CharField(max_length=80)
    extraction_system = models.CharField(max_length=20, choices=SYSTEM_CHOICES, blank=True, default="", db_default="")
    is_active = models.BooleanField(default=True, db_default=True)
    capacity_t_per_8h = models.DecimalField(max_digits=7, decimal_places=2, null=True, blank=True)
    vegetation_water_m3_per_t = models.DecimalField(max_digits=5, decimal_places=3, null=True, blank=True)
    wet_pomace_kg_per_kg = models.DecimalField(max_digits=4, decimal_places=3, null=True, blank=True)
    notes = models.TextField(blank=True, default="", db_default="")
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())
    updated_at = models.DateTimeField(auto_now=True)
    plant_changed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["code"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(capacity_t_per_8h__isnull=True) | models.Q(capacity_t_per_8h__gt=0),
                name="processing_line_capacity_positive",
            ),
            models.CheckConstraint(
                condition=models.Q(vegetation_water_m3_per_t__isnull=True) | models.Q(vegetation_water_m3_per_t__gte=0),
                name="processing_line_water_ratio_not_negative",
            ),
            models.CheckConstraint(
                condition=models.Q(wet_pomace_kg_per_kg__isnull=True)
                | models.Q(wet_pomace_kg_per_kg__gte=0, wet_pomace_kg_per_kg__lte=1),
                name="processing_line_pomace_ratio_range",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"

    @classmethod
    def for_batch(cls, batch):
        """The line of ``batch``: its own, else the only active line of the mill, else None."""
        if batch is not None and batch.line_id is not None:
            return batch.line
        active = list(cls.objects.filter(is_active=True).order_by("id")[:2])
        return active[0] if len(active) == 1 else None


class ProtectedFile(models.Model):
    """A file that may hold personal data, kept in the database (wave G, G0-8): quality
    certificates, FatturaPA XML and SdI receipts, technical reports of the spreading, FIR,
    inventory reports, HACCP attachments. Like ``SianSubmission.content`` it never lives under
    MEDIA_ROOT (served without authentication). Written only by ``services.archive.store``
    (which computes ``sha256`` and ``size_bytes``), immutable, served only by
    ``services.archive.response`` (STAFF, ``Cache-Control: no-store``); PROTECT from the rows
    that cite it. The filename may hold a name: never in the audit, in events or in exports."""

    KIND_QUALITY_CERTIFICATE = "quality_certificate"
    KIND_EINVOICE_XML = "einvoice_xml"
    KIND_SDI_RECEIPT = "sdi_receipt"
    KIND_TECHNICAL_REPORT = "technical_report"
    KIND_FIR = "fir"
    KIND_INVENTORY_REPORT = "inventory_report"
    KIND_HACCP_ATTACHMENT = "haccp_attachment"
    KIND_COMPLIANCE_DOCUMENT = "compliance_document"
    # wave H (H0-9): signed purchase contracts (WH-P), members' applications and resolutions (WH-C), the
    # suppliers' invoices and documents (WH-P): all with personal data
    KIND_CONTRACT = "contract"
    KIND_MEMBER_DOCUMENT = "member_document"
    KIND_PURCHASE_DOCUMENT = "purchase_document"
    # domain fix of wave H (A-4): an image printed on a label (the EU organic logo, Reg. UE 2018/848 art. 33)
    KIND_LABEL_ASSET = "label_asset"
    KIND_OTHER = "other"
    KIND_CHOICES = [
        (KIND_QUALITY_CERTIFICATE, "Quality certificate"),
        (KIND_EINVOICE_XML, "E-invoice XML"),
        (KIND_SDI_RECEIPT, "SdI receipt"),
        (KIND_TECHNICAL_REPORT, "Technical report"),
        (KIND_FIR, "Waste identification form"),
        (KIND_INVENTORY_REPORT, "Inventory report"),
        (KIND_HACCP_ATTACHMENT, "HACCP attachment"),
        (KIND_COMPLIANCE_DOCUMENT, "Compliance document"),
        (KIND_CONTRACT, "Signed contract"),
        (KIND_MEMBER_DOCUMENT, "Member document"),
        (KIND_PURCHASE_DOCUMENT, "Purchase document"),
        (KIND_LABEL_ASSET, "Label image"),
        (KIND_OTHER, "Other"),
    ]

    kind = models.CharField(max_length=24, choices=KIND_CHOICES)
    content = models.BinaryField()
    filename = models.CharField(max_length=200)
    content_type = models.CharField(max_length=100)
    size_bytes = models.PositiveIntegerField()
    sha256 = models.CharField(max_length=64, db_index=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(size_bytes__gt=0), name="protected_file_not_empty"),
            models.CheckConstraint(condition=models.Q(sha256__regex=r"^[0-9a-f]{64}$"), name="protected_file_sha256"),
            models.CheckConstraint(condition=~models.Q(filename=""), name="protected_file_named"),
        ]

    def __str__(self) -> str:
        return f"File protetto {self.id} ({self.kind})"


# --- wave G, WG-Q: quality, analyses and the "a freddo" (§1.2-§1.3, migration 0088) ---------------


class Laboratory(models.Model):
    """A laboratory of the analyses (WG-Q, §1.2): its ISO/IEC 17025 accreditation (ACCREDIA in Italy),
    the accredited tests and the expiry. A laboratory not accredited does not block the self-control
    (to be verified with the ICQRF): the classification asks for a confirmation
    (``lab_accreditation_check``). Deactivated, never deleted when in use (PROTECT)."""

    name = models.CharField(max_length=120)
    accreditation_body = models.CharField(max_length=60, blank=True, default="", db_default="")
    accreditation_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    accredited_tests = models.TextField(blank=True, default="", db_default="")
    accreditation_expires_on = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True, db_default=True)
    notes = models.TextField(blank=True, default="", db_default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name", "id"]

    def __str__(self) -> str:
        return self.name


class TastingPanel(models.Model):
    """A tasting panel of the organoleptic assessment (WG-Q, §1.2; Reg. UE 2022/2105 art. 10: panels
    "recognised by the Member States", reviewed every year). ``recognition_ref``: the details of
    the recognition (the MASAF list of the recognised panels); ``review_due_on``: the date of the
    yearly review. Not recognised: a confirmation (``panel_recognition_check``)."""

    name = models.CharField(max_length=120)
    recognition_ref = models.CharField(max_length=120, blank=True, default="", db_default="")
    review_due_on = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True, db_default=True)
    notes = models.TextField(blank=True, default="", db_default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name", "id"]

    def __str__(self) -> str:
        return self.name


class OilSample(models.Model):
    """A sample of oil (WG-Q, §1.2, good practice modelled on Reg. UE 2022/2105 art. 8): its code,
    unique in the campaign (``numbering.allocate("sample:<campaign label>")``), when, of what (a tank
    and its owner, null = the mill; or a partita, its milling, a lot), the kg it represents (the
    stock at the sampling), where and how (default EN ISO 5555), the aliquots and seals, who took it,
    the laboratory and the shipping date, the purpose. An official control records where the
    aliquot left to the operator is kept (the counter-analysis, art. 11). Voided with a reason,
    never deleted while an analysis cites it. ``sampled_by_text`` may name a person (an inspector):
    never in the audit nor in events."""

    PURPOSE_CLASSIFICATION = "classification"
    PURPOSE_SELF_CONTROL = "self_control"
    PURPOSE_CUSTOMER_REQUEST = "customer_request"
    PURPOSE_OFFICIAL_CONTROL = "official_control"
    PURPOSE_CHOICES = [
        (PURPOSE_CLASSIFICATION, "Classification"),
        (PURPOSE_SELF_CONTROL, "Self-control"),
        (PURPOSE_CUSTOMER_REQUEST, "Customer request"),
        (PURPOSE_OFFICIAL_CONTROL, "Official control"),
    ]
    DEFAULT_METHOD = "EN ISO 5555"

    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="oil_samples")
    code = models.CharField(max_length=24)
    sampled_at = models.DateTimeField()
    tank = models.ForeignKey(StorageTank, on_delete=models.PROTECT, null=True, blank=True, related_name="oil_samples")
    owner = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="oil_samples")
    ticket = models.ForeignKey(QueueTicket, on_delete=models.PROTECT, null=True, blank=True, related_name="oil_samples")
    # SET_NULL: the queue deletes a batch without oil when its partita goes back to the queue; the
    # sample keeps the partita
    milling_batch = models.ForeignKey(
        MillingBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name="oil_samples"
    )
    bottling_run = models.ForeignKey(
        BottlingRun, on_delete=models.PROTECT, null=True, blank=True, related_name="oil_samples"
    )
    represented_kg = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    sampling_point = models.CharField(max_length=120, blank=True, default="", db_default="")
    method = models.CharField(max_length=60, default=DEFAULT_METHOD, db_default=DEFAULT_METHOD)
    aliquot_count = models.PositiveSmallIntegerField(default=1, db_default=1)
    seal_numbers = models.CharField(max_length=200, blank=True, default="", db_default="")
    sampled_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    sampled_by_text = models.CharField(max_length=120, blank=True, default="", db_default="")
    laboratory = models.ForeignKey(
        Laboratory, on_delete=models.PROTECT, null=True, blank=True, related_name="samples"
    )
    sent_to_lab_on = models.DateField(null=True, blank=True)
    purpose = models.CharField(max_length=20, choices=PURPOSE_CHOICES)
    operator_aliquot_location = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-sampled_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["campaign", "code"], name="uq_oil_sample_code_per_campaign"),
            models.CheckConstraint(
                condition=models.Q(tank__isnull=False) | models.Q(ticket__isnull=False) | models.Q(bottling_run__isnull=False),
                name="oil_sample_has_subject",
            ),
            # the owner of the oil in a tank; a milling names its partita
            models.CheckConstraint(condition=models.Q(owner__isnull=True) | models.Q(tank__isnull=False),
                                   name="oil_sample_owner_with_tank"),
            models.CheckConstraint(condition=models.Q(milling_batch__isnull=True) | models.Q(ticket__isnull=False),
                                   name="oil_sample_batch_with_ticket"),
            models.CheckConstraint(condition=models.Q(aliquot_count__gte=1), name="oil_sample_aliquots"),
            models.CheckConstraint(condition=models.Q(represented_kg__isnull=True) | models.Q(represented_kg__gt=0),
                                   name="oil_sample_represented_kg_positive"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="oil_sample_void_reason"),
        ]
        indexes = [models.Index(fields=["tank", "owner", "sampled_at"], name="oil_sample_tank_owner")]

    def __str__(self) -> str:
        return f"Campione {self.code}"


class OilAnalysis(models.Model):
    """The results of an analysis of a sample (WG-Q, §1.2): the parameters of Reg. UE 2022/2104
    annex I with the decimals of the limits (the comparison is with the rounded values of the test
    report, art. 9 par. 5 of 2022/2105), the category the laboratory declares and the one
    services.quality proposes (``proposed_category`` "" = not determinable, with the reasons, e.g.
    ``organoleptic_missing``, ``purity_out_of_range``), the certificate in the protected archive.
    Two analyses of the same sample may exist: the classification names the one it uses. Voided
    with a reason (``analysis_in_use`` while a classification stands on it), never deleted.

    ``k_ext`` is K268 or K270, which one in ``k_ext_wavelength``; ``extra_results`` holds the other
    parameters (table B, not verified) as ``{name: "value as text"}``."""

    K268 = "268"
    K270 = "270"
    K_WAVELENGTH_CHOICES = [("", "Not given"), (K268, "K268"), (K270, "K270")]

    sample = models.ForeignKey(OilSample, on_delete=models.PROTECT, related_name="analyses")
    laboratory = models.ForeignKey(
        Laboratory, on_delete=models.PROTECT, null=True, blank=True, related_name="analyses"
    )
    panel = models.ForeignKey(TastingPanel, on_delete=models.PROTECT, null=True, blank=True, related_name="analyses")
    report_number = models.CharField(max_length=40)
    report_date = models.DateField()
    received_on = models.DateField(null=True, blank=True)
    free_acidity = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)  # % oleic acid
    peroxide_value = models.DecimalField(max_digits=5, decimal_places=1, null=True, blank=True)  # meq O2/kg
    k232 = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    k_ext = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    k_ext_wavelength = models.CharField(max_length=3, choices=K_WAVELENGTH_CHOICES, blank=True, default="", db_default="")
    delta_k = models.DecimalField(max_digits=5, decimal_places=3, null=True, blank=True)
    median_defect = models.DecimalField(max_digits=3, decimal_places=1, null=True, blank=True)  # Md
    median_fruity = models.DecimalField(max_digits=3, decimal_places=1, null=True, blank=True)  # Mf
    ethyl_esters = models.DecimalField(max_digits=6, decimal_places=0, null=True, blank=True)  # FAEE, mg/kg
    waxes = models.DecimalField(max_digits=6, decimal_places=0, null=True, blank=True)  # C42+C44+C46, mg/kg
    # fix round of wave G (Q-6): the lampante's waxes limit is on C40+C42+C44+C46 (Reg. 2026/2358)
    waxes_c40_c46 = models.DecimalField(max_digits=6, decimal_places=0, null=True, blank=True)  # mg/kg
    polyphenols = models.DecimalField(max_digits=6, decimal_places=0, null=True, blank=True)  # mg/kg, no legal limit
    extra_results = models.JSONField(default=dict, db_default={}, blank=True)
    lab_category = models.CharField(max_length=16, blank=True, default="", db_default="")  # oil_categories
    proposed_category = models.CharField(max_length=16, blank=True, default="", db_default="")
    proposal_reasons = models.JSONField(default=list, db_default=[], blank=True)
    certificate = models.ForeignKey(
        ProtectedFile, on_delete=models.PROTECT, null=True, blank=True, related_name="oil_analyses"
    )
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-report_date", "-id"]
        constraints = [
            *(
                models.CheckConstraint(
                    condition=models.Q(**{f"{field}__isnull": True}) | models.Q(**{f"{field}__gte": 0}),
                    name=f"oil_analysis_{field}_not_negative",
                )
                for field in (
                    "free_acidity", "peroxide_value", "k232", "k_ext", "median_defect", "median_fruity",
                    "ethyl_esters", "waxes", "waxes_c40_c46", "polyphenols",
                )
            ),
            # K268 or K270: which one, when given
            models.CheckConstraint(
                condition=(models.Q(k_ext__isnull=True) & models.Q(k_ext_wavelength=""))
                | (models.Q(k_ext__isnull=False) & ~models.Q(k_ext_wavelength="")),
                name="oil_analysis_k_ext_wavelength",
            ),
            # the panel's medians are 0-10 (COI/T.20/Doc. 15)
            models.CheckConstraint(
                condition=(models.Q(median_defect__isnull=True) | models.Q(median_defect__lte=10))
                & (models.Q(median_fruity__isnull=True) | models.Q(median_fruity__lte=10)),
                name="oil_analysis_medians_range",
            ),
            models.CheckConstraint(condition=models.Q(free_acidity__isnull=True) | models.Q(free_acidity__lte=100),
                                   name="oil_analysis_free_acidity_range"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="oil_analysis_void_reason"),
        ]
        indexes = [models.Index(fields=["sample", "report_date"], name="oil_analysis_sample_date")]

    def __str__(self) -> str:
        return f"Analisi {self.report_number} del {self.report_date}"


class OilQualityLimit(models.Model):
    """A limit of a parameter for a category (WG-Q, §1.2; Reg. UE 2022/2104 annex I, table A), with
    its validity and source, seeded by migration 0089: the value in force on a day is the row with
    the latest ``valid_from`` not after it. ``comparison``: how the analysis' value meets it
    (``lte``: at most, ``gt``: above, ``eq``: equal; EVO Md = 0.0), at ``decimals`` decimals.
    ``verified`` False for what a domain review could not read: a warning, never a block. The waxes
    (purity) never decide either. Only the superuser changes them."""

    PARAMETER_CHOICES = [
        ("free_acidity", "Free acidity (% oleic acid)"),
        ("peroxide_value", "Peroxide value (meq O2/kg)"),
        ("k232", "K232"),
        ("k_ext", "K268 or K270"),
        ("delta_k", "Delta K"),
        ("median_defect", "Median of the defect (Md)"),
        ("median_fruity", "Median of the fruity attribute (Mf)"),
        ("ethyl_esters", "Fatty acid ethyl esters (mg/kg)"),
        ("waxes", "Waxes C42+C44+C46 (mg/kg)"),
        ("waxes_c40_c46", "Waxes C40+C42+C44+C46 (mg/kg)"),
    ]
    CATEGORY_CHOICES = [("evo", "Extra virgin"), ("virgin", "Virgin"), ("lampante", "Lampante")]
    COMPARE_LTE = "lte"
    COMPARE_LT = "lt"
    COMPARE_GT = "gt"
    COMPARE_GTE = "gte"
    COMPARE_EQ = "eq"
    COMPARISON_CHOICES = [
        (COMPARE_LTE, "At most"), (COMPARE_LT, "Below"), (COMPARE_GT, "Above"), (COMPARE_GTE, "At least"), (COMPARE_EQ, "Equal"),
    ]

    parameter = models.CharField(max_length=20, choices=PARAMETER_CHOICES)
    category = models.CharField(max_length=16, choices=CATEGORY_CHOICES)
    comparison = models.CharField(max_length=3, choices=COMPARISON_CHOICES)
    value = models.DecimalField(max_digits=8, decimal_places=3)
    decimals = models.PositiveSmallIntegerField()
    valid_from = models.DateField()
    valid_to = models.DateField(null=True, blank=True)
    verified = models.BooleanField(default=False, db_default=False)
    source = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")

    class Meta:
        ordering = ["parameter", "category", "-valid_from"]
        constraints = [
            models.UniqueConstraint(fields=["parameter", "category", "valid_from"], name="uq_oil_quality_limit_version"),
            models.CheckConstraint(
                condition=models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from")),
                name="oil_quality_limit_valid_to_after_from",
            ),
            models.CheckConstraint(condition=models.Q(decimals__lte=3), name="oil_quality_limit_decimals"),
        ]

    def __str__(self) -> str:
        return f"{self.parameter} {self.category} {self.comparison} {self.value} ({self.valid_from})"


class MillingTemperatureReading(models.Model):
    """A temperature reading of a milling (WG-Q owns it, WG-H reads it; §1.2): the line and the
    milling (the batch running on the line at the instant; SET_NULL because the queue deletes a
    batch without oil, the reading keeps its line and instant), the point, the instant, the
    degrees (one decimal; outside −5…60 °C it is a typing error, ``invalid_value``), the source
    (by hand, a probe with ``Authorization: Device`` like the scale, a CSV import) and the probe.
    ``(source, source_ref)`` identifies a reading at its producer: a second ingest of the same pair
    is a duplicate. Immutable: a mistake is voided with a reason, and the "a freddo" eligibility of
    its milling recomputed."""

    POINT_MALAXER_PASTE = "malaxer_paste"
    POINT_DECANTER_INLET = "decanter_inlet"
    POINT_PRESS = "press"
    POINT_PROCESS_WATER = "process_water"
    POINT_CHOICES = [
        (POINT_MALAXER_PASTE, "Paste in the malaxer"),
        (POINT_DECANTER_INLET, "Decanter inlet"),
        (POINT_PRESS, "Press"),
        (POINT_PROCESS_WATER, "Process water"),
    ]
    SOURCE_MANUAL = "manual"
    SOURCE_DEVICE = "device"
    SOURCE_IMPORT = "import"
    SOURCE_CHOICES = [(SOURCE_MANUAL, "By hand"), (SOURCE_DEVICE, "Probe"), (SOURCE_IMPORT, "Import")]
    MIN_CELSIUS = Decimal("-5.0")
    MAX_CELSIUS = Decimal("60.0")

    line = models.ForeignKey(ProcessingLine, on_delete=models.PROTECT, related_name="temperature_readings")
    milling_batch = models.ForeignKey(
        MillingBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name="temperature_readings"
    )
    point = models.CharField(max_length=16, choices=POINT_CHOICES)
    measured_at = models.DateTimeField()
    celsius = models.DecimalField(max_digits=4, decimal_places=1)
    source = models.CharField(max_length=8, choices=SOURCE_CHOICES)
    source_ref = models.CharField(max_length=120, blank=True, default="", db_default="")
    probe_ref = models.CharField(max_length=60, blank=True, default="", db_default="")
    recorded_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-measured_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(celsius__gte=Decimal("-5.0"), celsius__lte=Decimal("60.0")),
                                   name="temperature_reading_range"),
            models.UniqueConstraint(fields=["source", "source_ref"], condition=~models.Q(source_ref=""),
                                    name="uq_temperature_reading_source_ref"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="temperature_reading_void_reason"),
        ]
        indexes = [
            models.Index(fields=["milling_batch", "measured_at"], name="temperature_reading_batch"),
            models.Index(fields=["line", "measured_at"], name="temperature_reading_line"),
        ]

    def __str__(self) -> str:
        return f"{self.line_id} {self.point} {self.celsius} °C ({self.measured_at})"


# --- wave G, WG-S: pomace, vegetation water and their spreading (§2.2-§2.4, migration 0090) ---------

SPREADING_MATERIAL_VEGETATION_WATER = "vegetation_water"
SPREADING_MATERIAL_WET_POMACE = "wet_pomace"
SPREADING_MATERIAL_CHOICES = [
    (SPREADING_MATERIAL_VEGETATION_WATER, "Vegetation water"),
    (SPREADING_MATERIAL_WET_POMACE, "Wet pomace"),
]
EER_CODE_VALIDATOR = RegexValidator(regex=r"^\d{6}\*?$", message="Codice EER: 6 cifre, con l'asterisco se pericoloso.")


class PomaceInventory(models.Model):
    """A count of the pomace actually there against the theoretical stock of the SIAN register
    (WG-S, §2.2): the difference is a ``loss`` (G6) or a ``surplus`` (G7) PomaceMovement naming
    it, whose draft is ``pomace_inventory:<id>``; the report (verbale) in the protected archive.
    Voided with a reason, never deleted."""

    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="pomace_inventories")
    counted_on = models.DateField()
    theoretical_kg = models.DecimalField(max_digits=10, decimal_places=2)
    physical_kg = models.DecimalField(max_digits=10, decimal_places=2)
    report_file = models.ForeignKey(
        ProtectedFile, on_delete=models.PROTECT, null=True, blank=True, related_name="pomace_inventories"
    )
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-counted_on", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(physical_kg__gte=0), name="pomace_inventory_physical_not_negative"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="pomace_inventory_void_reason"),
        ]

    def __str__(self) -> str:
        return f"Inventario sansa {self.id} del {self.counted_on}"


class PomaceMovement(models.Model):
    """A movement of the virgin olive pomace (WG-S, §2.2), in kg with 2 decimals (the SIAN unit,
    guida v6 §9.5.3 p. 99). ``theoretical_production``: at the completion of a milling,
    olives_kg × ``sian_pomace_percent`` / 100, an internal movement with **no** SIAN line (G1 and G2
    are not for the production, p. 74); ``exit``: to a ``destination``, its draft ``pomace:<id>``
    (G3, G4, G5, G9; TG* for the customer's pomace, question Q-ICQRF-6); ``customer_return``: the
    pomace the customer keeps; ``loss``/``surplus``: the difference of a PomaceInventory (G6/G7);
    ``opening_balance``; ``reversal``. Immutable: a mistake is reversed (``reverses``).

    ``owner`` null = the mill's pomace. An exit names its counterparty (a Customer with VAT number,
    CUAA and SIAN subject code), the exit weighing, the DDT and the fiscal document as they come; a
    ``waste`` exit its EER code and FIR (``fir_required``; D.Lgs. 152/2006, to be verified). The
    counterparty and the carrier are personal data: never in the audit nor in events."""

    KIND_THEORETICAL_PRODUCTION = "theoretical_production"
    KIND_EXIT = "exit"
    KIND_CUSTOMER_RETURN = "customer_return"
    KIND_LOSS = "loss"
    KIND_SURPLUS = "surplus"
    KIND_OPENING_BALANCE = "opening_balance"
    KIND_REVERSAL = "reversal"
    KIND_CHOICES = [
        (KIND_THEORETICAL_PRODUCTION, "Theoretical production"),
        (KIND_EXIT, "Exit"),
        (KIND_CUSTOMER_RETURN, "Kept by the customer"),
        (KIND_LOSS, "Loss (inventory)"),
        (KIND_SURPLUS, "Surplus (inventory)"),
        (KIND_OPENING_BALANCE, "Opening balance"),
        (KIND_REVERSAL, "Reversal"),
    ]
    # the destinations of an exit and their codes for the mill's pomace (§2.2, all verified=False)
    DESTINATION_POMACE_PLANT = "pomace_plant"  # G3: a pomace extraction plant or another Italian company
    DESTINATION_FOREIGN_COMPANY = "foreign_company"  # G4
    DESTINATION_OWN_ESTABLISHMENT = "own_establishment"  # G5
    DESTINATION_BIOGAS_THIRD_PARTY = "biogas_third_party"  # G3, never G9 (p. 74)
    DESTINATION_OWN_REUSE = "own_reuse"  # G9: energy, compost or spreading in the mill's own company
    DESTINATION_SPREADING_THIRD_PARTY = "spreading_third_party"  # G3 (Q-ICQRF-7)
    DESTINATION_WASTE = "waste"  # the code is question Q-ICQRF-8
    DESTINATION_CHOICES = [
        ("", "Not an exit"),
        (DESTINATION_POMACE_PLANT, "Pomace plant or other Italian company"),
        (DESTINATION_FOREIGN_COMPANY, "Foreign company"),
        (DESTINATION_OWN_ESTABLISHMENT, "Another establishment of the mill"),
        (DESTINATION_BIOGAS_THIRD_PARTY, "Biogas or compost of another company"),
        (DESTINATION_OWN_REUSE, "Energy, compost or spreading in the mill's company"),
        (DESTINATION_SPREADING_THIRD_PARTY, "Spreading on third-party land"),
        (DESTINATION_WASTE, "Waste (disposal or authorised recovery)"),
    ]
    DIRECTION_IN = 1
    DIRECTION_OUT = -1
    DIRECTION_CHOICES = [(DIRECTION_IN, "In"), (DIRECTION_OUT, "Out")]

    kind = models.CharField(max_length=24, choices=KIND_CHOICES)
    direction = models.SmallIntegerField(choices=DIRECTION_CHOICES)
    kg = models.DecimalField(max_digits=10, decimal_places=2)
    occurred_at = models.DateTimeField()
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="pomace_movements")
    # SET_NULL: the queue deletes a batch without oil when its partita goes back to the queue
    milling_batch = models.ForeignKey(
        MillingBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name="pomace_movements"
    )
    ticket = models.ForeignKey(QueueTicket, on_delete=models.PROTECT, null=True, blank=True, related_name="pomace_movements")
    owner = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="pomace_movements")
    destination = models.CharField(max_length=24, choices=DESTINATION_CHOICES, blank=True, default="", db_default="")
    counterparty = models.ForeignKey(
        Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="pomace_received"
    )
    weighing = models.ForeignKey(Weighing, on_delete=models.PROTECT, null=True, blank=True, related_name="pomace_movements")
    delivery_note = models.ForeignKey(
        DeliveryNote, on_delete=models.PROTECT, null=True, blank=True, related_name="pomace_movements"
    )
    fiscal_document = models.ForeignKey(
        FiscalDocument, on_delete=models.PROTECT, null=True, blank=True, related_name="pomace_movements"
    )
    inventory = models.ForeignKey(
        PomaceInventory, on_delete=models.PROTECT, null=True, blank=True, related_name="movements"
    )
    eer_code = models.CharField(max_length=7, blank=True, default="", db_default="", validators=[EER_CODE_VALIDATOR])
    fir_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    fir_file = models.ForeignKey(ProtectedFile, on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    carrier_text = models.CharField(max_length=200, blank=True, default="", db_default="")
    # why the movement is recorded after its day (the SIAN term, guida v6 §7.3)
    delay_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    reverses = models.OneToOneField("self", on_delete=models.PROTECT, null=True, blank=True, related_name="reversed_by")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-occurred_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(kg__gt=0), name="pomace_movement_kg_positive"),
            models.CheckConstraint(condition=models.Q(direction__in=[1, -1]), name="pomace_movement_direction"),
            models.CheckConstraint(
                condition=~models.Q(kind__in=["theoretical_production", "surplus", "opening_balance"]) | models.Q(direction=1),
                name="pomace_movement_in_kinds",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind__in=["exit", "customer_return", "loss"]) | models.Q(direction=-1),
                name="pomace_movement_out_kinds",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind="reversal") | models.Q(reverses__isnull=False), name="pomace_movement_reversal_target"
            ),
            # an exit has its destination; nothing else has one
            models.CheckConstraint(
                condition=(models.Q(kind="exit") & ~models.Q(destination="")) | (~models.Q(kind="exit") & models.Q(destination="")),
                name="pomace_movement_exit_destination",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind="theoretical_production") | models.Q(ticket__isnull=False),
                name="pomace_movement_production_partita",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind__in=["loss", "surplus"]) | models.Q(inventory__isnull=False),
                name="pomace_movement_inventory_difference",
            ),
            models.CheckConstraint(
                condition=~models.Q(destination="waste") | (~models.Q(eer_code="") & ~models.Q(fir_number="")),
                name="pomace_movement_waste_fir",
            ),
        ]
        indexes = [
            models.Index(fields=["campaign", "occurred_at"], name="pomace_movement_campaign"),
            models.Index(fields=["owner", "occurred_at"], name="pomace_movement_owner"),
        ]

    def __str__(self) -> str:
        return f"Sansa {self.kind} {self.kg * self.direction} kg"


class VegetationWaterContainer(models.Model):
    """A container of the vegetation water (WG-S, §2.3; L. 574/1996 art. 6: silos, tanks or basins,
    with the storage notified to the mayor; the water stays at most 30 days): code, volume (m³,
    3 decimals), the comune (ISTAT), the details of the storage notice. ``is_default``: where a
    milling's water goes unless said otherwise (one at most). Deactivated, never deleted in use."""

    code = models.CharField(max_length=16, unique=True)
    name = models.CharField(max_length=80)
    volume_m3 = models.DecimalField(max_digits=10, decimal_places=3)
    comune_code = models.CharField(max_length=6, blank=True, default="", db_default="")
    location = models.CharField(max_length=200, blank=True, default="", db_default="")
    storage_notice_ref = models.CharField(max_length=60, blank=True, default="", db_default="")
    storage_notice_date = models.DateField(null=True, blank=True)
    is_default = models.BooleanField(default=False, db_default=False)
    is_active = models.BooleanField(default=True, db_default=True)
    notes = models.TextField(blank=True, default="", db_default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["code"]
        constraints = [
            models.CheckConstraint(condition=models.Q(volume_m3__gt=0), name="vegetation_water_container_volume_positive"),
            models.UniqueConstraint(fields=["is_default"], condition=models.Q(is_default=True),
                                    name="uq_vegetation_water_container_default"),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class VegetationWaterMovement(models.Model):
    """A movement of the vegetation water of a container (WG-S, §2.3), in m³ with 3 decimals.
    ``production``: of a milling, ``measured`` (a flow meter, the level of the basin), which prevails,
    or estimated (olives_kg / 1000 × the line's ratio, the Campania guide's defaults by system);
    ``spreading`` (its SpreadingEvent), ``waste_exit`` (EER, FIR, carrier, counterparty), the
    transfers (``pair``), ``loss``, ``opening_balance``, ``reversal``. The physical stock of a
    container never goes below zero (``stock_negative``, under the container's lock). Immutable."""

    KIND_PRODUCTION = "production"
    KIND_SPREADING = "spreading"
    KIND_WASTE_EXIT = "waste_exit"
    KIND_TRANSFER_OUT = "transfer_out"
    KIND_TRANSFER_IN = "transfer_in"
    KIND_LOSS = "loss"
    KIND_OPENING_BALANCE = "opening_balance"
    KIND_REVERSAL = "reversal"
    KIND_CHOICES = [
        (KIND_PRODUCTION, "Production"),
        (KIND_SPREADING, "Spreading"),
        (KIND_WASTE_EXIT, "Exit as waste"),
        (KIND_TRANSFER_OUT, "Transfer out"),
        (KIND_TRANSFER_IN, "Transfer in"),
        (KIND_LOSS, "Loss"),
        (KIND_OPENING_BALANCE, "Opening balance"),
        (KIND_REVERSAL, "Reversal"),
    ]
    DIRECTION_IN = 1
    DIRECTION_OUT = -1
    DIRECTION_CHOICES = [(DIRECTION_IN, "In"), (DIRECTION_OUT, "Out")]

    container = models.ForeignKey(VegetationWaterContainer, on_delete=models.PROTECT, related_name="movements")
    kind = models.CharField(max_length=16, choices=KIND_CHOICES)
    direction = models.SmallIntegerField(choices=DIRECTION_CHOICES)
    m3 = models.DecimalField(max_digits=10, decimal_places=3)
    measured = models.BooleanField(default=False, db_default=False)
    occurred_at = models.DateTimeField()
    campaign = models.ForeignKey(Campaign, on_delete=models.PROTECT, related_name="vegetation_water_movements")
    milling_batch = models.ForeignKey(
        MillingBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name="vegetation_water_movements"
    )
    ticket = models.ForeignKey(
        QueueTicket, on_delete=models.PROTECT, null=True, blank=True, related_name="vegetation_water_movements"
    )
    counterparty = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    eer_code = models.CharField(max_length=7, blank=True, default="", db_default="", validators=[EER_CODE_VALIDATOR])
    fir_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    fir_file = models.ForeignKey(ProtectedFile, on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    carrier_text = models.CharField(max_length=200, blank=True, default="", db_default="")
    transport_document = models.CharField(max_length=60, blank=True, default="", db_default="")
    pair = models.ForeignKey("self", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    reverses = models.OneToOneField("self", on_delete=models.PROTECT, null=True, blank=True, related_name="reversed_by")
    reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-occurred_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(m3__gt=0), name="vegetation_water_movement_m3_positive"),
            models.CheckConstraint(condition=models.Q(direction__in=[1, -1]), name="vegetation_water_movement_direction"),
            models.CheckConstraint(
                condition=~models.Q(kind__in=["production", "transfer_in", "opening_balance"]) | models.Q(direction=1),
                name="vegetation_water_movement_in_kinds",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind__in=["spreading", "waste_exit", "transfer_out", "loss"]) | models.Q(direction=-1),
                name="vegetation_water_movement_out_kinds",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind="reversal") | models.Q(reverses__isnull=False),
                name="vegetation_water_movement_reversal_target",
            ),
            models.CheckConstraint(
                condition=~models.Q(kind="waste_exit") | (~models.Q(eer_code="") & ~models.Q(fir_number="")),
                name="vegetation_water_movement_waste_fir",
            ),
        ]
        indexes = [models.Index(fields=["container", "occurred_at"], name="vegetation_water_container_day")]

    def __str__(self) -> str:
        return f"Acque {self.container_id} {self.kind} {self.m3 * self.direction} m³"


class SpreadingRuleSet(models.Model):
    """The spreading rules of a region, versioned (WG-S, §2.3; seeded by migration 0091): the
    limits in m³/ha/year of the vegetation water (traditional, continuous or mixed plant) and of
    the wet pomace (traditional, continuous), the days of notice before the spreading and of
    storage, the year (``rolling_365`` or ``fixed`` from a day and month), the source. A limit
    null is not defined: the spreading of that material from that plant is refused
    (``limit_missing``). A region's limit is never above the national one (L. 574/1996 art. 2, the
    RegulatoryThreshold rows ``SPREADING_AV_*``). The rules by land type, slope or nitrate zone
    are regional: they belong here, never in the code."""

    YEAR_ROLLING = "rolling_365"
    YEAR_FIXED = "fixed"
    YEAR_MODE_CHOICES = [(YEAR_ROLLING, "Any 365 days"), (YEAR_FIXED, "From a fixed day")]
    LIMIT_FIELDS = (
        "av_traditional_m3_ha", "av_continuous_m3_ha", "av_mixed_m3_ha", "wet_pomace_traditional_m3_ha",
        "wet_pomace_continuous_m3_ha",
    )

    region = models.CharField(max_length=32)
    name = models.CharField(max_length=120)
    valid_from = models.DateField()
    valid_to = models.DateField(null=True, blank=True)
    av_traditional_m3_ha = models.DecimalField(max_digits=8, decimal_places=3, null=True, blank=True)
    av_continuous_m3_ha = models.DecimalField(max_digits=8, decimal_places=3, null=True, blank=True)
    av_mixed_m3_ha = models.DecimalField(max_digits=8, decimal_places=3, null=True, blank=True)
    wet_pomace_traditional_m3_ha = models.DecimalField(max_digits=8, decimal_places=3, null=True, blank=True)
    wet_pomace_continuous_m3_ha = models.DecimalField(max_digits=8, decimal_places=3, null=True, blank=True)
    notice_lead_days = models.PositiveSmallIntegerField()
    storage_max_days = models.PositiveSmallIntegerField()
    year_mode = models.CharField(max_length=12, choices=YEAR_MODE_CHOICES)
    year_start_month = models.PositiveSmallIntegerField(null=True, blank=True)
    year_start_day = models.PositiveSmallIntegerField(null=True, blank=True)
    source_title = models.CharField(max_length=200, blank=True, default="", db_default="")
    source_url = models.URLField(max_length=500, blank=True, default="", db_default="")
    verified = models.BooleanField(default=False, db_default=False)
    notes = models.TextField(blank=True, default="", db_default="")

    class Meta:
        ordering = ["region", "-valid_from"]
        constraints = [
            models.UniqueConstraint(fields=["region", "valid_from"], name="uq_spreading_rule_set_version"),
            models.CheckConstraint(
                condition=models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from")),
                name="spreading_rule_set_valid_to_after_from",
            ),
            models.CheckConstraint(
                # isnull=False: a CHECK with NULL passes
                condition=(models.Q(year_mode="rolling_365", year_start_month__isnull=True, year_start_day__isnull=True))
                | models.Q(year_mode="fixed", year_start_month__isnull=False, year_start_day__isnull=False,
                           year_start_month__gte=1, year_start_month__lte=12, year_start_day__gte=1, year_start_day__lte=31),
                name="spreading_rule_set_year",
            ),
            *(
                models.CheckConstraint(condition=models.Q(**{f"{field}__isnull": True}) | models.Q(**{f"{field}__gt": 0}),
                                       name=f"spreading_rule_set_{field}_positive")
                for field in (
                    "av_traditional_m3_ha", "av_continuous_m3_ha", "av_mixed_m3_ha", "wet_pomace_traditional_m3_ha",
                    "wet_pomace_continuous_m3_ha",
                )
            ),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.valid_from})"


class SpreadingParcel(models.Model):
    """A plot where vegetation water or wet pomace may be spread (WG-S, §2.3): the cadastre (ISTAT
    comune, section, sheet, parcel), area and utilised agricultural area in ha (4 decimals), the
    holder (a Customer or a text: personal data, only for the STAFF, never in the audit) and the
    title, the exclusions of L. 574/1996 art. 5 (lett. a-e) with the date of the last check: an
    excluded plot takes no spreading (``parcel_excluded``)."""

    TENURE_OWNED = "owned"
    TENURE_RENTED = "rented"
    TENURE_LOAN = "loan"
    TENURE_OTHER = "other"
    TENURE_CHOICES = [
        ("", "Not said"), (TENURE_OWNED, "Owned"), (TENURE_RENTED, "Rented"), (TENURE_LOAN, "Free loan"), (TENURE_OTHER, "Other"),
    ]
    EXCLUSION_FIELDS = (
        "excluded_near_water_source", "excluded_near_inhabited_area", "excluded_vegetable_crops",
        "excluded_shallow_groundwater", "excluded_frozen_or_saturated",
    )

    comune_code = models.CharField(max_length=6)
    section = models.CharField(max_length=4, blank=True, default="", db_default="")
    sheet = models.CharField(max_length=10)
    parcel = models.CharField(max_length=20)
    area_ha = models.DecimalField(max_digits=8, decimal_places=4)
    utilized_area_ha = models.DecimalField(max_digits=8, decimal_places=4, null=True, blank=True)
    holder = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="spreading_parcels")
    holder_text = models.CharField(max_length=200, blank=True, default="", db_default="")
    tenure = models.CharField(max_length=8, choices=TENURE_CHOICES, blank=True, default="", db_default="")
    # L. 574/1996 art. 5: a) within 300 m of the protection areas of the water intakes; b) within
    # 200 m of the built-up areas; c) vegetable crops in place; d) groundwater that may meet the
    # percolating water, or within 10 m; e) frozen, snow-covered, saturated or flooded land
    excluded_near_water_source = models.BooleanField(default=False, db_default=False)
    excluded_near_inhabited_area = models.BooleanField(default=False, db_default=False)
    excluded_vegetable_crops = models.BooleanField(default=False, db_default=False)
    excluded_shallow_groundwater = models.BooleanField(default=False, db_default=False)
    excluded_frozen_or_saturated = models.BooleanField(default=False, db_default=False)
    exclusions_checked_on = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True, db_default=True)
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["comune_code", "sheet", "parcel", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(area_ha__gt=0), name="spreading_parcel_area_positive"),
            models.CheckConstraint(
                condition=models.Q(utilized_area_ha__isnull=True)
                | models.Q(utilized_area_ha__gt=0, utilized_area_ha__lte=models.F("area_ha")),
                name="spreading_parcel_utilized_area",
            ),
            models.UniqueConstraint(
                fields=["comune_code", "section", "sheet", "parcel"], condition=models.Q(is_active=True),
                name="uq_spreading_parcel_active",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.comune_code} fg. {self.sheet} p.lla {self.parcel}"

    @property
    def is_excluded(self) -> bool:
        return any(getattr(self, field) for field in self.EXCLUSION_FIELDS)


class SpreadingNotice(models.Model):
    """The notice of the spreading to the mayor of the comune where the plots are (WG-S, §2.3;
    L. 574/1996 art. 3: at least 30 days before, with a technical report), one per comune and
    spreading year: the recipient, the dates (sent, protocol number and date), the year and the
    period, the planned m³ per plot and material (SpreadingNoticePlot), the technical report
    (the kind of professional, the registration in the roll, the date, the file), the form (AV1 the
    first time with the report, then AVS, Campania guide) and the state."""

    FORM_AV1 = "AV1"
    FORM_AVS = "AVS"
    FORM_CHOICES = [(FORM_AV1, "AV1 (first notice, with the technical report)"), (FORM_AVS, "AVS (following notices)")]
    PROFESSIONAL_CHOICES = [
        ("", "Not said"),
        ("agronomist", "Agronomist"),
        ("agricultural_expert", "Agricultural expert (perito agrario)"),
        ("agrotechnician", "Agrotechnician"),
        ("geologist", "Geologist"),
    ]
    STATUS_DRAFT = "draft"
    STATUS_SENT = "sent"
    STATUS_WITHDRAWN = "withdrawn"
    STATUS_CHOICES = [(STATUS_DRAFT, "Draft"), (STATUS_SENT, "Sent"), (STATUS_WITHDRAWN, "Withdrawn")]

    comune_code = models.CharField(max_length=6)
    recipient = models.CharField(max_length=200)
    rule_set = models.ForeignKey(SpreadingRuleSet, on_delete=models.PROTECT, related_name="notices")
    year_start = models.DateField()
    period_from = models.DateField()
    period_to = models.DateField()
    form = models.CharField(max_length=3, choices=FORM_CHOICES)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_DRAFT, db_default=STATUS_DRAFT)
    sent_on = models.DateField(null=True, blank=True)
    protocol_number = models.CharField(max_length=40, blank=True, default="", db_default="")
    protocol_date = models.DateField(null=True, blank=True)
    professional_kind = models.CharField(max_length=20, choices=PROFESSIONAL_CHOICES, blank=True, default="", db_default="")
    professional_registration = models.CharField(max_length=80, blank=True, default="", db_default="")
    report_date = models.DateField(null=True, blank=True)
    report_file = models.ForeignKey(
        ProtectedFile, on_delete=models.PROTECT, null=True, blank=True, related_name="spreading_notices"
    )
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    withdrawn_at = models.DateTimeField(null=True, blank=True)
    withdrawn_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    withdraw_reason = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-year_start", "comune_code", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(period_to__gte=models.F("period_from")), name="spreading_notice_period"),
            models.CheckConstraint(condition=~models.Q(status="sent") | models.Q(sent_on__isnull=False),
                                   name="spreading_notice_sent_on"),
            models.CheckConstraint(condition=~models.Q(status="withdrawn") | models.Q(withdrawn_at__isnull=False),
                                   name="spreading_notice_withdrawn_at"),
        ]

    def __str__(self) -> str:
        return f"Comunicazione di spandimento {self.id} ({self.comune_code})"


class SpreadingOrdinance(models.Model):
    """An ordinance of the mayor of a comune on the spreading (WG-S fix round, S-5; L. 574/1996 art. 2
    c. 2: where there is an actual risk of harm to the waters, the soil, the subsoil or the other
    environmental resources, ascertained by the checks of art. 3 c. 2, the mayor may suspend the
    spreading or reduce the limit). In force from ``valid_from`` to ``valid_to`` (open: until
    revoked) on every plot of ``comune_code``: ``suspended`` refuses every spreading there
    (``spreading_suspended``), a reduced limit per material (m³/ha/year) lowers the rule set's
    (services.spreading.limit_for). Recorded by the office, revoked with a reason (a mistake, or
    the mayor revoking it), never deleted."""

    comune_code = models.CharField(max_length=6)
    reference = models.CharField(max_length=60)
    issued_on = models.DateField()
    valid_from = models.DateField()
    valid_to = models.DateField(null=True, blank=True)
    suspended = models.BooleanField(default=False, db_default=False)
    av_limit_m3_ha = models.DecimalField(max_digits=8, decimal_places=3, null=True, blank=True)
    wet_pomace_limit_m3_ha = models.DecimalField(max_digits=8, decimal_places=3, null=True, blank=True)
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    revoke_reason = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-valid_from", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from")),
                                   name="spreading_ordinance_valid_to_after_from"),
            models.CheckConstraint(
                condition=models.Q(suspended=True) | models.Q(av_limit_m3_ha__isnull=False)
                | models.Q(wet_pomace_limit_m3_ha__isnull=False),
                name="spreading_ordinance_effect",
            ),
            models.CheckConstraint(condition=models.Q(av_limit_m3_ha__isnull=True) | models.Q(av_limit_m3_ha__gt=0),
                                   name="spreading_ordinance_av_limit_positive"),
            models.CheckConstraint(
                condition=models.Q(wet_pomace_limit_m3_ha__isnull=True) | models.Q(wet_pomace_limit_m3_ha__gt=0),
                name="spreading_ordinance_wet_pomace_limit_positive",
            ),
            models.CheckConstraint(condition=models.Q(revoked_at__isnull=True) | ~models.Q(revoke_reason=""),
                                   name="spreading_ordinance_revoke_reason"),
        ]
        indexes = [models.Index(fields=["comune_code", "valid_from"], name="spreading_ordinance_comune")]

    def __str__(self) -> str:
        return f"Ordinanza {self.reference} ({self.comune_code})"


class SpreadingNoticePlot(models.Model):
    """A plot of a notice with the m³ planned for one material (3 decimals)."""

    notice = models.ForeignKey(SpreadingNotice, on_delete=models.CASCADE, related_name="plots")
    parcel = models.ForeignKey(SpreadingParcel, on_delete=models.PROTECT, related_name="notice_plots")
    material = models.CharField(max_length=16, choices=SPREADING_MATERIAL_CHOICES)
    planned_m3 = models.DecimalField(max_digits=10, decimal_places=3)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["notice", "parcel", "material"], name="uq_spreading_notice_plot"),
            models.CheckConstraint(condition=models.Q(planned_m3__gt=0), name="spreading_notice_plot_m3_positive"),
            models.CheckConstraint(condition=models.Q(material__in=["vegetation_water", "wet_pomace"]),
                                   name="spreading_notice_plot_material"),
        ]


class SpreadingEvent(models.Model):
    """A spreading done (WG-S, §2.3): the day, the plot, the notice, the material and its m³ (the
    sum in the year over the plot's ha never above the rule set's limit:
    ``spreading_limit_exceeded``), where it came from (the container and its ``spreading``
    movement, or the wet pomace's PomaceMovement), the transport document and plate, who did it
    (a person: never in the audit). The register is kept by default (whether a regional model is
    mandatory is to be verified); voided with a reason, never deleted."""

    spread_on = models.DateField()
    parcel = models.ForeignKey(SpreadingParcel, on_delete=models.PROTECT, related_name="spreading_events")
    notice = models.ForeignKey(SpreadingNotice, on_delete=models.PROTECT, related_name="events")
    material = models.CharField(max_length=16, choices=SPREADING_MATERIAL_CHOICES)
    m3 = models.DecimalField(max_digits=10, decimal_places=3)
    container = models.ForeignKey(
        VegetationWaterContainer, on_delete=models.PROTECT, null=True, blank=True, related_name="spreading_events"
    )
    water_movement = models.OneToOneField(
        VegetationWaterMovement, on_delete=models.PROTECT, null=True, blank=True, related_name="spreading_event"
    )
    # one live event per exit: a voided event keeps its exit, which a new event may take
    pomace_movement = models.ForeignKey(
        PomaceMovement, on_delete=models.PROTECT, null=True, blank=True, related_name="spreading_events"
    )
    transport_document = models.CharField(max_length=60, blank=True, default="", db_default="")
    vehicle_plate = models.CharField(max_length=16, blank=True, default="", db_default="")
    performed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    performed_by_text = models.CharField(max_length=120, blank=True, default="", db_default="")
    # L. 574/1996 art. 5 c) and e) are conditions of the day (WG-S fix round, S-4): whoever records
    # the spreading declares that no vegetable crop is in place and that the land is not frozen,
    # snow-covered, saturated or flooded; null on the events recorded before the declaration
    declared_no_vegetable_crops = models.BooleanField(null=True, blank=True)
    declared_soil_suitable = models.BooleanField(null=True, blank=True)
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-spread_on", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(m3__gt=0), name="spreading_event_m3_positive"),
            models.CheckConstraint(condition=models.Q(material__in=["vegetation_water", "wet_pomace"]),
                                   name="spreading_event_material"),
            models.CheckConstraint(
                condition=~models.Q(material="vegetation_water") | models.Q(pomace_movement__isnull=True),
                name="spreading_event_water_source",
            ),
            models.CheckConstraint(
                condition=~models.Q(material="wet_pomace") | models.Q(water_movement__isnull=True, container__isnull=True),
                name="spreading_event_pomace_source",
            ),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="spreading_event_void_reason"),
            models.UniqueConstraint(fields=["pomace_movement"],
                                    condition=models.Q(pomace_movement__isnull=False, voided_at__isnull=True),
                                    name="uq_spreading_event_live_pomace_movement"),
        ]
        indexes = [models.Index(fields=["parcel", "spread_on"], name="spreading_event_parcel_day")]

    def __str__(self) -> str:
        return f"Spandimento {self.id} del {self.spread_on}"


# --- wave G, WG-F: the FatturaPA, its SdI receipts and the code tables (§3.3-§3.8, migration 0092) ---


class FiscalRegimeCode(models.Model):
    """A code of the FatturaPA table RegimeFiscale (RF01…; WG-F, §3.3), versioned by ``valid_from``
    and by the first schema version that accepts it (``schema_from``: RF21 only from 1.2.4, from
    11/1/2027): a table, never fixed choices. Filled by WG-F with its sources; only the superuser
    changes it."""

    code = models.CharField(max_length=4, validators=[fiscal_regime_code_validator])
    description = models.CharField(max_length=200)
    valid_from = models.DateField()
    valid_to = models.DateField(null=True, blank=True)
    schema_from = models.CharField(max_length=8, blank=True, default="", db_default="")
    verified = models.BooleanField(default=False, db_default=False)
    source = models.CharField(max_length=200, blank=True, default="", db_default="")

    class Meta:
        ordering = ["code", "-valid_from"]
        constraints = [
            models.UniqueConstraint(fields=["code", "valid_from"], name="uq_fiscal_regime_code_version"),
            models.CheckConstraint(condition=models.Q(code__regex=r"^RF[0-9]{2}$"), name="fiscal_regime_code_format"),
            models.CheckConstraint(
                condition=models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from")),
                name="fiscal_regime_code_valid_to_after_from",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.description}"


class VatNatureCode(models.Model):
    """A code of the FatturaPA table Natura (N1, N2.1 … N7; WG-F, §3.3) of the lines without VAT,
    versioned like FiscalRegimeCode. ``stamp_duty``: whether its amounts count for the stamp duty
    threshold (N1, N2.x, N4: to be verified)."""

    code = models.CharField(max_length=6)
    description = models.CharField(max_length=200)
    stamp_duty = models.BooleanField(default=False, db_default=False)
    valid_from = models.DateField()
    valid_to = models.DateField(null=True, blank=True)
    schema_from = models.CharField(max_length=8, blank=True, default="", db_default="")
    verified = models.BooleanField(default=False, db_default=False)
    source = models.CharField(max_length=200, blank=True, default="", db_default="")

    class Meta:
        ordering = ["code", "-valid_from"]
        constraints = [
            models.UniqueConstraint(fields=["code", "valid_from"], name="uq_vat_nature_code_version"),
            models.CheckConstraint(condition=models.Q(code__regex=r"^N[0-9](\.[0-9]{1,2})?$"), name="vat_nature_code_format"),
            models.CheckConstraint(
                condition=models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from")),
                name="vat_nature_code_valid_to_after_from",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.description}"


class TaxLegalReference(models.Model):
    """The legal reference of a concept as printed in documents and notes (WG-F, §3.5): the VAT
    consolidated text (D.Lgs. 10/2026) renumbers the articles from 1/1/2027, so "art. 34, c. 6,
    DPR 633/72" becomes "art. 133, c. 5, D.Lgs. 10/2026" for a document of that date.
    ``concept`` is a stable key (e.g. ``agri_exemption``); the row in force on a day has the latest
    ``valid_from`` not after it. Filled by WG-F with its sources."""

    concept = models.CharField(max_length=40)
    text = models.CharField(max_length=200)
    valid_from = models.DateField()
    valid_to = models.DateField(null=True, blank=True)
    source_url = models.URLField(max_length=500, blank=True, default="", db_default="")
    verified = models.BooleanField(default=False, db_default=False)
    notes = models.TextField(blank=True, default="", db_default="")

    class Meta:
        ordering = ["concept", "-valid_from"]
        constraints = [
            models.UniqueConstraint(fields=["concept", "valid_from"], name="uq_tax_legal_reference_version"),
            models.CheckConstraint(
                condition=models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from")),
                name="tax_legal_reference_valid_to_after_from",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.concept}: {self.text} ({self.valid_from})"


class EInvoiceSeries(models.Model):
    """A numbering series of the e-invoices (WG-F, §3.4; art. 21: progressive per series and year,
    allocated at the generation with ``numbering.allocate("einvoice:<code>:<year>")``, never on a
    draft). Seeded by migration 0093: ``A`` for TD01, TD02, TD04, TD24 and ``AF`` for the
    self-invoices of art. 34 c. 6 (registered apart); the choice of the series is to be verified
    with the commercialista. ``document_types``: the TD codes it numbers."""

    code = models.CharField(max_length=4, unique=True, validators=[RegexValidator(r"^[A-Z0-9]{1,4}$")])
    description = models.CharField(max_length=120)
    self_invoice = models.BooleanField(default=False, db_default=False)
    document_types = models.JSONField(default=list, db_default=[], blank=True)
    is_active = models.BooleanField(default=True, db_default=True)
    created_at = models.DateTimeField(default=timezone.now, db_default=Now())

    class Meta:
        ordering = ["code"]
        constraints = [
            models.CheckConstraint(condition=models.Q(code__regex=r"^[A-Z0-9]{1,4}$"), name="einvoice_series_code_format"),
        ]

    def __str__(self) -> str:
        return f"Serie {self.code}"


class EInvoice(models.Model):
    """A FatturaPA of the mill (WG-F, §3.4-§3.8). A ``draft`` has no number: the number is
    allocated at the generation (``EInvoiceSeries``), with the XML in the protected archive
    (``xml_file``, ``IT<IdCodice>_<progressive>.xml``), the schema and specification versions of the
    date (1.2.3 until 10/1/2027, 1.2.4 from 11/1/2027) and the ``FiscalDocument`` it is
    (``source="sdi"``, which certifies only from ``delivered`` or ``issued_not_delivered``). From
    ``generated`` on it is immutable (``document_immutable``): a mistake is a TD04 that
    ``corrects`` it, or a correction and a new sending after a rejection (NS). ``customer`` is the
    buyer, or the seller of a self-invoice (``self_invoice``: SoggettoEmittente CC, the producer
    exempt under art. 34 c. 6). ``recipient_snapshot``: the counterparty as at the generation,
    personal data, never in the audit or in events. Its lines (EInvoiceLine) link the partite,
    charges and DDT (TD24)."""

    TD01 = "TD01"
    TD02 = "TD02"
    TD04 = "TD04"
    TD24 = "TD24"
    DOCUMENT_TYPE_CHOICES = [
        (TD01, "TD01 invoice"), (TD02, "TD02 advance invoice"), (TD04, "TD04 credit note"), (TD24, "TD24 deferred invoice"),
    ]
    STATUS_DRAFT = "draft"
    STATUS_GENERATED = "generated"
    STATUS_SENT = "sent"
    STATUS_DELIVERED = "delivered"
    STATUS_ISSUED_NOT_DELIVERED = "issued_not_delivered"
    STATUS_REJECTED = "rejected"
    # WG-F: a rejected e-invoice (NS) that will not be sent again with its number (ADMINS, with a
    # reason): its FiscalDocument is voided, a new invoice (``replaces``) bills the same operations
    STATUS_DISCARDED = "discarded"
    STATUS_CHOICES = [
        (STATUS_DRAFT, "Draft"),
        (STATUS_GENERATED, "Generated"),
        (STATUS_SENT, "Sent"),
        (STATUS_DELIVERED, "Delivered (RC)"),
        (STATUS_ISSUED_NOT_DELIVERED, "Issued, not delivered (MC)"),
        (STATUS_REJECTED, "Rejected (NS)"),
        (STATUS_DISCARDED, "Discarded after a rejection"),
    ]
    # the states that certify (§3.4): delivered, or issued and at the customer's disposal
    CERTIFYING_STATUSES = (STATUS_DELIVERED, STATUS_ISSUED_NOT_DELIVERED)
    # WG-F: what the draft was built from (services.einvoicing.drafts)
    SOURCE_PARTITA = "partita"
    SOURCE_BYPRODUCT_SALE = "byproduct_sale"
    SOURCE_FREE = "free"
    SOURCE_CREDIT_NOTE = "credit_note"
    SOURCE_SELF_INVOICE = "self_invoice"
    # WH-P (§1.2 points 8-9): the bulk oil sold (TD01, or TD24 with its DDTs) and the self-invoice of
    # the olives or the oil bought from an exempt producer (art. 34 c. 6, series AF)
    SOURCE_BULK_SALE = "bulk_sale"
    SOURCE_PURCHASE = "purchase"
    # wave H (WH-R, §5.2 point 5): the invoice a customer asks for at the counter (a TD01 that refers to
    # the commercial document of its sale, ``retail_sale``)
    SOURCE_RETAIL_SALE = "retail_sale"
    # WH-C (§2.2 point 5): the invoice the cooperative issues on behalf of a contributing member at each
    # payment of the price (DPR 633/72 art. 34 c. 7, from 2027 TU IVA art. 133 c. 6): TD01, CC, the member
    # the seller (``self_invoice``), its own series (``AS``, to be verified)
    SOURCE_MEMBER_SETTLEMENT = "member_settlement"
    SOURCE_CHOICES = [
        (SOURCE_PARTITA, "Partite (charges)"),
        (SOURCE_BYPRODUCT_SALE, "By-product sale"),
        (SOURCE_FREE, "Free lines"),
        (SOURCE_CREDIT_NOTE, "Credit note of an invoice"),
        (SOURCE_SELF_INVOICE, "Self-invoice of the molenda (art. 34 c. 6)"),
        (SOURCE_BULK_SALE, "Bulk oil sale"),
        (SOURCE_PURCHASE, "Self-invoice of a purchase (art. 34 c. 6)"),
        (SOURCE_RETAIL_SALE, "Counter sale (invoice on request)"),
        (SOURCE_MEMBER_SETTLEMENT, "Invoice on behalf of a member (art. 34 c. 7)"),
    ]

    document_type = models.CharField(max_length=4, choices=DOCUMENT_TYPE_CHOICES)
    series = models.ForeignKey(EInvoiceSeries, on_delete=models.PROTECT, related_name="einvoices")
    year = models.PositiveSmallIntegerField(null=True, blank=True)
    number = models.PositiveIntegerField(null=True, blank=True)
    issued_on = models.DateField(null=True, blank=True)
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="einvoices")
    self_invoice = models.BooleanField(default=False, db_default=False)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_DRAFT, db_default=STATUS_DRAFT)
    schema_version = models.CharField(max_length=8, blank=True, default="", db_default="")
    spec_version = models.CharField(max_length=8, blank=True, default="", db_default="")
    xml_file = models.ForeignKey(ProtectedFile, on_delete=models.PROTECT, null=True, blank=True, related_name="einvoices")
    file_name = models.CharField(max_length=60, blank=True, default="", db_default="")
    transmission_progressive = models.CharField(max_length=10, blank=True, default="", db_default="")
    sdi_id = models.CharField(max_length=40, blank=True, default="", db_default="")
    fiscal_document = models.OneToOneField(
        FiscalDocument, on_delete=models.PROTECT, null=True, blank=True, related_name="einvoice"
    )
    corrects = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True, related_name="credit_notes")
    recipient_snapshot = models.JSONField(default=dict, db_default={}, blank=True)
    stamp_duty_virtual = models.BooleanField(default=False, db_default=False)
    stamp_duty_amount = models.DecimalField(**MONEY, null=True, blank=True)
    taxable_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    vat_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    generated_at = models.DateTimeField(null=True, blank=True)
    generated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    sent_at = models.DateTimeField(null=True, blank=True)
    sent_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    # WG-F (migration 0100): the source of the draft; whether its amounts were entered gross (the
    # price list's ``included`` mode: the VAT is taken out per rate, so the gross is what was paid)
    source = models.CharField(max_length=20, choices=SOURCE_CHOICES, default=SOURCE_FREE, db_default=SOURCE_FREE)
    prices_include_vat = models.BooleanField(default=True, db_default=True)
    # DatiPagamento, only when the office says how the customer pays (ModalitaPagamento MPxx)
    payment_method = models.CharField(max_length=4, blank=True, default="", db_default="")
    payment_due_date = models.DateField(null=True, blank=True)
    byproduct_sale = models.ForeignKey(
        "ByProductSale", on_delete=models.PROTECT, null=True, blank=True, related_name="einvoices"
    )
    # wave H (WH-R): the counter sale an invoice on request bills (source ``retail_sale``)
    retail_sale = models.ForeignKey("RetailSale", on_delete=models.PROTECT, null=True, blank=True, related_name="einvoices")
    rejected_at = models.DateTimeField(null=True, blank=True)
    discarded_at = models.DateTimeField(null=True, blank=True)
    discarded_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    discard_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    # the discarded (rejected) invoice this one is issued for, with a new number and date
    replaces = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True, related_name="replaced_by")
    # the copy the office gave the customer (no recipient code nor PEC, an MC, a self-invoice's
    # copy to the producer)
    courtesy_copy_done_at = models.DateTimeField(null=True, blank=True)
    courtesy_copy_done_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    # an administrator invoiced partite already certified by another document (§3.7, F-16): why
    certification_override_reason = models.CharField(max_length=200, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["series", "year", "number"], condition=models.Q(number__isnull=False),
                                    name="uq_einvoice_number_per_series_year"),
            # one live replacement of a discarded invoice (drafts._replaced holds the original's lock)
            models.UniqueConstraint(fields=["replaces"], condition=models.Q(replaces__isnull=False) & ~models.Q(status="discarded"),
                                    name="uq_einvoice_live_replacement"),
            models.CheckConstraint(condition=~models.Q(status="discarded") | models.Q(discarded_at__isnull=False),
                                   name="einvoice_discarded_at"),
            # a draft has no number; from the generation on it has its number, date, file and document
            models.CheckConstraint(
                condition=models.Q(status="draft")
                | models.Q(year__isnull=False, number__isnull=False, issued_on__isnull=False, xml_file__isnull=False,
                           fiscal_document__isnull=False, generated_at__isnull=False),
                name="einvoice_generated_fields",
            ),
            models.CheckConstraint(condition=~models.Q(document_type="TD04") | models.Q(corrects__isnull=False),
                                   name="einvoice_credit_note_original"),
            models.CheckConstraint(
                condition=models.Q(stamp_duty_virtual=False) | models.Q(stamp_duty_amount__isnull=False, stamp_duty_amount__gt=0),
                name="einvoice_stamp_duty_amount",
            ),
            models.CheckConstraint(condition=models.Q(number__isnull=True) | models.Q(number__gte=1), name="einvoice_number_positive"),
        ]
        indexes = [
            models.Index(fields=["status", "issued_on"], name="einvoice_status_issued"),
            models.Index(fields=["customer", "issued_on"], name="einvoice_customer_issued"),
        ]

    def __str__(self) -> str:
        if self.number is None:
            return f"Fattura elettronica {self.id} (bozza)"
        return f"Fattura {self.series.code}/{self.year}/{self.number}"


class EInvoiceLine(models.Model):
    """A line of an e-invoice (DettaglioLinee): always net in the file (``unit_price`` up to 8
    decimals, ``total_price`` at the cent, ``vat_rate`` %), the VAT nature when the rate is zero (and
    only then), the partita, charge or DDT it bills (TD24: the DDT of DatiDDT) and the
    ``other_data`` (AltriDatiGestionali, e.g. ``[{"type": "ALI-COMP", "text": ..., "number": ...}]``)."""

    einvoice = models.ForeignKey(EInvoice, on_delete=models.CASCADE, related_name="lines")
    line_number = models.PositiveSmallIntegerField()
    description = models.CharField(max_length=1000)
    quantity = models.DecimalField(max_digits=14, decimal_places=3, null=True, blank=True)
    unit_of_measure = models.CharField(max_length=10, blank=True, default="", db_default="")
    unit_price = models.DecimalField(max_digits=18, decimal_places=8)
    total_price = models.DecimalField(max_digits=12, decimal_places=2)
    vat_rate = models.DecimalField(max_digits=5, decimal_places=2)
    vat_nature = models.CharField(max_length=6, blank=True, default="", db_default="")
    ticket = models.ForeignKey(QueueTicket, on_delete=models.PROTECT, null=True, blank=True, related_name="einvoice_lines")
    charge = models.ForeignKey(PartitaCharge, on_delete=models.PROTECT, null=True, blank=True, related_name="einvoice_lines")
    delivery_note = models.ForeignKey(
        DeliveryNote, on_delete=models.PROTECT, null=True, blank=True, related_name="einvoice_lines"
    )
    other_data = models.JSONField(default=list, db_default=[], blank=True)
    # WG-F (migration 0100): what the line bills, and its gross (what the customer pays for it: the
    # entered amount when the draft's prices include VAT, else the net plus its share of the VAT)
    KIND_CHARGE = "charge"
    KIND_BYPRODUCT = "byproduct"
    KIND_MOLENDA_OIL = "molenda_oil"
    KIND_STAMP_DUTY = "stamp_duty"
    KIND_CREDIT = "credit"
    KIND_FREE = "free"
    # WH-P: a line of bulk oil sold, the olives or the oil bought (self-invoice)
    KIND_OIL_SALE = "oil_sale"
    KIND_OLIVES_PURCHASE = "olives_purchase"
    KIND_OIL_PURCHASE = "oil_purchase"
    # WH-C: a payment to a contributing member (an advance, the balance, a ristorno), on its behalf
    KIND_MEMBER_SETTLEMENT = "member_settlement"
    KIND_CHOICES = [
        (KIND_CHARGE, "Charge of a partita"),
        (KIND_BYPRODUCT, "By-product sold"),
        (KIND_MOLENDA_OIL, "Oil of the molenda (self-invoice)"),
        (KIND_STAMP_DUTY, "Stamp duty charged to the customer"),
        (KIND_CREDIT, "Line of a credit note"),
        (KIND_FREE, "Free line"),
        (KIND_OIL_SALE, "Bulk oil sold"),
        (KIND_OLIVES_PURCHASE, "Olives bought (self-invoice)"),
        (KIND_OIL_PURCHASE, "Bulk oil bought (self-invoice)"),
        (KIND_MEMBER_SETTLEMENT, "Payment to a contributing member (on its behalf)"),
    ]
    kind = models.CharField(max_length=20, choices=KIND_CHOICES, default=KIND_FREE, db_default=KIND_FREE)
    amount_gross = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    # WH-P (migration 0114): what a line of the own account bills
    bulk_sale_line = models.ForeignKey(
        "BulkOilSaleLine", on_delete=models.PROTECT, null=True, blank=True, related_name="einvoice_lines"
    )
    olive_intake = models.ForeignKey(
        "OliveIntake", on_delete=models.PROTECT, null=True, blank=True, related_name="einvoice_lines"
    )
    oil_purchase = models.ForeignKey(
        "OilPurchase", on_delete=models.PROTECT, null=True, blank=True, related_name="einvoice_lines"
    )
    # WH-C (migration 0121): the payment to a member (its allocation to a member's settlement) the line bills
    member_allocation = models.ForeignKey(
        "SupplierPaymentAllocation", on_delete=models.PROTECT, null=True, blank=True, related_name="einvoice_lines"
    )

    class Meta:
        ordering = ["einvoice", "line_number"]
        constraints = [
            models.UniqueConstraint(fields=["einvoice", "line_number"], name="uq_einvoice_line_number"),
            models.CheckConstraint(condition=models.Q(line_number__gte=1), name="einvoice_line_number_positive"),
            models.CheckConstraint(condition=models.Q(vat_rate__gte=0, vat_rate__lte=100), name="einvoice_line_vat_rate_range"),
            # FatturaPA: Natura when the rate is zero, never otherwise
            models.CheckConstraint(
                condition=(models.Q(vat_rate=0) & ~models.Q(vat_nature="")) | (models.Q(vat_rate__gt=0) & models.Q(vat_nature="")),
                name="einvoice_line_vat_nature",
            ),
        ]

    def __str__(self) -> str:
        return f"Riga {self.line_number} della fattura {self.einvoice_id}"


class EInvoiceTransmission(models.Model):
    """One file of an e-invoice sent to the SdI (WG-F, migration 0100): the first generation and
    every correction sent again after a rejection (NS) with the same number and date. The file
    name (``IT<IdCodice>_<progressive>.xml``) is unique: the SdI refuses a name already received.
    The receipts name the file they answer (``NomeFile``); the e-invoice's ``xml_file``,
    ``file_name`` and ``transmission_progressive`` are those of its latest transmission. Never
    deleted (the retention of the policy ``einvoice_retention_years``)."""

    einvoice = models.ForeignKey(EInvoice, on_delete=models.PROTECT, related_name="transmissions")
    file = models.ForeignKey(ProtectedFile, on_delete=models.PROTECT, related_name="einvoice_transmissions")
    file_name = models.CharField(max_length=60, unique=True)
    progressive = models.CharField(max_length=10)
    schema_version = models.CharField(max_length=8)
    spec_version = models.CharField(max_length=8, blank=True, default="", db_default="")
    sha256 = models.CharField(max_length=64)
    generated_at = models.DateTimeField()
    generated_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    sent_at = models.DateTimeField(null=True, blank=True)
    sent_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    sdi_id = models.CharField(max_length=40, blank=True, default="", db_default="")

    class Meta:
        ordering = ["einvoice", "generated_at", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(sha256__regex=r"^[0-9a-f]{64}$"), name="einvoice_transmission_sha256"),
        ]

    def __str__(self) -> str:
        return f"Invio {self.file_name} della fattura {self.einvoice_id}"


class EInvoiceReceipt(models.Model):
    """A receipt of the SdI imported for an e-invoice (WG-F, §3.4; by hand in this wave): RC
    (delivered: it certifies), MC (not delivered: issued anyway, the copy to give the customer),
    NS (rejected with the errors 00xxx: not issued, corrected and sent again). The receipts of the
    public administration (NE, DT, AT) are refused. The file in the protected archive; its
    ``sha256`` makes a second import of the same file a duplicate."""

    KIND_RC = "RC"
    KIND_MC = "MC"
    KIND_NS = "NS"
    KIND_CHOICES = [(KIND_RC, "Delivery receipt (RC)"), (KIND_MC, "Failed delivery (MC)"), (KIND_NS, "Rejection (NS)")]

    einvoice = models.ForeignKey(EInvoice, on_delete=models.PROTECT, related_name="receipts")
    kind = models.CharField(max_length=2, choices=KIND_CHOICES)
    file = models.ForeignKey(ProtectedFile, on_delete=models.PROTECT, related_name="einvoice_receipts")
    sha256 = models.CharField(max_length=64, unique=True)
    sdi_id = models.CharField(max_length=40, blank=True, default="", db_default="")
    received_at = models.DateTimeField(null=True, blank=True)
    # the errors of a rejection, ``[{"code": "00305", "description": "..."}]``
    errors = models.JSONField(default=list, db_default=[], blank=True)
    imported_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    imported_at = models.DateTimeField(auto_now_add=True)
    # WG-F (migration 0100): the file it answers (null for the receipts imported before)
    transmission = models.ForeignKey(
        EInvoiceTransmission, on_delete=models.PROTECT, null=True, blank=True, related_name="receipts"
    )

    class Meta:
        ordering = ["-imported_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(kind__in=["RC", "MC", "NS"]), name="einvoice_receipt_kind"),
            models.CheckConstraint(condition=models.Q(sha256__regex=r"^[0-9a-f]{64}$"), name="einvoice_receipt_sha256"),
        ]

    def __str__(self) -> str:
        return f"Ricevuta {self.kind} della fattura {self.einvoice_id}"


# --- wave G, WG-H: light HACCP (§4.2-§4.3, migration 0094) -------------------------------------------


class HaccpRegisterType(models.Model):
    """A register of the self-control (WG-H, §4.2), seeded by migration 0095 from the opinion's
    table: an obligation (Reg. CE 852/2004 art. 5 and annex II, not re-read in the opinion) or good
    practice, what it records, active or not (the mill's plan decides: the obligations start
    active, the good practices not) and the frequency after which an active register without
    entries warns (null: never). The temperatures of the paste reuse MillingTemperatureReading."""

    OBLIGATION = "obligation"
    GOOD_PRACTICE = "good_practice"
    OBLIGATION_CHOICES = [(OBLIGATION, "Obligation"), (GOOD_PRACTICE, "Good practice")]

    code = models.CharField(max_length=24, unique=True)
    name = models.CharField(max_length=120)
    obligation = models.CharField(max_length=16, choices=OBLIGATION_CHOICES)
    minimum_data = models.TextField(blank=True, default="", db_default="")
    legal_reference = models.CharField(max_length=200, blank=True, default="", db_default="")
    verified = models.BooleanField(default=False, db_default=False)
    expected_frequency_days = models.PositiveSmallIntegerField(null=True, blank=True)
    is_active = models.BooleanField(default=True, db_default=True)
    position = models.PositiveSmallIntegerField(default=0, db_default=0)

    class Meta:
        ordering = ["position", "id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(expected_frequency_days__isnull=True) | models.Q(expected_frequency_days__gte=1),
                name="haccp_register_type_frequency",
            ),
        ]

    def __str__(self) -> str:
        return self.name


class NonConformity(models.Model):
    """A non-conformity and its corrective action (WG-H, §4.2; the HACCP principles), numbered per
    year (``numbering.allocate("nonconformity:<year>")``): what happened, the tanks, lots and
    partite involved (the traceability forward goes through the lots' DDT), the immediate action,
    the cause, the corrective action (required to close: ``corrective_action_required``), the
    verification."""

    STATUS_OPEN = "open"
    STATUS_CLOSED = "closed"
    STATUS_CHOICES = [(STATUS_OPEN, "Open"), (STATUS_CLOSED, "Closed")]

    year = models.PositiveSmallIntegerField()
    number = models.PositiveIntegerField()
    opened_at = models.DateTimeField()
    opened_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    description = models.TextField()
    tanks = models.ManyToManyField(StorageTank, blank=True, related_name="non_conformities")
    bottling_runs = models.ManyToManyField(BottlingRun, blank=True, related_name="non_conformities")
    tickets = models.ManyToManyField(QueueTicket, blank=True, related_name="non_conformities")
    immediate_action = models.TextField(blank=True, default="", db_default="")
    cause = models.TextField(blank=True, default="", db_default="")
    corrective_action = models.TextField(blank=True, default="", db_default="")
    status = models.CharField(max_length=8, choices=STATUS_CHOICES, default=STATUS_OPEN, db_default=STATUS_OPEN)
    closed_at = models.DateTimeField(null=True, blank=True)
    closed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    verification = models.TextField(blank=True, default="", db_default="")
    verified_at = models.DateTimeField(null=True, blank=True)
    verified_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-year", "-number"]
        constraints = [
            models.UniqueConstraint(fields=["year", "number"], name="uq_non_conformity_number_per_year"),
            models.CheckConstraint(
                condition=~models.Q(status="closed") | (models.Q(closed_at__isnull=False) & ~models.Q(corrective_action="")),
                name="non_conformity_closed_with_action",
            ),
            models.CheckConstraint(condition=models.Q(verified_at__isnull=True) | models.Q(status="closed"),
                                   name="non_conformity_verified_when_closed"),
        ]

    def __str__(self) -> str:
        return f"Non conformità {self.number}/{self.year}"


class NonConformityVersion(models.Model):
    """A version of the texts of a non-conformity (fix round of wave G, H-2): the description, the
    immediate action, the cause and the corrective action as they were saved by its opening
    (``opened``), by an edit while open (``updated``) or by its closing (``closed``), with the texts
    changed from the previous version. ``baseline``: the texts in force when the history began, for a
    non-conformity opened before it. Written only by services.haccp in the transaction of the change,
    never edited nor deleted. The texts only: never a person's name (the actor is in the audit)."""

    EVENT_BASELINE = "baseline"
    EVENT_OPENED = "opened"
    EVENT_UPDATED = "updated"
    EVENT_CLOSED = "closed"
    EVENT_CHOICES = [(EVENT_BASELINE, "Baseline"), (EVENT_OPENED, "Opened"), (EVENT_UPDATED, "Updated"),
                     (EVENT_CLOSED, "Closed")]

    non_conformity = models.ForeignKey(NonConformity, on_delete=models.PROTECT, related_name="versions")
    version = models.PositiveSmallIntegerField()
    event = models.CharField(max_length=8, choices=EVENT_CHOICES)
    recorded_at = models.DateTimeField()
    changed_fields = models.JSONField(default=list, db_default=[], blank=True)
    description = models.TextField()
    immediate_action = models.TextField(blank=True, default="", db_default="")
    cause = models.TextField(blank=True, default="", db_default="")
    corrective_action = models.TextField(blank=True, default="", db_default="")

    class Meta:
        ordering = ["non_conformity", "version"]
        constraints = [
            models.UniqueConstraint(fields=["non_conformity", "version"], name="uq_non_conformity_version"),
            models.CheckConstraint(condition=models.Q(version__gte=1), name="non_conformity_version_positive"),
        ]

    def __str__(self) -> str:
        return f"Non conformità {self.non_conformity_id} v{self.version}"


class HaccpEntry(models.Model):
    """An entry of a register (WG-H, §4.3): when (never in the future), the area or equipment (or a
    tank), the values (JSON, by register type, e.g. ``{"celsius": "18.5"}`` for the storage room),
    the outcome (a KO without a non-conformity warns, ``ko_without_nc``), the operator, the notes,
    the attachment in the protected archive, the non-conformity it opened or belongs to. Immutable:
    voided with a reason. ``operator_text`` may name a person: never in the audit nor in events."""

    OUTCOME_OK = "ok"
    OUTCOME_KO = "ko"
    OUTCOME_NOT_APPLICABLE = "not_applicable"
    OUTCOME_CHOICES = [("", "Not given"), (OUTCOME_OK, "OK"), (OUTCOME_KO, "Not OK"), (OUTCOME_NOT_APPLICABLE, "Not applicable")]

    register_type = models.ForeignKey(HaccpRegisterType, on_delete=models.PROTECT, related_name="entries")
    occurred_at = models.DateTimeField()
    area = models.CharField(max_length=120, blank=True, default="", db_default="")
    tank = models.ForeignKey(StorageTank, on_delete=models.PROTECT, null=True, blank=True, related_name="haccp_entries")
    values = models.JSONField(default=dict, db_default={}, blank=True)
    outcome = models.CharField(max_length=16, choices=OUTCOME_CHOICES, blank=True, default="", db_default="")
    operator = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    operator_text = models.CharField(max_length=120, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    attachment = models.ForeignKey(
        ProtectedFile, on_delete=models.PROTECT, null=True, blank=True, related_name="haccp_entries"
    )
    non_conformity = models.ForeignKey(
        NonConformity, on_delete=models.PROTECT, null=True, blank=True, related_name="entries"
    )
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=300, blank=True, default="", db_default="")

    class Meta:
        ordering = ["-occurred_at", "-id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="haccp_entry_void_reason"),
        ]
        indexes = [models.Index(fields=["register_type", "occurred_at"], name="haccp_entry_type_day")]

    def __str__(self) -> str:
        return f"Registrazione HACCP {self.id} ({self.register_type_id})"


class ComplianceDocument(models.Model):
    """A document of the self-control with its validity (WG-H, §4.2-§4.3): the plan and its
    revision (version, responsible), a training certificate (the person, the course, the hours:
    personal data, for the ADMINS only), a water analysis, the pest control contract, a MOCA
    declaration of a supplier, a calibration certificate. The file in the protected archive; an
    expiry is announced to the staff with ids only (``document_expired``). A document replaced by a
    newer one is ``superseded`` (``superseded_at`` and ``superseded_by``, fix round of wave G, H-1):
    no longer in force but never voided (it was valid). A mistake is voided with a reason; nothing
    is deleted."""

    KIND_SELF_CONTROL_PLAN = "self_control_plan"
    KIND_TRAINING_CERTIFICATE = "training_certificate"
    KIND_WATER_ANALYSIS = "water_analysis"
    KIND_PEST_CONTROL_CONTRACT = "pest_control_contract"
    KIND_MOCA_DECLARATION = "moca_declaration"
    KIND_CALIBRATION_CERTIFICATE = "calibration_certificate"
    KIND_OTHER = "other"
    KIND_CHOICES = [
        (KIND_SELF_CONTROL_PLAN, "Self-control plan"),
        (KIND_TRAINING_CERTIFICATE, "Training certificate"),
        (KIND_WATER_ANALYSIS, "Water analysis"),
        (KIND_PEST_CONTROL_CONTRACT, "Pest control contract"),
        (KIND_MOCA_DECLARATION, "Food contact materials declaration"),
        (KIND_CALIBRATION_CERTIFICATE, "Calibration certificate"),
        (KIND_OTHER, "Other"),
    ]
    # the kinds that name a person (for the ADMINS only)
    PERSONAL_KINDS = (KIND_TRAINING_CERTIFICATE,)

    kind = models.CharField(max_length=24, choices=KIND_CHOICES)
    register_type = models.ForeignKey(
        HaccpRegisterType, on_delete=models.PROTECT, null=True, blank=True, related_name="documents"
    )
    title = models.CharField(max_length=200)
    issuer = models.CharField(max_length=200, blank=True, default="", db_default="")
    document_number = models.CharField(max_length=60, blank=True, default="", db_default="")
    version = models.CharField(max_length=20, blank=True, default="", db_default="")
    valid_from = models.DateField(null=True, blank=True)
    valid_to = models.DateField(null=True, blank=True)
    file = models.ForeignKey(ProtectedFile, on_delete=models.PROTECT, null=True, blank=True, related_name="compliance_documents")
    person = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    person_name = models.CharField(max_length=120, blank=True, default="", db_default="")
    course = models.CharField(max_length=200, blank=True, default="", db_default="")
    hours = models.DecimalField(max_digits=5, decimal_places=1, null=True, blank=True)
    responsible = models.CharField(max_length=120, blank=True, default="", db_default="")
    supplier = models.CharField(max_length=200, blank=True, default="", db_default="")
    material = models.CharField(max_length=200, blank=True, default="", db_default="")
    notes = models.TextField(blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    void_reason = models.CharField(max_length=300, blank=True, default="", db_default="")
    superseded_at = models.DateTimeField(null=True, blank=True)
    superseded_by = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True,
                                      related_name="superseded_documents")

    class Meta:
        ordering = ["valid_to", "id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(valid_to__isnull=True) | models.Q(valid_from__isnull=True)
                | models.Q(valid_to__gte=models.F("valid_from")),
                name="compliance_document_validity",
            ),
            models.CheckConstraint(condition=models.Q(hours__isnull=True) | models.Q(hours__gt=0),
                                   name="compliance_document_hours_positive"),
            models.CheckConstraint(condition=models.Q(voided_at__isnull=True) | ~models.Q(void_reason=""),
                                   name="compliance_document_void_reason"),
            models.CheckConstraint(
                condition=models.Q(superseded_at__isnull=True, superseded_by__isnull=True)
                | models.Q(superseded_at__isnull=False, superseded_by__isnull=False),
                name="compliance_document_superseded_by",
            ),
            models.CheckConstraint(condition=~models.Q(superseded_by=models.F("id")),
                                   name="compliance_document_not_self_superseded"),
        ]
        indexes = [models.Index(fields=["kind", "valid_to"], name="compliance_document_expiry")]

    def __str__(self) -> str:
        return f"{self.get_kind_display()} {self.id}"


# --- wave H, WH-B: the online booking of the milling (docs/specs/parere-ondata-h.md §3) ----------
# Written only by services.booking (and services.booking_notices for the notices); the public
# endpoints never show anything of these rows but the booking's own state, through its token.


class PrivacyNotice(models.Model):
    """The privacy information shown before a booking (§3.2 point 2; Reg. UE 2016/679 artt. 12-13, not
    reread in the opinion), versioned: a publication is a new version, never edited or withdrawn, and
    a booking keeps the version its contact read (``Booking.privacy_notice``). The text is the
    owner's, written with the privacy consultant: none is seeded. ``purpose``: what it informs about
    (only the booking now)."""

    PURPOSE_BOOKING = "booking"
    PURPOSE_CHOICES = [(PURPOSE_BOOKING, "Online booking")]

    purpose = models.CharField(max_length=16, choices=PURPOSE_CHOICES, default=PURPOSE_BOOKING, db_default=PURPOSE_BOOKING)
    version = models.PositiveIntegerField()
    title = models.CharField(max_length=150)
    body_it = models.TextField()
    body_en = models.TextField(blank=True, default="", db_default="")
    published_at = models.DateTimeField(default=timezone.now, db_default=Now())
    published_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        ordering = ["purpose", "-version"]
        constraints = [
            models.UniqueConstraint(fields=["purpose", "version"], name="uq_privacy_notice_version"),
            models.CheckConstraint(condition=models.Q(version__gte=1), name="privacy_notice_version_positive"),
        ]

    def __str__(self) -> str:
        return f"{self.purpose} v{self.version}"


class BookingCalendar(models.Model):
    """The bookable hours of a processing line (§3.2 point 1): the weekly hours (``weekly_hours``:
    ``{"mon": [["08:00", "12:00"], ...], ...}``, local time), the slot length, the kilos a booking
    may ask for and the dates it is open. A slot's capacity in kg is the line's
    ``capacity_t_per_8h × 1000 / 8 × hours of the slot × AdminPolicy.booking_capacity_ratio``
    (services.booking.slot_capacity): a line without capacity cannot take bookings. One calendar per
    line; deactivated, never deleted (PROTECT from its slots)."""

    WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")

    line = models.OneToOneField(ProcessingLine, on_delete=models.PROTECT, related_name="booking_calendar")
    is_active = models.BooleanField(default=True, db_default=True)
    slot_minutes = models.PositiveSmallIntegerField(
        default=60, db_default=60, validators=[MinValueValidator(15), MaxValueValidator(480)]
    )
    weekly_hours = models.JSONField(default=dict, blank=True)
    min_kg = models.DecimalField(max_digits=10, decimal_places=3, null=True, blank=True)
    max_kg = models.DecimalField(max_digits=10, decimal_places=3, null=True, blank=True)
    valid_from = models.DateField(null=True, blank=True)
    valid_to = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["line__code", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(slot_minutes__gte=15, slot_minutes__lte=480),
                                   name="booking_calendar_slot_minutes"),
            models.CheckConstraint(condition=models.Q(min_kg__isnull=True) | models.Q(min_kg__gt=0),
                                   name="booking_calendar_min_kg_positive"),
            models.CheckConstraint(
                condition=models.Q(max_kg__isnull=True) | models.Q(min_kg__isnull=True) | models.Q(max_kg__gte=models.F("min_kg")),
                name="booking_calendar_kg_range",
            ),
            models.CheckConstraint(
                condition=models.Q(valid_to__isnull=True) | models.Q(valid_from__isnull=True)
                | models.Q(valid_to__gte=models.F("valid_from")),
                name="booking_calendar_validity",
            ),
        ]

    def __str__(self) -> str:
        return f"Calendario {self.line_id}"


class BookingClosure(models.Model):
    """A period in which nothing is bookable (§3.2 point 1): of one calendar, or of every line
    (``calendar`` null). ``reason``: for the office (never shown to the public, no personal data)."""

    calendar = models.ForeignKey(BookingCalendar, on_delete=models.CASCADE, null=True, blank=True, related_name="closures")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["starts_at", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(ends_at__gt=models.F("starts_at")), name="booking_closure_period"),
        ]

    def __str__(self) -> str:
        return f"Chiusura {self.starts_at:%Y-%m-%d}"


class BookingSlot(models.Model):
    """A slot of a calendar, materialised the first time a booking asks for it (§3.2 point 1): the
    row the bookings lock (``select_for_update``) to decide its capacity. ``capacity_kg`` is
    recomputed from the line and the policy at every lock; ``confirmed_kg`` is the sum of the
    bookings that hold it (confirmed, checked in, converted), recomputed under the same lock."""

    calendar = models.ForeignKey(BookingCalendar, on_delete=models.PROTECT, related_name="slots")
    line = models.ForeignKey(ProcessingLine, on_delete=models.PROTECT, related_name="booking_slots")
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    capacity_kg = models.DecimalField(max_digits=10, decimal_places=3, default=Decimal("0"), db_default=Decimal("0"))
    confirmed_kg = models.DecimalField(max_digits=10, decimal_places=3, default=Decimal("0"), db_default=Decimal("0"))
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["starts_at", "line_id"]
        constraints = [
            models.UniqueConstraint(fields=["line", "starts_at"], name="uq_booking_slot_line_start"),
            models.CheckConstraint(condition=models.Q(ends_at__gt=models.F("starts_at")), name="booking_slot_period"),
            models.CheckConstraint(condition=models.Q(capacity_kg__gte=0, confirmed_kg__gte=0), name="booking_slot_kg_not_negative"),
        ]

    def __str__(self) -> str:
        return f"Slot {self.line_id} {self.starts_at:%Y-%m-%d %H:%M}"


class Booking(models.Model):
    """A booking of the milling (§3.2 point 2). ``code`` (``PR-7K3Q``) is the office's handle,
    searchable by the STAFF only; the management link carries a random token of 22 characters of
    which only the SHA-256 is kept (``token_hash``, null once anonymised). The contact (name as the
    person writes it, phone and/or e-mail) is personal data: never in the audit, the events or the
    public payloads (masked there); ``phone_hmac``/``email_hmac`` (HMAC with the server's secret)
    match the same contact for the active bookings and the no-shows, never the contact in clear.
    No tax code, VAT number or CUAA: the office collects them at the check-in, on the ``customer``.
    ``confirmation_mode``: how this booking is confirmed (the policy, made ``manual`` without a
    channel or after too many no-shows). Anonymised ``AdminPolicy.booking_retention_days`` after its
    slot when never converted (contact, name and HMACs emptied, state and kg kept); a converted one
    drops its contact as soon as it is linked to a customer."""

    STATUS_PENDING = "pending_verification"
    STATUS_CONFIRMED = "confirmed"
    STATUS_CANCELLED_BY_CUSTOMER = "cancelled_by_customer"
    STATUS_CANCELLED_BY_MILL = "cancelled_by_mill"
    STATUS_NO_SHOW = "no_show"
    STATUS_CHECKED_IN = "checked_in"
    STATUS_CONVERTED = "converted"
    STATUS_CHOICES = [
        (STATUS_PENDING, "Pending verification"),
        (STATUS_CONFIRMED, "Confirmed"),
        (STATUS_CANCELLED_BY_CUSTOMER, "Cancelled by the customer"),
        (STATUS_CANCELLED_BY_MILL, "Cancelled by the mill"),
        (STATUS_NO_SHOW, "No-show"),
        (STATUS_CHECKED_IN, "Checked in"),
        (STATUS_CONVERTED, "Converted into a partita"),
    ]
    # the states whose kilos hold the slot's capacity
    HOLDING_STATUSES = (STATUS_CONFIRMED, STATUS_CHECKED_IN, STATUS_CONVERTED)
    SOURCE_PUBLIC = "public"
    SOURCE_OFFICE = "office"
    SOURCE_CHOICES = [(SOURCE_PUBLIC, "Public page"), (SOURCE_OFFICE, "Office")]
    MODE_CHOICES = [
        ("verify_contact", "Code sent to the contact"), ("manual", "Confirmed by the office"), ("auto", "Automatic"),
    ]
    DESTINATION_UNKNOWN = ""
    DESTINATION_SELF_USE = "self_use"
    DESTINATION_SALE = "sale"
    DESTINATION_CHOICES = [(DESTINATION_UNKNOWN, "Not said"), (DESTINATION_SELF_USE, "Self use"), (DESTINATION_SALE, "Sale")]

    code = models.CharField(max_length=8, unique=True)
    token_hash = models.CharField(max_length=64, unique=True, null=True, blank=True)
    status = models.CharField(max_length=24, choices=STATUS_CHOICES, default=STATUS_PENDING)
    source = models.CharField(max_length=8, choices=SOURCE_CHOICES)
    confirmation_mode = models.CharField(max_length=16, choices=MODE_CHOICES)
    slot = models.ForeignKey(BookingSlot, on_delete=models.PROTECT, related_name="bookings")
    estimated_kg = models.DecimalField(max_digits=10, decimal_places=3)
    is_organic = models.BooleanField(default=False, db_default=False)
    certification = models.CharField(max_length=3, choices=Weighing.CERTIFICATION_CHOICES, blank=True, default="", db_default="")
    oil_destination = models.CharField(max_length=10, choices=DESTINATION_CHOICES, blank=True, default="", db_default="")
    contact_name = models.CharField(max_length=120, blank=True, default="", db_default="")
    contact_phone = models.CharField(max_length=20, blank=True, default="", db_default="")
    contact_email = models.EmailField(blank=True, default="", db_default="")
    phone_hmac = models.CharField(max_length=64, blank=True, default="", db_default="", db_index=True)
    email_hmac = models.CharField(max_length=64, blank=True, default="", db_default="", db_index=True)
    language = models.CharField(max_length=2, choices=Customer.LANGUAGE_CHOICES, default="it", db_default="it")
    privacy_notice = models.ForeignKey(PrivacyNotice, on_delete=models.PROTECT, null=True, blank=True, related_name="bookings")
    privacy_acknowledged_at = models.DateTimeField(null=True, blank=True)
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, null=True, blank=True, related_name="bookings")
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    confirmed_at = models.DateTimeField(null=True, blank=True)
    confirmed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    overbooked_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    cancel_reason = models.CharField(max_length=200, blank=True, default="", db_default="")
    checked_in_at = models.DateTimeField(null=True, blank=True)
    checked_in_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    converted_at = models.DateTimeField(null=True, blank=True)
    no_show_at = models.DateTimeField(null=True, blank=True)
    anonymized_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["slot__starts_at", "id"]
        constraints = [
            models.CheckConstraint(condition=models.Q(estimated_kg__gt=0), name="booking_estimated_kg_positive"),
            # a public request names the information its contact read (presa visione, §3.4)
            models.CheckConstraint(
                condition=models.Q(source="office")
                | models.Q(privacy_notice__isnull=False, privacy_acknowledged_at__isnull=False),
                name="booking_public_privacy_notice",
            ),
            # the mill cancels with a reason (§3.2 point 4)
            models.CheckConstraint(
                condition=~models.Q(status="cancelled_by_mill") | ~models.Q(cancel_reason=""),
                name="booking_mill_cancel_reason",
            ),
        ]
        indexes = [models.Index(fields=["status", "slot"], name="booking_status_slot")]

    def __str__(self) -> str:
        return self.code


class BookingVerification(models.Model):
    """A verification code of a booking's contact (§3.2 point 3): 6 digits valid 10 minutes, 5
    attempts. Only its hash is kept (``code_hash``, as the receipt's PIN), written when the code is
    issued by the sending task: the code never leaves the worker but towards the provider. A new code
    (a resend) supersedes the previous ones (``superseded_at``)."""

    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="verifications")
    channel = models.CharField(max_length=8, choices=NotificationTemplate.CHANNEL_CHOICES)
    code_hash = models.CharField(max_length=128, blank=True, default="", db_default="")
    issued_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0, db_default=0)
    verified_at = models.DateTimeField(null=True, blank=True)
    locked_at = models.DateTimeField(null=True, blank=True)
    superseded_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"Verifica {self.booking_id} ({self.channel})"
