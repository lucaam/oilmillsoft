import re
from decimal import ROUND_HALF_UP, Decimal

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .customer_quality import data_quality
from .models import (
    AppConfiguration,
    Customer,
    DeliveryReceipt,
    MillingBatch,
    OilSettlement,
    PublicLink,
    QueueTicket,
    ScaleConfiguration,
    UserProfile,
    Weighing,
    WeighingConfiguration,
)
from .services import images, ingest, sso

User = get_user_model()

PERSON_TAX_CODE_RE = re.compile(r"^[A-Z0-9]{16}$")
NUMERIC_TAX_CODE_RE = re.compile(r"^[0-9]{11}$")  # codice fiscale of companies/organisations
VAT_NUMBER_RE = re.compile(r"^[0-9]{11}$")
CUSTOMER_TYPE_PERSON = 1
CUSTOMER_TYPE_COMPANY = 2
# the customer's FatturaPA fields, for the STAFF only
EINVOICE_FIELDS = ("sdi_recipient_code", "pec", "fiscal_regime_code", "einvoice_checked_at")
# the mill's, with its seat (Sede)
MILL_EINVOICE_FIELDS = (
    "fiscal_regime_code", "rea_office", "rea_number", "share_capital", "sole_shareholder", "liquidation_status", "iban",
    "sdi_recipient_code", "pec",
    "seat_address", "seat_street_number", "seat_postal_code", "seat_city", "seat_province", "seat_country_code",
)


class CustomerSerializer(serializers.ModelSerializer):
    data_quality = serializers.SerializerMethodField(read_only=True)
    # the quick creation (desk, weighing area): the address is completed later, data_quality flags it
    quick_create = serializers.BooleanField(write_only=True, required=False, default=False)

    def to_internal_value(self, data):
        mutable = dict(data)
        for key in [
            "customer_number",
            "full_name",
            "first_name",
            "middle_name",
            "last_name",
            "tax_code",
            "vat_number",
            "phone",
            "mobile",
            "residence",
            "city",
            "postal_code",
            "province",
            "comune_code",
            "country_code",
            "conferitore",
            "badge",
            "address",
            "street_type",
            "street_name",
            "street_number",
        ]:
            value = mutable.get(key)
            if isinstance(value, str):
                mutable[key] = value.strip()

        for key in ["tax_code", "province", "country_code", "conferitore"]:
            value = mutable.get(key)
            if isinstance(value, str):
                mutable[key] = value.upper()

        value = mutable.get("vat_number")
        if isinstance(value, str):
            mutable["vat_number"] = value.replace(" ", "")

        # the FatturaPA codes in upper case without spaces, before the model's validators
        for key in ("sdi_recipient_code", "fiscal_regime_code"):
            value = mutable.get(key)
            if isinstance(value, str):
                mutable[key] = value.replace(" ", "").upper()
        value = mutable.get("pec")
        if isinstance(value, str):
            mutable["pec"] = value.strip()

        return super().to_internal_value(mutable)

    def validate_customer_number(self, value):
        if not value:
            # a new customer without a number gets the next one; an existing one never loses its code
            if self.instance is not None:
                raise serializers.ValidationError(
                    "Il numero cliente non può restare vuoto.", code="customer_number_required",
                )
            return value
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,32}", value):
            raise serializers.ValidationError("Ammessi solo lettere, cifre, '.', '-' e '_' (massimo 32).")
        return value

    def _is_italian(self, data):
        country = data.get("country_code")
        if country is None and self.instance is not None:
            country = self.instance.country_code
        return (country or "IT").upper() == "IT"

    def _validate_fiscal_ids(self, data):
        tax_code = (data.get("tax_code") or "").strip()
        vat_number = (data.get("vat_number") or "").strip()
        errors = {}
        if self._is_italian(data):
            if tax_code and not (PERSON_TAX_CODE_RE.fullmatch(tax_code) or NUMERIC_TAX_CODE_RE.fullmatch(tax_code)):
                errors["tax_code"] = (
                    "Codice fiscale non valido: 16 caratteri per le persone fisiche, 11 cifre per le società."
                )
            if vat_number and not VAT_NUMBER_RE.fullmatch(vat_number):
                errors["vat_number"] = "Partita IVA non valida: servono 11 cifre."
        else:
            if tax_code and not tax_code.isalnum():
                errors["tax_code"] = "Solo lettere e cifre."
            if vat_number and not vat_number.isalnum():
                errors["vat_number"] = "Solo lettere e cifre."
        if errors:
            raise serializers.ValidationError(errors)

    def validate_comune_code(self, value):
        if not value:
            return value
        if len(value) > 6 or not value.isalnum():
            raise serializers.ValidationError("Massimo 6 caratteri alfanumerici.")
        return value

    def validate_conferitore(self, value):
        if not value:
            return value
        if value not in {"S", "N", "Y"}:
            raise serializers.ValidationError("Valori ammessi: S, N o Y.")
        return value

    MERGED_FIELDS = (
        "first_name", "middle_name", "last_name", "full_name", "tax_code", "vat_number", "country_code",
        "customer_type", "street_type", "street_name", "street_number", "street_snc", "address",
    )

    def _merged(self, data):
        """Current instance values overlaid with the incoming (possibly partial) data."""
        if self.instance is None:
            return dict(data)
        merged = {field: getattr(self.instance, field) for field in self.MERGED_FIELDS}
        merged.update(data)
        return merged

    def validate(self, data):
        """Validate creates and (partial) updates against the merged record.

        - fiscal ids: Italian CF = 16 chars (person) or 11 digits (company), P.IVA = 11 digits.
          Checksums never block a save: they are reported by ``data_quality``.
        - customer_type, when not given but a CF or P.IVA is: 2 (company) with a P.IVA or a numeric
          CF, otherwise 1. Without either (e.g. quick_create) it stays empty.
        - names: persons need first and last name, companies a company name.
        - address: required, unless ``quick_create`` (completed later, flagged by data_quality).
        - ``extra`` is merged into the stored value, never replaced (it holds legacy data).
        - no external geocoding on save (address suggestions are an explicit, separate request).
        """
        # quick_create only on creation: on an update it allowed wiping the address.
        quick_create = bool(data.pop("quick_create", False)) and self.instance is None
        merged = self._merged(data)
        # Fiscal ids are checked on the merged record when any of them (or the country) changes:
        # a PATCH of the country alone must not leave an id that is invalid for it. Unrelated
        # edits do not re-validate legacy ids (data_quality reports them).
        if self.instance is None or any(field in data for field in ("tax_code", "vat_number", "country_code")):
            self._validate_fiscal_ids(merged)

        tax_code = (merged.get("tax_code") or "").strip()
        vat_number = (merged.get("vat_number") or "").strip()
        is_company = bool(vat_number) or bool(NUMERIC_TAX_CODE_RE.fullmatch(tax_code))
        if data.get("customer_type") is None and (tax_code or vat_number):
            if self.instance is None or "tax_code" in data or "vat_number" in data:
                data["customer_type"] = CUSTOMER_TYPE_COMPANY if is_company else CUSTOMER_TYPE_PERSON

        extra = dict(self.instance.extra or {}) if self.instance is not None else {}
        incoming_extra = data.get("extra")
        if isinstance(incoming_extra, dict):
            extra.update(incoming_extra)
        for legacy_key in ("legacy_id", "legacy_code", "customer_type", "customer_flag"):
            if data.get(legacy_key):
                extra[legacy_key] = data[legacy_key]
        extra.pop("address_validation", None)  # stale output of the removed on-save geocoding
        data["extra"] = extra

        name_fields = ("first_name", "middle_name", "last_name")
        # Persons only: a company's full_name is its business name (a PATCH of the contact's
        # first name turned "Oleificio Rossi S.r.l." into "Mario").
        merged_type = data.get("customer_type", merged.get("customer_type"))
        is_company_record = merged_type == CUSTOMER_TYPE_COMPANY or is_company
        if not is_company_record and any(field in data for field in name_fields) and any(merged.get(field) for field in name_fields):
            data["full_name"] = " ".join(
                str(merged.get(field) or "").strip() for field in name_fields if str(merged.get(field) or "").strip()
            )[:200] or merged.get("full_name", "")
            merged["full_name"] = data["full_name"]

        street_fields_changed = any(field in data for field in ("street_type", "street_name", "street_number", "street_snc"))
        if street_fields_changed:
            # rebuilt from the structured fields; without a street name it is empty ("Via" alone is no address)
            street_name = (merged.get("street_name") or "").strip()
            if street_name:
                street_number = "SNC" if merged.get("street_snc") else (merged.get("street_number") or "")
                address = " ".join(part for part in (merged.get("street_type") or "", street_name, street_number) if part).strip()
            else:
                address = ""
            data["address"] = address[:255]
            merged["address"] = data["address"]

        if vat_number or NUMERIC_TAX_CODE_RE.fullmatch(tax_code):
            if not str(merged.get("full_name") or "").strip():
                raise serializers.ValidationError({"full_name": "Ragione sociale richiesta per le società."})
        elif not str(merged.get("first_name") or "").strip() or not str(merged.get("last_name") or "").strip():
            raise serializers.ValidationError(
                {"non_field_errors": "Per le persone fisiche servono nome e cognome."}
            )

        if not quick_create:
            street_name = (merged.get("street_name") or "").strip()
            has_number = bool((merged.get("street_number") or "").strip() or merged.get("street_snc"))
            address_field = (merged.get("address") or "").strip()
            if not street_name and not address_field:
                raise serializers.ValidationError(
                    {"address": "Manca l'indirizzo: indica via e numero civico (o SNC)."}
                )
            # the number is checked on the structured fields once they change: the address rebuilt is never empty
            if street_name and not has_number and (street_fields_changed or not address_field):
                raise serializers.ValidationError(
                    {"address": "Manca il numero civico: indicalo oppure scegli SNC."}
                )

        return data

    def get_data_quality(self, obj):
        return data_quality(obj)

    STAFF_ONLY = ("sian_subject_code", *EINVOICE_FIELDS, "is_olive_trader", "is_oil_operator", "vat_regime")
    # What the tablet and the forklift read, nested payloads included: who the customer is and where,
    # nothing else (GDPR art. 5 c. 1 lett. c, minimisation). Any other field is the office's.
    OPERATIONAL_FIELDS = ("id", "customer_number", "first_name", "middle_name", "last_name", "full_name", "city", "province")

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if reader_is_staff(self):
            return data
        return {name: data[name] for name in self.OPERATIONAL_FIELDS}

    def get_fields(self):
        fields = super().get_fields()
        if not reader_is_staff(self):
            for name in self.STAFF_ONLY:
                fields.pop(name, None)
        return fields

    class Meta:
        model = Customer
        fields = [
            "id",
            "customer_number",
            "legacy_id",
            "legacy_code",
            "first_name",
            "middle_name",
            "last_name",
            "full_name",
            "tax_code",
            "vat_number",
            "phone",
            "mobile",
            "residence",
            "city",
            "postal_code",
            "province",
            "comune_code",
            "country_code",
            "birth_date",
            "customer_type",
            "customer_flag",
            "is_member",
            "conferitore",
            "badge",
            "address",
            "street_type",
            "street_name",
            "street_number",
            "street_snc",
            "email",
            "extra",
            "data_quality",
            "quick_create",
            "consent_email",
            "consent_sms",
            "consent_updated_at",
            "preferred_language",
            "reminders_opt_out",
            "reminders_opt_out_at",
            "sian_subject_code",
            *EINVOICE_FIELDS,
            "is_olive_trader",
            "is_oil_operator",
            "vat_regime",
            "created_at",
            "version",
        ]
        # consents, objection to the reminders, SIAN subject code and VAT regime have their own
        # audited endpoints; version is the If-Match of an edit
        read_only_fields = [
            "consent_email", "consent_sms", "consent_updated_at", "preferred_language", "reminders_opt_out",
            "reminders_opt_out_at", "sian_subject_code", "einvoice_checked_at", "vat_regime", "version",
        ]
        extra_kwargs = {
            "tax_code": {"validators": []},
            "vat_number": {"validators": []},
            # one customer per number: services.customers answers 409 customer_number_taken
            "customer_number": {"required": False, "allow_blank": True, "validators": []},
            # computed from first/middle/last name for people; required for companies in validate()
            "full_name": {"required": False},
        }


# The per-customer badges of compliance and credits on weighings and partite, for the office only:
# the views compute them once per page (``staff_summaries_context``), the serializers read the context.
STAFF_READER = "staff_reader"
COMPLIANCE_BADGES = "compliance_badges"
CREDIT_SUMMARIES = "credit_summaries"
STAFF_ONLY_FIELDS = ("compliance", "customer_credit")
JOINABLE_PARTITE = "joinable_partite"


def staff_summaries_context(request, customer_ids, *, staff=None) -> dict:
    """The serializer context of a page of weighings or partite: whether the reader is STAFF
    (``staff``, or read from the request's user) and, for the STAFF, ``compliance.badges`` and
    ``credits.summaries`` of the page's customers (one call each, never one per row)."""
    if staff is None:
        from .permissions import STAFF, has_role

        staff = request is not None and has_role(request.user, *STAFF)
    context = {STAFF_READER: bool(staff)}
    if request is not None:
        context["request"] = request
    if staff:
        from .services import compliance, credits

        ids = sorted({customer_id for customer_id in customer_ids if customer_id is not None})
        context[COMPLIANCE_BADGES] = compliance.badges(ids) if ids else {}
        context[CREDIT_SUMMARIES] = credits.summaries(ids) if ids else {}
    return context


class StaffSummariesViewMixin:
    """For the viewsets of weighings and partite: every serializer built to render objects
    (not to validate a body) gets ``staff_summaries_context`` of those objects; the role is
    read once per request."""

    def reader_is_staff(self):
        if not hasattr(self, "_reader_is_staff"):
            from .permissions import STAFF, has_role

            self._reader_is_staff = has_role(self.request.user, *STAFF)
        return self._reader_is_staff

    def summaries_context(self, objects) -> dict:
        return staff_summaries_context(self.request, [obj.customer_id for obj in objects], staff=self.reader_is_staff())

    def get_serializer(self, *args, **kwargs):
        instance = args[0] if args else kwargs.get("instance")
        if instance is not None and "data" not in kwargs:
            many = kwargs.get("many", False)
            if many and not isinstance(instance, list):
                instance = list(instance)  # a queryset: evaluated once, here
                args = (instance, *args[1:]) if args else args
                if not args:
                    kwargs["instance"] = instance
            context = kwargs.pop("context", None) or self.get_serializer_context()
            context.update(self.summaries_context(instance if many else [instance]))
            kwargs["context"] = context
        else:
            kwargs.setdefault("context", self.get_serializer_context())
            kwargs["context"].setdefault(STAFF_READER, self.reader_is_staff())
        return super().get_serializer(*args, **kwargs)


def reader_is_staff(serializer) -> bool:
    """Whether ``serializer`` is read by the office (STAFF), once per serializer: from the
    context's ``staff_reader`` when the view set it, else from the request's user (a query); no
    request (a payload built by a service): not staff."""
    if not hasattr(serializer, "_staff_reader"):
        staff = serializer.context.get(STAFF_READER)
        if staff is None:
            from .permissions import STAFF, has_role

            request = serializer.context.get("request")
            staff = request is not None and has_role(request.user, *STAFF)
        serializer._staff_reader = bool(staff)
    return serializer._staff_reader


class StaffReaderMixin:
    """``_reader_is_staff()``, once per serializer (with many=True one child serializes every
    row): from the context's ``staff_reader`` when the view set it, else from the request's
    user (a query). ``get_fields`` drops STAFF_ONLY_FIELDS for anyone else."""

    def _reader_is_staff(self):
        return reader_is_staff(self)

    staff_only_fields = STAFF_ONLY_FIELDS

    def get_fields(self):
        fields = super().get_fields()
        if not self._reader_is_staff():
            for name in self.staff_only_fields:
                fields.pop(name, None)
        return fields

    def get_compliance(self, obj):
        return list(self.context.get(COMPLIANCE_BADGES, {}).get(obj.customer_id, []))

    def get_customer_credit(self, obj):
        return self.context.get(CREDIT_SUMMARIES, {}).get(obj.customer_id)


class QueueTicketSerializer(StaffReaderMixin, serializers.ModelSerializer):
    customer = CustomerSerializer(read_only=True)
    campaign = serializers.SlugRelatedField(slug_field="label", read_only=True)
    weighings = serializers.PrimaryKeyRelatedField(many=True, read_only=True)
    batch = serializers.SerializerMethodField()
    # the moves the UI may offer (services.queue.TRANSITIONS); status changes only through them
    allowed_transitions = serializers.SerializerMethodField()
    provenance = serializers.SerializerMethodField()
    charges_closed_at = serializers.DateTimeField(read_only=True)
    # charge lines exist or the charges are closed (no amounts: every queue operator sees it)
    has_charges = serializers.SerializerMethodField()
    settlement = serializers.SerializerMethodField()
    # office only (StaffReaderMixin): the badges and the credit of the partita's customer
    compliance = serializers.SerializerMethodField()
    customer_credit = serializers.SerializerMethodField()
    # the booking the partita comes from (code, slot and its line), null without one
    booking = serializers.SerializerMethodField()

    def get_booking(self, obj):
        booking = obj.booking if obj.booking_id else None
        if booking is None:
            return None
        return {"id": booking.id, "code": booking.code, "line_id": booking.slot.line_id,
                "slot_starts_at": serializers.DateTimeField().to_representation(booking.slot.starts_at)}

    def get_has_charges(self, obj):
        if obj.charges_closed_at is not None:
            return True
        annotated = getattr(obj, "has_charge_lines", None)  # QueueTicketViewSet's Exists: no query per row
        return bool(annotated) if annotated is not None else obj.charges.exists()

    def get_allowed_transitions(self, obj):
        from .services.queue import allowed_transitions

        return allowed_transitions(obj)
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all(), write_only=True
    )

    def get_batch(self, obj):
        try:
            batch = obj.batch
        except MillingBatch.DoesNotExist:
            return None
        return MillingBatchSerializer(batch).data

    def get_provenance(self, obj):
        from .services.partita import provenance_of

        return provenance_of(obj)

    def get_settlement(self, obj):
        from .services.molenda import status_after_undo

        # the delivery is the office's: no debt status on the tablet (fase-2-pagamenti-e-limiti.md §2.9)
        if not self._reader_is_staff():
            return None
        try:
            settlement = obj.settlement
        except OilSettlement.DoesNotExist:
            return None
        return {
            "payment_mode": settlement.payment_mode,
            "molenda_kg": _decimal_text(settlement.molenda_kg),
            "oil_returned_kg": _decimal_text(settlement.oil_returned_kg),
            "amount_due_cash": _decimal_text(settlement.amount_due_cash),
            "delivered_at": serializers.DateTimeField().to_representation(settlement.delivered_at),
            # the undo of the delivery reopens the charges it closed
            "charges_closed_by_delivery": settlement.charges_closed_by_delivery,
            # where the undo of the delivery leaves the partita, by the undo's own rule
            "status_after_undo": status_after_undo(settlement),
        }

    def validate(self, attrs):
        # a partita with deliveries: its customer is theirs and its kilos are their total
        instance = self.instance
        if instance is not None and instance.account == QueueTicket.ACCOUNT_OWN and "customer" in attrs:
            # the mill's own partita has no customer (queue_ticket_account_customer)
            raise serializers.ValidationError({"customer_id": "Una partita conto proprio non ha un cliente."})
        if instance is not None and instance.weighings.exists():
            if "customer" in attrs and attrs["customer"] != instance.customer:
                raise serializers.ValidationError({"customer_id": "La partita contiene pesate di questo cliente: non si può cambiare cliente."})
            if "olives_kg" in attrs and attrs["olives_kg"] != instance.olives_kg:
                raise serializers.ValidationError({"olives_kg": "Il peso della partita è la somma delle sue pesate."})
        return attrs

    class Meta:
        model = QueueTicket
        fields = [
            "id",
            "customer",
            # "third_party" (customer set) or "own" (the mill's, customer null), read-only
            "account",
            "weighings",
            "batch",
            "customer_id",
            "status",
            "allowed_transitions",
            "queue_number",
            "position",
            "campaign",
            "olives_kg",
            "milling_due_date",
            "provenance",
            "charges_closed_at",
            "has_charges",
            "settlement",
            "compliance",
            "customer_credit",
            "booking",
            "created_at",
            "updated_at",
        ]
        # numbers and positions come from services.numbering (a client's could collide with the unique
        # (campaign, number)); the account from the services that create the partita
        read_only_fields = ["queue_number", "position", "campaign", "status", "account"]


def _decimal_text(value):
    return None if value is None else str(value)


class MillingBatchSerializer(serializers.ModelSerializer):
    """A milling and its oil, read-only (the queue service writes the oil); quantities as strings."""

    yield_percent = serializers.SerializerMethodField()
    # the tank of a T0B (or own) milling as {id, code, sian_code}
    storage_tank = serializers.SerializerMethodField()
    # the line that milled it ({id, code, name}), named at the start or the completion
    line = serializers.SerializerMethodField()

    def get_yield_percent(self, obj):
        from .services.oil import yield_percent

        return _decimal_text(yield_percent(obj.oil_kg, obj.ticket.olives_kg))

    def get_storage_tank(self, obj):
        if obj.storage_tank_id is None:
            return None
        tank = obj.storage_tank
        return {"id": tank.id, "code": tank.code, "sian_code": tank.sian_code}

    def get_line(self, obj):
        if obj.line_id is None:
            return None
        return {"id": obj.line.id, "code": obj.line.code, "name": obj.line.name}

    class Meta:
        model = MillingBatch
        fields = [
            "id",
            "started_at",
            "completed_at",
            "oil_kg",
            "oil_liters",
            "oil_density_kg_per_l",
            "oil_measured_unit",
            "yield_percent",
            "oil_yield_l_per_kg",
            "notes",
            "sian_mode",
            "storage_tank",
            "line",
            "version",  # If-Match of PATCH /milling-batches/{id}/
        ]
        read_only_fields = fields


# StorageTankSerializer and TankMovementSerializer: in oilmill.views.tanks.


class WeighingConfigurationSerializer(serializers.ModelSerializer):
    class Meta:
        model = WeighingConfiguration
        fields = [
            "id",
            "box_tare_kg",
            "single_box_weight_limit_kg",
            "created_at",
            "updated_at",
        ]


# Credentials stored in AppConfiguration: writable, never returned by the API.
APP_SECRET_FIELDS = (
    "oidc_client_secret",
    "notification_smtp_password",
    "notification_sms_auth_token",
)
LOGO_SIGNATURES = (
    (b"\x89PNG\r\n\x1a\n", {".png"}),
    (b"\xff\xd8\xff", {".jpg", ".jpeg"}),
    (b"GIF87a", {".gif"}),
    (b"GIF89a", {".gif"}),
)
LOGO_MAX_BYTES = 2 * 1024 * 1024


def _is_webp(header: bytes) -> bool:
    return header[:4] == b"RIFF" and header[8:12] == b"WEBP"


BRAND_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


class BrandColorField(serializers.CharField):
    """A brand colour of the settings: empty (the default palette) or ``#rrggbb``, saved in lower case."""

    default_error_messages = {"invalid": "Colore non valido: usa il formato #rrggbb."}

    def __init__(self, **kwargs):
        kwargs.setdefault("required", False)
        kwargs.setdefault("allow_blank", True)
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if not BRAND_COLOR_RE.fullmatch(value):
            self.fail("invalid")
        return value.lower()


class AppConfigurationSerializer(serializers.ModelSerializer):
    mill_logo_url = serializers.SerializerMethodField(read_only=True)
    brand_color_primary = BrandColorField()
    brand_color_secondary = BrandColorField()
    brand_color_background = BrandColorField()
    brand_color_highlight = BrandColorField()
    brand_color_text = BrandColorField()
    # the colours set only, as the public GET returns them: one key for every role
    brand_colors = serializers.SerializerMethodField()
    oidc_client_secret_is_set = serializers.SerializerMethodField()
    # the SSO settings come from OILMILL_OIDC_* and are rewritten at every start
    sso_managed_by_env = serializers.SerializerMethodField()
    notification_smtp_password_is_set = serializers.SerializerMethodField()
    notification_sms_auth_token_is_set = serializers.SerializerMethodField()

    def get_mill_logo_url(self, obj):
        if not obj.mill_logo:
            return ""
        request = self.context.get("request")
        if request is not None:
            from .public_payloads import public_absolute_url

            return public_absolute_url(request, obj.mill_logo.url)
        return obj.mill_logo.url

    def get_brand_colors(self, obj):
        return obj.brand_colors()

    def get_oidc_client_secret_is_set(self, obj):
        return bool(obj.oidc_client_secret)

    def get_sso_managed_by_env(self, obj):
        return sso.managed_by_environment()

    def validate_oidc_provider_url(self, value):
        if value and not sso.plain_issuer(sso.issuer_of(value)):
            raise serializers.ValidationError("Indica l'issuer del provider: un URL http(s) senza parametri, frammento o spazi.")
        if sso.transport_error(sso.issuer_of(value)):
            # in clear text anyone on the network could forge the tokens
            raise serializers.ValidationError(
                "Il provider SSO deve usare https (su una LAN fidata: OILMILL_OIDC_ALLOW_INSECURE_ISSUER=true)."
            )
        return value

    def validate_oidc_role_map(self, value):
        try:
            return sso.clean_role_map(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from None

    def validate_oidc_scopes(self, value):
        try:
            return sso.clean_scopes(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from None

    def validate_oidc_login_redirect_url(self, value):
        try:
            return sso.clean_login_redirect(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from None

    # the mill's legal data (the sender of the DDT): an Italian VAT number and tax code
    def validate_vat_number(self, value):
        value = (value or "").replace(" ", "")
        if value and not VAT_NUMBER_RE.fullmatch(value):
            raise serializers.ValidationError("Partita IVA non valida: servono 11 cifre.")
        return value

    def validate_tax_code(self, value):
        value = (value or "").strip().upper()
        if value and not (PERSON_TAX_CODE_RE.fullmatch(value) or NUMERIC_TAX_CODE_RE.fullmatch(value)):
            raise serializers.ValidationError(
                "Codice fiscale non valido: 16 caratteri per le persone fisiche, 11 cifre per le società."
            )
        return value

    def to_internal_value(self, data):
        # the mill's FatturaPA codes and IBAN in upper case without spaces, before the model's validators
        if hasattr(data, "get"):
            cleaned = {key: data.get(key).replace(" ", "").upper()
                       for key in ("fiscal_regime_code", "rea_office", "iban", "sdi_recipient_code", "seat_province",
                                   "seat_country_code", "seat_postal_code")
                       if isinstance(data.get(key), str)}
            if isinstance(data.get("pec"), str):
                cleaned["pec"] = data.get("pec").strip()
            if cleaned:
                data = data.copy()
                for key, value in cleaned.items():
                    data[key] = value
        return super().to_internal_value(data)

    def get_notification_smtp_password_is_set(self, obj):
        return bool(obj.notification_smtp_password)

    def get_notification_sms_auth_token_is_set(self, obj):
        return bool(obj.notification_sms_auth_token)

    def validate(self, attrs):
        # the usual range of the yield: a PATCH may send one bound, the other is the stored one
        minimum = attrs.get("yield_warning_min_percent", getattr(self.instance, "yield_warning_min_percent", None))
        maximum = attrs.get("yield_warning_max_percent", getattr(self.instance, "yield_warning_max_percent", None))
        if minimum is not None and maximum is not None and minimum > maximum:
            field = "yield_warning_min_percent" if "yield_warning_min_percent" in attrs else "yield_warning_max_percent"
            raise serializers.ValidationError({field: "Il minimo della resa non può superare il massimo."})
        return attrs

    def validate_mill_logo(self, value):
        """Raster images only: an uploaded SVG/HTML is served from the backend origin and
        could run script in the browser of whoever opens it (privilege escalation)."""
        if not value:
            return value
        if value.size > LOGO_MAX_BYTES:
            raise serializers.ValidationError("Logo troppo grande (massimo 2 MB).")
        name = (value.name or "").lower()
        extension = name[name.rfind("."):] if "." in name else ""
        header = value.read(12)
        value.seek(0)
        allowed = (_is_webp(header) and extension == ".webp") or any(
            header.startswith(signature) and extension in extensions for signature, extensions in LOGO_SIGNATURES
        )
        if not allowed:
            raise serializers.ValidationError("Formato logo non ammesso: usare PNG, JPEG, WebP o GIF.")
        # the PDFs and every browser decode it; a domain error, it answers alone whatever the other fields
        images.check_size(value, field="mill_logo")
        return value

    def update(self, instance, validated_data):
        # Secrets are write-only: an empty value (what the UI sends when untouched) keeps the stored one.
        for field in APP_SECRET_FIELDS:
            if validated_data.get(field, None) == "":
                validated_data.pop(field)
        return super().update(instance, validated_data)

    class Meta:
        model = AppConfiguration
        fields = [
            "id",
            "mill_name",
            "mill_logo",
            "mill_logo_url",
            *AppConfiguration.BRAND_COLOR_FIELDS.values(),
            "brand_colors",
            "legal_name",
            "registered_office",
            "plant_address",
            "vat_number",
            "tax_code",
            *MILL_EINVOICE_FIELDS,
            "oidc_enabled",
            "oidc_provider_url",
            "oidc_client_id",
            "oidc_client_secret",
            "oidc_callback_url",
            "oidc_login_redirect_url",
            "oidc_group_attribute",
            "oidc_scopes",
            "oidc_role_map",
            "oidc_default_role",
            "oidc_allow_local_login",
            "oidc_auto_create_users",
            "sso_managed_by_env",
            "milling_due_days",
            "milling_capacity",
            "expected_weighing_to_queue_minutes",
            "expected_queue_to_milling_minutes",
            "expected_milling_minutes",
            "expected_kg_per_hour",
            "expected_kg_per_day",
            "member_price_per_kg",
            "non_member_price_per_kg",
            "oil_density_kg_per_l",
            "expected_yield_percent",
            "yield_warning_min_percent",
            "yield_warning_max_percent",
            "audit_history_days",
            "archived_view_mode",
            "archived_view_limit",
            "auto_enqueue_validated_weighings",
            "partita_join_mode",
            "public_queue_carousel_enabled",
            "public_queue_max_cards_per_page",
            "public_queue_carousel_seconds",
            "notification_email_enabled",
            "notification_smtp_host",
            "notification_smtp_port",
            "notification_smtp_username",
            "notification_smtp_password",
            "notification_smtp_use_tls",
            "notification_from_email",
            "notification_sms_enabled",
            "notification_sms_webhook_url",
            "notification_sms_auth_token",
            "notification_sms_sender",
            "oidc_client_secret_is_set",
            "notification_smtp_password_is_set",
            "notification_sms_auth_token_is_set",
        ]
        extra_kwargs = {
            "mill_logo": {"required": False, "allow_null": True},
            # a duration of 0 would be the estimates' configured minutes as they are
            **{field: {"min_value": 1} for field in ("expected_weighing_to_queue_minutes", "expected_queue_to_milling_minutes",
                                                      "expected_milling_minutes")},
            **{field: {"write_only": True, "required": False, "allow_blank": True} for field in APP_SECRET_FIELDS},
        }


PRICE_PER_KG = {"max_digits": 10, "decimal_places": 4}  # Weighing.applied_price_per_kg (€/q.le / 100)


class WeighingSerializer(StaffReaderMixin, serializers.ModelSerializer):
    """A weighing for the intake and office pages, never public; the price and the summaries for the office only."""

    customer = CustomerSerializer(read_only=True)
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all(), write_only=True, required=False, allow_null=True
    )
    validated_by_username = serializers.CharField(source="validated_by.username", read_only=True, default=None)
    queue_ticket_id = serializers.IntegerField(source="queue_ticket.id", read_only=True, default=None)
    queue_ticket_number = serializers.IntegerField(source="queue_ticket.queue_number", read_only=True, default=None)
    queue_ticket_status = serializers.CharField(source="queue_ticket.status", read_only=True, default=None)
    applied_price_per_kg = serializers.DecimalField(**PRICE_PER_KG, allow_null=True, required=False)
    provenance = serializers.SerializerMethodField()
    receipt_number = serializers.SerializerMethodField()
    public_token = serializers.SerializerMethodField()
    customer_document = serializers.SerializerMethodField()
    # whether the reader may write the customer's document now (the rules of its PUT)
    customer_document_editable = serializers.SerializerMethodField()
    compliance = serializers.SerializerMethodField()
    customer_credit = serializers.SerializerMethodField()
    # [{id, queue_number, status, same_day}] or null: computed for the page by the view (services.queue)
    joinable_partite = serializers.SerializerMethodField()
    # the milling price is the office's: the forklift records weights only
    staff_only_fields = (*STAFF_ONLY_FIELDS, "applied_price_per_kg", "price_source")

    def get_joinable_partite(self, obj):
        joinable = self.context.get(JOINABLE_PARTITE)
        if joinable is None:
            from .services.queue import joinable_partite

            joinable = joinable_partite([obj])
        return joinable.get(obj.id)

    def get_customer_document(self, obj):
        date = obj.customer_document_date
        return {"number": obj.customer_document_number, "date": date.isoformat() if date else None}

    def get_customer_document_editable(self, obj):
        from .services.compliance import customer_document_editable

        return customer_document_editable(obj, self._reader_role())

    def _reader_role(self):
        """The reader's role, once per serializer (with many=True one child serializes every row)."""
        if not hasattr(self, "_role"):
            from .permissions import user_role

            request = self.context.get("request")
            self._role = user_role(request.user) if request is not None else None
        return self._role

    def get_provenance(self, obj):
        return {
            "cultivar": obj.cultivar.name if obj.cultivar_id else None,
            "cultivar_id": obj.cultivar_id,
            "harvest_date": obj.harvest_date.isoformat() if obj.harvest_date else None,
            "harvest_method": obj.harvest_method,
            "is_organic": obj.is_organic,
            "certification": obj.certification,
            "certification_name": obj.certification_name,
            "parcels_count": len(obj.parcels.all()),  # prefetched by the list
        }

    def get_receipt_number(self, obj):
        try:
            return obj.receipt.number
        except DeliveryReceipt.DoesNotExist:
            return None

    def get_public_token(self, obj):
        try:
            link = obj.public_link
        except PublicLink.DoesNotExist:
            return None
        return link.token if link.revoked_at is None else None

    def validate(self, attrs):
        instance = getattr(self, "instance", None)
        if instance is not None and "customer" in attrs and attrs["customer"] != instance.customer:
            if instance.is_validated:
                raise serializers.ValidationError({
                    "customer_id": "Non puoi cambiare il cliente di una pesata gia validata."
                })
            if instance.queue_ticket_id is not None:
                # a partita holds the deliveries of one customer only
                raise serializers.ValidationError({
                    "customer_id": "La pesata è in coda in una partita: toglila dalla coda prima di cambiare cliente."
                })
        return attrs

    class Meta:
        model = Weighing
        fields = [
            "id",
            "customer",
            "customer_id",
            "source",
            "source_ref",
            "occurred_at",
            "gross_kg",
            "box_count",
            "net_kg",
            "applied_price_per_kg",
            "price_source",
            "tare_kg",
            "movement_type",
            "raw",
            "is_validated",
            "validated_at",
            "validated_by_username",
            "queue_ticket_id",
            "queue_ticket_number",
            "queue_ticket_status",
            "provenance",
            "receipt_number",
            "public_token",
            "customer_document",
            "customer_document_editable",
            "compliance",
            "customer_credit",
            "joinable_partite",
            # "third_party" or "own", and when an olive trader acquired the olives (DM 18/9/2024: six hours)
            "account",
            "trader_acquired_at",
            "created_at",
            "version",
        ]
        # Validation only through the validate/invalidate actions; device fields only through
        # /ingest/ (a session could otherwise write "scale_device" records and their refs);
        # version: the If-Match of the writes (models.VersionedModel).
        read_only_fields = ["is_validated", "validated_at", "gross_kg", "box_count", "source", "source_ref", "raw", "version",
                            "account", "trader_acquired_at", "price_source"]


class KgField(serializers.DecimalField):
    """Kilograms to the gram, never negative. Devices send floats (412.50000000001):
    rounded to the gram instead of rejecting the whole batch."""

    def __init__(self, **kwargs):
        kwargs.setdefault("max_digits", 10)
        kwargs.setdefault("decimal_places", 3)
        kwargs.setdefault("min_value", Decimal("0"))
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        if isinstance(data, bool):
            self.fail("invalid")
        try:
            data = Decimal(str(data).strip()).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
        except (ArithmeticError, ValueError, TypeError):
            self.fail("invalid")
        return super().to_internal_value(data)


class WeighingManualCreateSerializer(serializers.ModelSerializer):
    """Serializer for manually creating weighings — customer is required."""
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all()
    )
    gross_kg = KgField(required=False, allow_null=True)
    box_count = serializers.IntegerField(required=False, min_value=1, max_value=999)
    tare_confirmed = serializers.BooleanField(required=False, default=False)
    applied_price_per_kg = serializers.DecimalField(**PRICE_PER_KG, required=False, allow_null=True)

    class Meta:
        model = Weighing
        fields = [
            "customer_id",
            "occurred_at",
            "gross_kg",
            "net_kg",
            "applied_price_per_kg",
            "tare_kg",
            "box_count",
            "tare_confirmed",
            "movement_type",
        ]
        extra_kwargs = {
            "net_kg": {"required": False, "allow_null": True},
            "tare_kg": {"required": False, "allow_null": True},
            "movement_type": {"default": 1},
        }

    def validate(self, data):
        gross_kg = data.get("gross_kg")
        box_count = data.get("box_count")
        tare_confirmed = data.pop("tare_confirmed", False)
        provided_tare = data.get("tare_kg")

        if gross_kg is None:
            if data.get("net_kg") is None:
                raise serializers.ValidationError("Inserisci il peso lordo o il peso netto della pesata.")
            data["box_count"] = None  # no gross weight: crates cannot be derived
            return data

        gross = gross_kg
        if gross <= 0:
            raise serializers.ValidationError({"gross_kg": "Il peso lordo deve essere maggiore di zero."})

        if provided_tare is not None:
            tare = Decimal(str(provided_tare))
            if tare != ingest.crate_tare(gross)[0] and not tare_confirmed:
                raise serializers.ValidationError(
                    {"tare_confirmed": "Conferma la tara manuale per continuare."}
                )
            data["box_count"] = None  # tare typed by hand: the crate count is unknown
        else:
            tare, data["box_count"] = ingest.crate_tare(gross, box_count=box_count)

        net = gross - tare
        if net <= 0:
            raise serializers.ValidationError(
                {"gross_kg": "Il peso netto dopo la tara deve essere maggiore di zero."}
            )

        data["gross_kg"] = gross
        data["tare_kg"] = Decimal(tare).quantize(Decimal("0.001"))
        data["net_kg"] = Decimal(net).quantize(Decimal("0.001"))
        return data

    def validate_net_kg(self, value):
        if value <= 0:
            raise serializers.ValidationError("Il peso netto deve essere maggiore di zero.")
        return value

    def create(self, validated_data):
        validated_data.setdefault("source", "manual")
        validated_data.setdefault("source_ref", "")
        validated_data.setdefault("raw", {})
        return super().create(validated_data)


class WeighingIngestItemSerializer(serializers.Serializer):
    """One record of the ingest contract, version 2.

    - ``gross_kg``: gross weight (lordo), required;
    - the tare, in order of precedence: ``tare_kg`` (an explicit 0 means "no tare", as the
      forklift sends it), else ``gross_kg - net_kg`` when ``net_kg`` is given, else
      ``box_count`` crates × box tare, else crates computed from the gross weight;
    - ``net_kg`` together with ``tare_kg`` must match ``gross_kg - tare_kg``.
    Version 1 sent only ``net_kg`` carrying the *gross* weight (the K54 "netto" field) and an
    optional ``tare_kg``: still accepted with that meaning.
    """

    source = serializers.CharField(max_length=40)
    source_ref = serializers.CharField(max_length=120, required=False, allow_blank=True)
    occurred_at = serializers.DateTimeField()
    customer_code = serializers.CharField(max_length=32, required=False, allow_blank=True, allow_null=True)
    # bounded: a single load above 100 t is a device error, and its crate count would
    # overflow the column (the record then failed with a 500 forever)
    gross_kg = KgField(required=False, allow_null=True, max_value=Decimal("100000"))
    tare_kg = KgField(required=False, allow_null=True, max_value=Decimal("100000"))
    net_kg = KgField(required=False, allow_null=True, max_value=Decimal("100000"))
    box_count = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=999)
    movement_type = serializers.IntegerField(required=False, default=1, min_value=0, max_value=32767)
    raw = serializers.JSONField(required=False, default=dict)

    def validate_raw(self, value):
        if value is None:
            return {}
        if not isinstance(value, dict):  # the ingest adds its own keys to it: a JSON object
            raise serializers.ValidationError("raw deve essere un oggetto JSON.")
        return value

    def validate(self, attrs):
        gross, tare, net = attrs.get("gross_kg"), attrs.get("tare_kg"), attrs.get("net_kg")
        if gross is None:
            if net is None:
                raise serializers.ValidationError({"gross_kg": "Peso lordo obbligatorio."})
            attrs["gross_kg"], attrs["net_kg"] = net, None  # contract v1: net_kg was the gross weight
            return attrs
        if tare is not None and tare > gross:
            raise serializers.ValidationError({"tare_kg": "La tara supera il peso lordo."})
        if net is not None and net > gross:
            raise serializers.ValidationError({"net_kg": "Il netto supera il peso lordo."})
        if tare is not None and net is not None and gross - tare != net:
            raise serializers.ValidationError({"net_kg": "Lordo, tara e netto non sono coerenti (lordo - tara = netto)."})
        return attrs


class WeighingIngestSerializer(serializers.Serializer):
    records = WeighingIngestItemSerializer(many=True)


class UserProfileSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    first_name = serializers.CharField(source="user.first_name", read_only=True)
    last_name = serializers.CharField(source="user.last_name", read_only=True)
    is_superuser = serializers.BooleanField(source="user.is_superuser", read_only=True)
    auto_close_fullscreen_views = serializers.SerializerMethodField()
    # {field: "admins"|"staff"} of the configurable role fields, for the UI's can()
    policy_roles = serializers.SerializerMethodField()

    def get_auto_close_fullscreen_views(self, obj):
        return obj.get_auto_close_fullscreen_views()

    def get_policy_roles(self, obj):
        # once per serializer: with many=True (the users list) one child serializes every row
        if not hasattr(self, "_policy_roles"):
            from .permissions import policy_groups

            self._policy_roles = policy_groups()
        return dict(self._policy_roles)

    class Meta:
        model = UserProfile
        fields = [
            "id",
            "username",
            "email",
            "first_name",
            "last_name",
            "is_superuser",
            "notification_preferences",
            "auto_close_fullscreen_views",
            "role",
            "is_active",
            "policy_roles",
            "created_at",
        ]


class CreateUserSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(min_length=8, write_only=True)
    first_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    email = serializers.EmailField(required=False, allow_blank=True)
    role = serializers.ChoiceField(choices=UserProfile.ROLE_CHOICES, default=UserProfile.ROLE_VIEWER)

    def validate(self, data):
        candidate = User(
            username=data.get("username", ""),
            first_name=data.get("first_name", ""),
            last_name=data.get("last_name", ""),
            email=data.get("email", ""),
        )
        try:
            validate_password(data["password"], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from None
        return data


class ScaleConfigurationSerializer(serializers.ModelSerializer):
    class Meta:
        model = ScaleConfiguration
        fields = [
            "id",
            "transport_mode",
            "scale_host",
            "scale_port",
            "listen_host",
            "serial_port",
            "baudrate",
            "parity",
            "data_bits",
            "stop_bits",
            "only_stable",
            "updated_at",
        ]
