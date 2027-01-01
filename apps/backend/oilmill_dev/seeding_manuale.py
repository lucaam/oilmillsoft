"""The profile of the user manual's screenshots (``manage.py seed_e2e --manuale``): the E2E dataset plus the
cooperative, the own account, the mill's lots and the counter, the by-products, two lines with their bookings,
the previous campaign, fixed public links, e-invoices and SIAN drafts, all through the domain services. Names
are invented (the E2E dataset's renamed, usernames included), tax codes and VAT numbers valid in form only, the SSO
provider an example. It turns global rules on (cooperative, bookings, two lines): never on the E2E suite's stack."""

import hashlib
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection, transaction
from django.db.models import Max, Value
from django.db.models.functions import Replace
from django.utils import timezone

from oilmill.models import (
    AdminPolicy,
    AppConfiguration,
    BookingCalendar,
    Campaign,
    CategoryLabelText,
    Customer,
    EInvoice,
    LabelTemplate,
    MillingBatch,
    OliveIntake,
    OriginLabelText,
    PackagingFormat,
    PriceList,
    PriceListItem,
    ProcessingLine,
    PublicLink,
    QueueTicket,
    RegulatoryThreshold,
    SianOperation,
    StorageTank,
    TankMovement,
    Weighing,
)
from oilmill.services import (
    booking,
    bottling,
    bulk_oil,
    byproducts,
    compliance,
    cooperative,
    cooperative_settlement,
    labels,
    policy_sections,
    pomace,
    purchases,
    retail,
    spreading,
    stock,
    vegetation_water,
    weighings,
)
from oilmill.services import oil as oil_service
from oilmill.services import queue as queue_service
from oilmill.services.einvoicing import drafts, issue
from oilmill.services.partita import create_partita
from oilmill.services.portal import display_tokens
from oilmill.services.sian import review, submissions

from .seeding import DEFAULT_E2E_PASSWORD, E2E_PRICE_LIST_NAME, _seed_today_at, seed_e2e, wipe_operational_data

User = get_user_model()
D = Decimal

# the value is fixed, the form is the model's: 22 url-safe characters as PublicLink.new_token, 6 digits as
# services.pins.issue_pin
PORTAL_TOKEN = "ManualeAreaCliente2026"
PORTAL_PIN = "246810"
# the reason of the opening stocks, shown as their document
REASON = "Giacenza di inizio campagna"
RESOLUTION = "Delibera del CdA n. 3"
# the threshold with a version ahead (Correggi la soglia, regole amministrative)
FUTURE_THRESHOLD = "COOP_RISTORNO_WITHHOLDING_PERCENT"
SDI_IDS = ("4410001", "4410002", "4410003")
RT_SERIAL = "99MEX000001"
MESSAGES_NS = "http://www.fatturapa.gov.it/sdi/messaggi/v1.0"
# a PDF of one empty page: the archive keeps it, nobody reads it
PDF = (b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj "
       b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
# the usernames on screen (activity log, "updated by", validated by): the E2E accounts take them before the profile
# writes anything, so every copy of a username it stores has them; the captures sign in with them (tests/e2e/authHelper)
MANUAL_USERNAMES = {"e2e.admin": "amministratore", "e2e.office": "ufficio", "e2e.tablet": "tablet",
                    "e2e.forklift": "mulettista", "e2e.viewer": "consultazione", "e2e.link": "utente.sso",
                    "e2e.unverified": "utente.sso.non.verificato"}
# the names on screen of the E2E accounts
ACCOUNT_NAMES = {"e2e.admin": "Amministratore", "e2e.office": "Ufficio", "e2e.tablet": "Tablet della coda",
                 "e2e.forklift": "Mulettista", "e2e.viewer": "Consultazione", "e2e.link": "Utente SSO",
                 "e2e.unverified": "Utente SSO non verificato"}
# the SSO page: an example provider in place of the E2E stack's Dex, until configure_sso writes it again at the
# backend's next start
SSO_EXAMPLE = {"oidc_provider_url": "https://sso.example.it/realms/frantoio",
               "oidc_callback_url": "https://frantoio.example.it/api/v1/auth/oidc/callback/"}
# the rows the routes of the manual name by id: their ids restart after the wipe, the same at every seed
STABLE_IDS = (Weighing, QueueTicket, OliveIntake, EInvoice)

ADDRESS = {"street_type": "Via", "street_name": "degli Esempi", "city": "Corato", "province": "BA",
           "postal_code": "70033", "comune_code": "072020", "country_code": "IT"}
# number, fields: invented people and companies; the codes pass the checksum, nobody owns them
CUSTOMERS = {
    "M1": ("C0101", dict(first_name="Socio", last_name="Prova 1", full_name="Socio Prova 1", tax_code="PRVSCO60C15A662X",
                         vat_regime="private", sian_subject_code="SOGM0001")),
    "M2": ("C0102", dict(first_name="Socio", last_name="Prova 2", full_name="Socio Prova 2", tax_code="PRVSCO62E20A662S",
                         vat_regime="agri_exempt", sian_subject_code="SOGM0002")),
    "M3": ("C0103", dict(first_name="Socio", last_name="Prova 3", full_name="Socio Prova 3", tax_code="PRVSCO58H05A662O",
                         vat_regime="agri_exempt", sian_subject_code="SOGM0003")),
    "M4": ("C0104", dict(first_name="Socio", last_name="Prova 4", full_name="Socio Prova 4", tax_code="PRVSCO55L10A662N",
                         vat_regime="agri_exempt", sian_subject_code="SOGM0004")),
    "SUP": ("C0110", dict(full_name="Fornitore Esempio s.r.l.", customer_type=2, vat_number="07000000013",
                          tax_code="07000000013", vat_regime="ordinary", sian_subject_code="SOGF0001")),
    "BUY": ("C0111", dict(full_name="Oleificio Esempio s.r.l.", customer_type=2, vat_number="07000000021",
                          tax_code="07000000021", vat_regime="ordinary", sian_subject_code="SOGO0001",
                          sdi_recipient_code="AAAAAA1")),
    "RIS": ("C0112", dict(full_name="Ristorante Esempio s.r.l.", customer_type=2, vat_number="07000000039",
                          tax_code="07000000039", vat_regime="ordinary", sdi_recipient_code="AAAAAA2",
                          email="ristorante@example.com")),
    "PLANT": ("C0113", dict(full_name="Sansificio Esempio s.r.l.", customer_type=2, vat_number="07000000047",
                            tax_code="07000000047", vat_regime="ordinary", sian_subject_code="SOGS0001")),
    "AZ": ("C0114", dict(full_name="Azienda agricola Esempio", customer_type=2, vat_number="07000000054",
                         tax_code="07000000054", vat_regime="agri_exempt", sian_subject_code="SOGA0001")),
    "LINE": ("C0115", dict(full_name="Agriturismo Esempio", customer_type=2, vat_number="07000000062",
                           tax_code="07000000062", vat_regime="agri_exempt", sian_subject_code="SOGA0002")),
    "POR": ("C0116", dict(first_name="Cliente", last_name="Prova Portale", full_name="Cliente Prova Portale",
                          tax_code="PRVCLN75D18A662U", vat_regime="private", sian_subject_code="SOGP0001")),
    "SIAN": ("C0117", dict(first_name="Cliente", last_name="Prova Registro", full_name="Cliente Prova Registro",
                           tax_code="STRCLN65B12A662G", vat_regime="private")),
    "SELF": ("C0118", dict(first_name="Cliente", last_name="Prova Autoconsumo", full_name="Cliente Prova Autoconsumo",
                           vat_regime="private")),
}
# the previous campaign, for the comparison at the same date: (days from its 1 July, net kg, oil kg)
PREVIOUS_CAMPAIGN = (
    (98, "1850.000", "296.00"), (103, "2240.000", "369.60"), (109, "1420.000", "241.40"), (114, "3100.000", "527.00"),
    (120, "2675.000", "441.40"), (126, "1980.000", "336.60"), (133, "2410.000", "421.75"), (139, "1760.000", "290.40"),
    (146, "2890.000", "491.30"), (152, "2120.000", "349.80"), (160, "1540.000", "254.10"), (171, "2330.000", "384.45"),
)
PREVIOUS_CUSTOMERS = ("C0006", "C0007", "C0008", "C0010", "C0011", "C0012")


# The named customers of the E2E dataset (oilmill_dev.seeding), as the manual shows them: recognisably invented
# (docs/manuale/STILE.md §9), C0004 a company.
FICTIONAL_CUSTOMERS = {
    "C0001": ("Cliente", "Prova 01", "Cliente Prova 01"),
    "C0002": ("Cliente", "Prova 02", "Cliente Prova 02"),
    "C0003": ("Cliente", "Prova 03", "Cliente Prova 03"),
    "C0004": ("", "", "Società Agricola Prova S.r.l."),
    "C0005": ("Cliente", "Prova 05", "Cliente Prova 05"),
    "C0009": ("Cliente", "Prova 09", "Cliente Prova 09"),
}


def _restart_ids():
    """After the wipe the tables of ``STABLE_IDS`` are empty: their ids start again from 1."""
    with connection.cursor() as cursor:
        for model in STABLE_IDS:
            table = model._meta.db_table
            cursor.execute(
                # a model's table, quoted
                f"SELECT setval(pg_get_serial_sequence(%s, 'id'), COALESCE(MAX(id), 0) + 1, false) FROM {connection.ops.quote_name(table)}",  # noqa: S608
                [table],
            )


def _rename_account(old, new):
    """An account renamed, with the email ensure_user made from its username; another email (the SSO accounts')
    stays. A username already taken fails the seed."""
    user = User.objects.filter(username=old).first()
    if user is None:
        return
    user.username = new
    if user.email == f"{old}@example.com":
        user.email = f"{new}@example.com"
    user.save(update_fields=["username", "email"])


def _accounts_back_to_e2e():
    """The E2E dataset's usernames again, so it finds its accounts. When a standard seed created them meanwhile,
    the accounts left under the manual's names go: they are development data, and two of each would show."""
    for e2e, manual in MANUAL_USERNAMES.items():
        if User.objects.filter(username=e2e).exists():
            User.objects.filter(username=manual).delete()
        else:
            _rename_account(manual, e2e)


@transaction.atomic
def seed_e2e_manuale(password=DEFAULT_E2E_PASSWORD):
    # emptied first, so the ids restart before the E2E dataset takes the first ones
    wipe_operational_data()
    _accounts_back_to_e2e()
    _restart_ids()
    summary = seed_e2e(password=password)
    for e2e, manual in MANUAL_USERNAMES.items():
        _rename_account(e2e, manual)
    summary["users"] = [MANUAL_USERNAMES.get(username, username) for username in summary["users"]]
    summary["manuale"] = _Manuale().run()
    return summary


class _Manuale:
    def __init__(self):
        self.now = timezone.now()
        self.today = timezone.localdate()
        self.campaign_start = Campaign.bounds_for(self.today)[1]
        self.admin = User.objects.get(username=MANUAL_USERNAMES["e2e.admin"])
        self.office = User.objects.get(username=MANUAL_USERNAMES["e2e.office"])
        self.customers = {}
        self.fixed = {}

    def run(self):
        self.settings()
        self.water_containers()
        self.add_customers()
        self.cooperative()
        self.own_account()
        self.third_party_partite()
        self.mill_lots()
        self.counter()
        self.by_products()
        self.queue()
        self.bookings()
        self.previous_campaign()
        self.einvoices()
        self.sian_submission()
        self.future_threshold()
        self.neutral_names()
        self.partite_before_their_milling()
        return {
            "line_choice_ticket": self.fixed["line_choice_ticket"],
            "public_partita_token": self.fixed["public_partita_token"],
            "portal_weighing_token": PORTAL_TOKEN,
            "portal_pin": PORTAL_PIN,
            "member_unvalidated_weighing_id": self.fixed["member_unvalidated_weighing_id"],
            "sian_draft_ticket_id": self.fixed["sian_draft_ticket_id"],
            "selfuse_ticket": self.fixed["selfuse_ticket"],
            "intake_to_value_id": self.fixed["intake_to_value_id"],
            "intake_to_partita_id": self.fixed["intake_to_partita_id"],
            "discarded_invoice_id": self.fixed["discarded_invoice_id"],
            "previous_campaign": self.fixed["previous_campaign"],
        }

    def future_threshold(self):
        """A version not in force yet, the only kind whose value the superuser corrects (Correggi la soglia): the one of
        the migrations is in force from 1 January 2027, this one stays ahead whatever today is."""
        valid_from = date(self.today.year + 2, 1, 1)
        if not RegulatoryThreshold.objects.filter(code=FUTURE_THRESHOLD, valid_from=valid_from).exists():
            compliance.create_threshold({"code": FUTURE_THRESHOLD, "value": "12.50", "valid_from": valid_from.isoformat(),
                                         "source_title": "Esempio di una versione futura",
                                         "notes": "Versione di esempio, non ancora in vigore."}, actor=self.admin)

    def partite_before_their_milling(self):
        """The services stamp a partita with the seed's hour, also one milled hours before: it formed with its last
        weighing, and never after its milling started ("Creata il" of the own partite)."""
        milled = QueueTicket.objects.filter(batch__started_at__isnull=False).select_related("batch")
        for ticket in milled.annotate(last_weighing=Max("weighings__occurred_at")):
            started = ticket.batch.started_at
            formed = min(ticket.last_weighing or started, started)
            if ticket.created_at > formed:
                QueueTicket.objects.filter(pk=ticket.pk).update(created_at=formed)

    def neutral_names(self):
        """The E2E dataset's texts on screen renamed, last: the specs search for them on their own stack."""
        for username, name in ACCOUNT_NAMES.items():
            User.objects.filter(username=MANUAL_USERNAMES[username]).update(first_name=name, last_name="")
        Customer.objects.filter(full_name__startswith="Cliente E2E ").update(
            last_name=Replace("last_name", Value("E2E "), Value("Prova ")),
            full_name=Replace("full_name", Value("Cliente E2E "), Value("Cliente Prova ")))
        # the named customers of the E2E dataset look real in a public manual: invented names, no phone or email
        for number, (first, last, full) in FICTIONAL_CUSTOMERS.items():
            Customer.objects.filter(customer_number=number).update(first_name=first, middle_name="", last_name=last,
                                                                   full_name=full, mobile="", phone="", email="")
        TankMovement.objects.filter(notes="Carico seed E2E").update(notes="Giacenza iniziale")
        PriceList.objects.filter(name=E2E_PRICE_LIST_NAME).update(name="Listino della campagna", notes="")
        MillingBatch.objects.filter(notes__startswith="Seed E2E").update(notes="")

    # --- helpers ------------------------------------------------------------------------------------------

    def at(self, days_ago, hour=9, minute=0):
        """A moment ``days_ago`` (at least 1) days before today, in Europe/Rome."""
        return timezone.make_aware(datetime.combine(self.today - timedelta(days=days_ago), time(hour, minute)))

    def in_campaign(self, days_ago, hour, minutes):
        """``at(days_ago, hour)`` within the current campaign, else ``today_at(minutes)`` (early July)."""
        if self.today - timedelta(days=days_ago) < self.campaign_start:
            return self.today_at(minutes)
        return self.at(days_ago, hour)

    def today_at(self, minutes):
        """A moment of today before the seed, in the order of ``minutes`` (0-240) as the E2E fixtures of today."""
        return _seed_today_at(minutes, self.now)

    def weighing(self, key, customer, kg, occurred_at, *, account=QueueTicket.ACCOUNT_THIRD_PARTY, validate=True, **fields):
        """A delivery of the scale (no service writes one), validated through services.weighings."""
        net = D(kg)
        price = None
        if customer is not None and account == QueueTicket.ACCOUNT_THIRD_PARTY:
            price = weighings.default_price(customer, timezone.localdate(occurred_at))
        row = Weighing.objects.create(
            customer=customer, source="e2e", source_ref=f"manuale-{key}", occurred_at=occurred_at, account=account,
            gross_kg=net + D("40.000"), tare_kg=D("40.000"), net_kg=net, movement_type=1, applied_price_per_kg=price,
            is_validated=False, **fields,
        )
        if validate:
            weighings.validate(row.pk, actor=self.office)
            row.refresh_from_db()
        return row

    def fascicolo(self, customer, campaign=None):
        compliance.update_profile(customer.id, {"fascicolo_status": "present", "fascicolo_checked_on": self.today.isoformat()},
                                  campaign=campaign, actor=self.office)

    def tank(self, code, name, *, sian_code="", liters="5000.00"):
        return StorageTank.objects.create(code=code, name=name, capacity_liters=D(liters), capacity_kg=(D(liters) * D("0.916")).quantize(D("0.01")),
                                          material="Acciaio inox", location="Cantina", status=StorageTank.STATUS_IN_USE,
                                          sian_code=sian_code)

    def complete(self, ticket, *, oil_kg, line, started, ended, destination="t0a", storage=None):
        """The partita milled on ``line`` from minute ``started`` to ``ended`` of today (``today_at``)."""
        queue_service.transition(ticket.id, QueueTicket.STATUS_MILLING, actor=self.office, line_id=line.id,
                                 occurred_at=self.today_at(started))
        queue_service.transition(ticket.id, QueueTicket.STATUS_COMPLETED, actor=self.office, oil_kg=D(oil_kg),
                                 destination=destination, tank_id=storage.id if storage else None,
                                 occurred_at=self.today_at(ended))
        ticket.refresh_from_db()
        return MillingBatch.objects.get(ticket=ticket)

    # --- the mill, its lines and its rules ------------------------------------------------------------------

    def settings(self):
        config = AppConfiguration.get_current()
        values = {
            "legal_name": "Frantoio Esempio s.r.l.", "vat_number": "01234567897", "tax_code": "01234567897",
            "fiscal_regime_code": "RF01", "registered_office": "Via degli Ulivi 1, 70033 Corato (BA)",
            "plant_address": "Contrada Lama 7, 70033 Corato (BA)", "seat_address": "Via degli Ulivi",
            "seat_street_number": "1", "seat_postal_code": "70033", "seat_city": "Corato", "seat_province": "BA",
            "seat_country_code": "IT", "rea_office": "BA", "rea_number": "123456", "liquidation_status": "LN",
            # one milling of the E2E dataset and room for two more: the self-use start finds the capacity free
            "milling_capacity": 3,
            **SSO_EXAMPLE,
        }
        for field, value in values.items():
            setattr(config, field, value)
        config.save()
        # two active lines, each with its booking calendar, their ratios for the pomace and the vegetation water
        self.line1, _ = ProcessingLine.objects.update_or_create(code="L1", defaults={
            "name": "Linea 1", "is_active": True, "extraction_system": ProcessingLine.SYSTEM_CENTRIFUGE_3PH,
            "capacity_t_per_8h": D("16.00"), "vegetation_water_m3_per_t": D("0.900"), "wet_pomace_kg_per_kg": D("0.550")})
        self.line2, _ = ProcessingLine.objects.update_or_create(code="L2", defaults={
            "name": "Linea 2", "is_active": True, "extraction_system": ProcessingLine.SYSTEM_CENTRIFUGE_2PH,
            "capacity_t_per_8h": D("8.00"), "vegetation_water_m3_per_t": D("0.100"), "wet_pomace_kg_per_kg": D("0.800")})
        policy_sections.update("cooperative", {"cooperative_mode": "on", "share_nominal_value": "25.00",
                                               "member_invoice_mode": "member_issues", "ristorno_withholding": "on"},
                               actor=self.admin)
        policy_sections.update("byproducts", {"sian_pomace_percent": "40.00"}, actor=self.admin)
        policy_sections.update("spreading", {"spreading_region": "national"}, actor=self.admin)
        if booking.current_notice() is None:
            booking.publish_notice({"title": "Informativa sulla prenotazione", "body_it": "Testo di esempio dell'informativa.",
                                    "body_en": "Sample text of the notice."}, actor=self.admin)
        policy_sections.update("booking", {"booking_enabled": True, "booking_confirmation": "manual"}, actor=self.admin)

    def water_containers(self):
        # before the millings, whose water goes to the default container; the other one near the 30 days of storage
        default = vegetation_water.create_container({"code": "AV1", "name": "Vasca di stoccaggio 1", "volume_m3": "200.000",
                                                     "is_default": True}, actor=self.admin)
        old = vegetation_water.create_container({"code": "AV2", "name": "Vasca di stoccaggio 2", "volume_m3": "120.000"},
                                                actor=self.admin)
        for container, m3, days in ((default, "12.000", 3), (old, "48.500", 27)):
            vegetation_water.record_movement({"container_id": container.id, "kind": "opening_balance", "m3": m3,
                                              "occurred_at": (self.now - timedelta(days=days)).isoformat(), "reason": REASON},
                                             actor=self.office)

    def add_customers(self):
        for key, (number, fields) in CUSTOMERS.items():
            fields = {"first_name": "", "last_name": "", **fields}
            self.customers[key] = Customer.objects.create(customer_number=number, street_number="1", **ADDRESS, **fields)
        for key in ("SUP", "AZ", "LINE", "POR", "SIAN", "M1", "M2", "M3", "M4"):
            self.fascicolo(self.customers[key])

    # --- 1. the cooperative ---------------------------------------------------------------------------------

    def cooperative(self):
        admitted = (self.today - timedelta(days=400)).isoformat()
        members = []
        for number, key in enumerate(("M1", "M2", "M3", "M4"), start=1):
            member, _warnings = cooperative.admit_member({"customer_id": self.customers[key].id, "number": number,
                                                          "admission_resolution": RESOLUTION, "admission_date": admitted},
                                                         actor=self.admin)
            members.append(member)
        for member, paid in zip(members, ("100.00", "100.00", "50.00", "100.00"), strict=True):
            cooperative.record_share_movement(member.id, {"kind": "subscription", "shares": 4}, actor=self.admin)
            cooperative.record_share_movement(member.id, {"kind": "payment", "amount": paid}, actor=self.admin)
        cooperative.exit_member(members[3].id, {"status": "withdrawn", "exit_date": (self.today - timedelta(days=60)).isoformat(),
                                                "exit_cause": "Recesso per cessata attività",
                                                "exit_resolution": "Delibera del CdA n. 9"}, actor=self.admin)
        cooperative.update_member(members[0].id, {"withholding_eligible": True}, actor=self.admin)
        campaign = Campaign.for_date(self.today)
        for member, hectares, expected in zip(members[:3], ("2.50", "4.00", "1.80"), ("9000.000", "15000.000", "6000.000"),
                                              strict=True):
            cooperative.save_commitment({"member_id": member.id, "campaign_id": campaign.id, "hectares": hectares,
                                         "expected_kg": expected}, actor=self.admin)
        # two validated contributions each (a member's delivery is a contribution by default), the second organic
        deliveries = (("M1", "2200.000", "1800.000"), ("M2", "3400.000", "2950.000"), ("M3", "1250.000", "980.000"))
        for index, (key, first, second) in enumerate(deliveries):
            customer = self.customers[key]
            self.weighing(f"coop-{key}-1", customer, first, self.in_campaign(12 - index, 8, 1 + index))
            self.weighing(f"coop-{key}-2", customer, second, self.in_campaign(5 - index, 8, 4 + index), is_organic=True)
        plan = cooperative_settlement.create_plan({"pools": [
            {"name": "Convenzionale", "method": "per_kg_olives", "unit_price": "0.9000"},
            {"name": "Biologico", "method": "per_kg_olives", "unit_price": "1.1000", "is_organic": True},
        ]}, actor=self.admin)
        cooperative_settlement.compute_plan(plan.id, actor=self.admin)
        cooperative_settlement.approve_plan(plan.id, {}, actor=self.admin)
        balance = plan.settlements.get(kind="balance", member=members[0])
        cooperative_settlement.pay_settlement(balance.id, {"method": "bank_transfer"}, actor=self.admin)
        ristorno = cooperative_settlement.create_ristorno({
            "resolution_date": max(self.today - timedelta(days=2), self.campaign_start).isoformat(),
            "resolution_ref": "Assemblea dei soci",
            "total_amount": "1500.00", "basis": "kg", "capital_percent": "40"}, actor=self.admin)
        cooperative_settlement.allocate_ristorno(ristorno.id, {}, actor=self.admin)
        cooperative_settlement.approve_ristorno(ristorno.id, {}, actor=self.admin)
        # a member's delivery not validated yet: its account (contribution or service) is still to choose
        unvalidated = self.weighing("coop-M2-3", self.customers["M2"], "1640.000", self.today_at(30), validate=False)
        self.fixed["member_unvalidated_weighing_id"] = unvalidated.id

    # --- 2. the own account ---------------------------------------------------------------------------------

    def own_account(self):
        supplier = self.customers["SUP"]
        # a delivery old enough to be listed without its document (from the 16th of the month after)
        policy = AdminPolicy.get_current()
        delivered = self.today - timedelta(days=35)
        while purchases.document_due_day(delivered, policy) > self.today:
            delivered -= timedelta(days=15)
        if delivered < self.campaign_start:  # early July: the delivery is of the previous campaign
            self.fascicolo(supplier, Campaign.for_date(delivered))
        # the contract covers that delivery too, with a second price from three weeks ago
        start = min(self.campaign_start, delivered)
        purchases.create_contract({
            "counterparty_id": supplier.id, "subject": "olives", "price_mode": "per_kg_olives",
            "start_date": start.isoformat(), "end_date": (purchases.add_months(start, 12) - timedelta(days=1)).isoformat(),
            "signed_on": start.isoformat(),
            "prices": [{"unit_price": "0.8000", "valid_from": start.isoformat()},
                       {"unit_price": "0.9000", "valid_from": max(start + timedelta(days=1), self.today - timedelta(days=20)).isoformat()}],
        }, actor=self.admin)
        late = self.weighing("own-late", supplier, "1450.000", timezone.make_aware(datetime.combine(delivered, time(9))),
                             account=QueueTicket.ACCOUNT_OWN)
        documented = self.weighing("own-doc", supplier, "1980.000", self.in_campaign(10, 9, 7), account=QueueTicket.ACCOUNT_OWN)
        to_value = self.weighing("own-value", supplier, "2350.000", self.in_campaign(3, 9, 8), account=QueueTicket.ACCOUNT_OWN)
        to_partita = self.weighing("own-partita", supplier, "1720.000", self.today_at(20), account=QueueTicket.ACCOUNT_OWN)
        # the olives of the mill's own groves (no supplier)
        harvest = [self.weighing("own-harvest-1", None, "860.000", self.in_campaign(1, 8, 2), account=QueueTicket.ACCOUNT_OWN),
                   self.weighing("own-harvest-2", None, "1135.000", self.in_campaign(1, 11, 3), account=QueueTicket.ACCOUNT_OWN)]
        for row in (late, documented):
            intake = OliveIntake.objects.get(weighing=row)
            purchases.price_intake(intake.id, {}, actor=self.office)
            purchases.approve_intake(intake.id, actor=self.admin)
        intake = OliveIntake.objects.get(weighing=documented)
        vat = (intake.amount * D("0.04")).quantize(D("0.01"))
        purchases.record_purchase_document({
            "supplier_id": supplier.id, "number": "FE-118", "issued_on": (self.today - timedelta(days=8)).isoformat(),
            "taxable_amount": str(intake.amount), "vat_amount": str(vat), "total_amount": str(intake.amount + vat),
            "intake_ids": [intake.id]}, actor=self.office)
        purchases.record_supplier_payment({"supplier_id": supplier.id, "amount": str(intake.amount), "method": "bank_transfer",
                                           "allocations": [{"intake_id": intake.id, "amount": str(intake.amount)}]},
                                          actor=self.office)
        self.fixed["intake_to_value_id"] = OliveIntake.objects.get(weighing=to_value).id
        self.fixed["intake_to_partita_id"] = OliveIntake.objects.get(weighing=to_partita).id
        # the own partita of the mill's weighings, milled into its own tank
        self.own_tank = self.tank("T010", "Botte Frantoio", sian_code="S10")
        ticket, _event = purchases.create_own_partita({"weighing_ids": [row.id for row in harvest]}, actor=self.office)
        self.complete(ticket, oil_kg="331.15", line=self.line1, started=60, ended=100, destination="own", storage=self.own_tank)
        # the mill's classified oil, for the bulk sale and the lots
        self.sale_tank = self.tank("T011", "Botte Vendita", sian_code="S11")
        stock.opening_balance(tank=self.sale_tank, owner=None, kg=D("1800.00"), reason=REASON, actor=self.admin, category="evo")
        bulk_oil.record_bulk_sale({"buyer_id": self.customers["BUY"].id, "lines": [
            {"tank_id": self.sale_tank.id, "kg": "650.00", "unit_price": "8.5000", "vat_rate": "4.00"}]}, actor=self.office)

    # --- 3. the third-party partite of today: the SIAN draft with its checks, the customer's area -----------

    def third_party_partite(self):
        bare = self.tank("T012", "Botte di deposito")  # no SIAN code: the draft's block
        customer = self.customers["SIAN"]
        rows = [self.weighing("sian-1", customer, "640.000", self.today_at(10))]
        ticket, _event = queue_service.enqueue_weighings(customer, rows, actor=self.office)
        self.complete(ticket, oil_kg="104.30", line=self.line1, started=120, ended=150, destination="t0b", storage=bare)
        self.fixed["sian_draft_ticket_id"] = ticket.id
        customer = self.customers["POR"]
        rows = [self.weighing("portal-1", customer, "485.000", self.today_at(15)),
                self.weighing("portal-2", customer, "312.500", self.today_at(35))]
        ticket, _event = queue_service.enqueue_weighings(customer, rows, actor=self.office)
        self.complete(ticket, oil_kg="131.20", line=self.line2, started=160, ended=190)
        link = PublicLink.for_weighing(rows[0])
        # the fixed values of the customer's area: the token in the model's form, the PIN's hash as issue_pin keeps it
        link.token, link.pin_hash, link.pin_issued_at = PORTAL_TOKEN, make_password(PORTAL_PIN), self.now
        link.save(update_fields=["token", "pin_hash", "pin_issued_at"])

    # --- 4. the mill's lots, their labels and the counter -----------------------------------------------------

    def packaging(self, code, liters, name):
        fmt = PackagingFormat.objects.filter(code=code).first()
        if fmt is None:
            fmt = bottling.create_format({"code": code, "name": name, "kind": "bottle", "capacity_liters": liters}, actor=self.admin)
        return fmt

    def mill_lots(self):
        # the formats of the installation (migration 0080): a second bottle of the same size would show twice
        three_quarter = self.packaging("BOT075", "0.750", "Bottiglia 0,75 L")
        half = self.packaging("BOT050", "0.500", "Bottiglia 0,5 L")
        best_before = (self.today + timedelta(days=540)).isoformat()
        self.lot, _warnings = bottling.record_mill_run(
            tank_id=self.sale_tank.id, bulk_kg="96.18", category="evo", labelled=True, best_before=best_before,
            lines=[{"format_id": three_quarter.id, "units": 100}, {"format_id": half.id, "units": 60}], actor=self.office)
        unlabelled, _warnings = bottling.record_mill_run(
            tank_id=self.sale_tank.id, bulk_kg="54.96", category="evo", labelled=False, best_before=best_before,
            lines=[{"format_id": three_quarter.id, "units": 80}], actor=self.office)
        bottling.record_labelling(unlabelled.id, actor=self.office)
        category = CategoryLabelText.objects.filter(category="evo", is_active=True).first()
        labels.save_text("category", {"category": "evo", "text": "Olio extra vergine di oliva - olio d'oliva di categoria superiore "
                                      "ottenuto direttamente dalle olive e unicamente mediante procedimenti meccanici",
                                      "verified": True}, actor=self.admin, pk=category.pk if category else None)
        origin = OriginLabelText.objects.filter(origin_code="1", is_active=True).first()
        labels.save_text("origin", {"origin_code": "1", "text": "Prodotto in Italia da olive raccolte in Italia", "verified": True},
                         actor=self.admin, pk=origin.pk if origin else None)
        template = LabelTemplate.objects.filter(code="MAN").first() or labels.save_template(
            {"code": "MAN", "name": "Etichetta del manuale", "width_mm": "70.0", "height_mm": "50.0"}, actor=self.admin)
        self.article = labels.save_article({
            "code": "EVO075", "name": "Olio extra vergine del Frantoio Esempio 0,75 L", "brand": "Frantoio Esempio",
            "category": "evo", "format_id": three_quarter.id, "template_id": template.id,
            "storage_text": "Conservare in luogo fresco e asciutto, lontano dalla luce", "nutrition_basis": "generally_accepted",
            "nutrition": {"energy_kj": "3404.0", "energy_kcal": "828.0", "fat": "92.00", "saturates": "14.00",
                          "carbohydrate": "0.00", "sugars": "0.00", "protein": "0.00", "salt": "0.00"}}, actor=self.admin)
        labels.create_print({"run_id": self.lot.id, "format_id": three_quarter.id, "article_id": self.article.id,
                             "template_id": template.id, "units": 20}, actor=self.office)

    def counter(self):
        price_list = PriceList.objects.get(name="Listino E2E")
        PriceListItem.objects.create(price_list=price_list, kind=PriceListItem.KIND_FINISHED_PRODUCT, product_article=self.article,
                                     code="PF075", name=self.article.name, unit=PriceListItem.UNIT_PIECE,
                                     price_member=D("11.0000"), price_non_member=D("12.0000"), vat_rate=D("4.00"), position=10)
        line = {"article_id": self.article.id, "run_id": self.lot.id, "units": 2}
        sale, _warnings = retail.create_sale({"lines": [line]}, actor=self.office)
        retail.confirm(sale.id, {"rt_serial": RT_SERIAL, "number": "0001-0001"}, actor=self.office)  # paid in cash
        retail.create_sale({"lines": [{**line, "units": 1}]}, actor=self.office)

    # --- 5. the by-products: pomace, vegetation water, pit, spreading -------------------------------------

    def by_products(self):
        pomace.record_exit({"destination": "pomace_plant", "kg": "150.00", "counterparty_id": self.customers["PLANT"].id},
                           actor=self.office)
        pit = byproducts.create_product({"kind": "nocciolino", "code": "NOC25", "name": "Nocciolino in sacchi da 25 kg",
                                         "unit_weight_kg": "25.000", "classification": "by_product",
                                         "classification_note": "Nocciolino essiccato per caldaie, verificato con il consulente"},
                                        actor=self.admin)
        PriceListItem.objects.create(price_list=PriceList.objects.get(name="Listino E2E"), kind=PriceListItem.KIND_BY_PRODUCT,
                                     by_product=pit, code="NOC25", name=pit.name, unit=PriceListItem.UNIT_PIECE,
                                     price_member=D("6.5000"), price_non_member=D("7.0000"), vat_rate=D("22.00"), position=11)
        byproducts.record_movement(pit.id, {"kind": "production", "units": 120,
                                            "occurred_at": (self.now - timedelta(days=6)).isoformat()}, actor=self.office)
        byproducts.record_sale({"customer_id": self.customers["RIS"].id, "method": "cash",
                                "lines": [{"product_id": pit.id, "units": 8}],
                                "fiscal_document": {"kind": "commercial", "number": "0001-0002",
                                                    "issued_on": self.today.isoformat()}}, actor=self.office)
        holder = self.customers["AZ"]
        parcels = [spreading.create_parcel({"holder_id": holder.id, "comune_code": "072020", "sheet": sheet, "parcel": parcel,
                                            "area_ha": area}, actor=self.office)
                   for sheet, parcel, area in (("12", "145", "2.4000"), ("12", "151", "1.8500"))]
        notice = spreading.create_notice({"comune_code": "072020", "recipient": "Comune di Corato",
                                          "period_from": Campaign.bounds_for(self.today)[1].isoformat(),
                                          "period_to": Campaign.bounds_for(self.today)[2].isoformat(),
                                          "plots": [{"parcel_id": parcel.id, "material": "vegetation_water", "planned_m3": "150.000"}
                                                    for parcel in parcels]}, actor=self.office)
        spreading.attach_report(notice.id, {"professional_name": "Agronomo Esempio", "report_date": self.today.isoformat()},
                                {"report_file": SimpleUploadedFile("relazione.pdf", PDF, content_type="application/pdf")},
                                actor=self.office)
        spreading.send_notice(notice.id, {"sent_on": (self.today - timedelta(days=40)).isoformat()}, actor=self.office)

    # --- 6. the queue: the line to choose, the TV's QR, the self-use start --------------------------------------

    def queue(self):
        customer = self.customers["LINE"]
        rows = [self.weighing("line-1", customer, "720.000", self.today_at(50))]
        ticket, _event = queue_service.enqueue_weighings(customer, rows, actor=self.office)
        self.fixed["line_choice_ticket"] = ticket.queue_number
        customer = self.customers["AZ"]
        rows = [self.weighing("tv-1", customer, "540.000", self.today_at(55)),
                self.weighing("tv-2", customer, "395.500", self.today_at(65))]
        ticket, _event = queue_service.enqueue_weighings(customer, rows, actor=self.office)
        self.fixed["public_partita_token"] = display_tokens([ticket])[ticket.id]
        # no fascicolo and 2,400 kg of olives (480 kg of oil at the 20 % forecast) above the 350 kg without it,
        # first of the queue: the start asks the reason
        customer = self.customers["SELF"]
        rows = [self.weighing("self-1", customer, "2400.000", self.today_at(5))]
        ticket = create_partita(customer, rows, require_eligible=True, status=QueueTicket.STATUS_QUEUED, position=0,
                                milling_due_date=queue_service.milling_due_date(rows))
        self.fixed["selfuse_ticket"] = ticket.queue_number

    # --- 7. the bookings ------------------------------------------------------------------------------------

    def bookings(self):
        hours = {day: [["06:00", "22:00"]] for day in BookingCalendar.WEEKDAYS}
        for line in (self.line1, self.line2):
            values = {"slot_minutes": 120, "weekly_hours": hours, "min_kg": "100.000", "max_kg": "5000.000", "is_active": True}
            calendar = BookingCalendar.objects.filter(line=line).first()
            if calendar is None:
                booking.create_calendar({"line_id": line.id, **values}, actor=self.admin)
            else:
                booking.update_calendar(calendar.id, values, actor=self.admin)
        calendar = BookingCalendar.objects.get(line=self.line1)
        day = self.today
        slots = [starts for starts, ends in booking.calendar_slots(calendar, day, day) if ends > self.now]
        if len(slots) < 3:  # two bookings and a free slot: a seed late in the evening books the next day
            day += timedelta(days=1)
            slots = [starts for starts, _ends in booking.calendar_slots(calendar, day, day)]
        names = ("Prenotazione Esempio 1", "Prenotazione Esempio 2")
        for index, (starts, name) in enumerate(zip(slots, names, strict=False)):
            booking.create_by_office({"line_id": self.line1.id, "starts_at": starts.isoformat(), "estimated_kg": "800.000",
                                      "contact_name": name, "confirm": index == 0}, actor=self.office)

    # --- 8. the previous campaign -----------------------------------------------------------------------------

    def previous_campaign(self):
        label, start, _end = Campaign.bounds_for(self.campaign_start - timedelta(days=1))
        campaign = Campaign.for_date(start)
        same_day = self.today - timedelta(days=365)
        # around the same date of a year ago too, whatever today is
        extra = [max(0, min((same_day - start).days + shift, 364)) for shift in (-3, 10)]
        rows = list(PREVIOUS_CAMPAIGN) + [(extra[0], "1325.000", "212.00"), (extra[1], "1610.000", "260.80")]
        for index, (offset, kg, oil_kg) in enumerate(rows):
            customer = Customer.objects.get(customer_number=PREVIOUS_CUSTOMERS[index % len(PREVIOUS_CUSTOMERS)])
            occurred_at = timezone.make_aware(datetime.combine(start + timedelta(days=offset), time(8 + index % 6)))
            # a closed campaign's history, written as the E2E fixtures: no hook of today (receipts, SIAN drafts)
            row = Weighing.objects.create(
                customer=customer, source="e2e", source_ref=f"manuale-prev-{index:02d}", occurred_at=occurred_at,
                gross_kg=D(kg) + D("40.000"), tare_kg=D("40.000"), net_kg=D(kg), movement_type=1,
                applied_price_per_kg=weighings.default_price(customer, occurred_at.date()), is_validated=True,
                validated_at=occurred_at + timedelta(minutes=5),
            )
            ticket = create_partita(customer, [row], status=QueueTicket.STATUS_COLLECTED, campaign=campaign, milling_due_date=None)
            batch = MillingBatch(ticket=ticket, started_at=occurred_at + timedelta(hours=3),
                                 completed_at=occurred_at + timedelta(hours=5), notes="Campagna precedente", line=self.line1)
            oil_service.record(batch, olives_kg=ticket.olives_kg, oil_kg=D(oil_kg), density=oil_service.DEFAULT_DENSITY)
            batch.save()
        self.fixed["previous_campaign"] = label

    # --- 9. the e-invoices ------------------------------------------------------------------------------------

    def invoice(self, description, amount, sdi_id):
        einvoice, _warnings = drafts.create({"source": "free", "customer_id": self.customers["RIS"].id, "lines": [
            {"description": description, "quantity": "1", "unit_price": amount, "vat_rate": "22.00"}]}, actor=self.office)
        issue.generate(einvoice.id, actor=self.office)
        issue.mark_sent(einvoice.id, {"sdi_id": sdi_id}, actor=self.office)
        return EInvoice.objects.get(pk=einvoice.id)

    def einvoices(self):
        for (description, amount), sdi_id in zip((("Servizio di molitura conto terzi", "180.00"),
                                                  ("Noleggio contenitori per olio", "45.00")), SDI_IDS, strict=False):
            einvoice = self.invoice(description, amount, sdi_id)
            issue.import_receipt(_sdi_receipt("RC", einvoice, sdi_id), filename="RC.xml", actor=self.office)
        rejected = self.invoice("Servizio di stoccaggio olio", "60.00", SDI_IDS[2])
        issue.import_receipt(_sdi_receipt("NS", rejected, SDI_IDS[2], errors=[("00311", "Codice destinatario non valido")]),
                             filename="NS.xml", actor=self.office)
        issue.discard(rejected.id, {"reason": "Scartata dallo SdI: codice destinatario da correggere"}, actor=self.office)
        self.fixed["discarded_invoice_id"] = rejected.id

    # --- 10. the SIAN file of the confirmed lines ------------------------------------------------------------

    def sian_submission(self):
        ticket = QueueTicket.objects.get(customer=self.customers["POR"])
        lines = list(SianOperation.objects.filter(ticket=ticket, status="draft").values_list("id", flat=True))
        review.confirm(lines, actor=self.admin, acknowledge=[
            "code_unverified", "older_drafts_pending", "chronological_order", "document_required", "deadline", "needs_review",
            "dop_fields_required", "density_range", "establishment_code", "fascicolo"])
        submissions.export(lines, actor=self.admin)


def _sdi_receipt(kind, einvoice, sdi_id, *, errors=()):
    """A receipt of the SdI as it writes it (namespace of the messages, children unqualified)."""
    root = {"RC": "RicevutaConsegna", "NS": "NotificaScarto"}[kind]
    transmission = einvoice.transmissions.order_by("-id").first()
    moment = timezone.now().isoformat()
    parts = [f'<?xml version="1.0" encoding="UTF-8"?><types:{root} xmlns:types="{MESSAGES_NS}" versione="1.0">',
             f"<IdentificativoSdI>{sdi_id}</IdentificativoSdI><NomeFile>{einvoice.file_name}</NomeFile>",
             f"<Hash>{transmission.sha256}</Hash><DataOraRicezione>{moment}</DataOraRicezione>"]
    if kind == "RC":
        parts.append(f"<DataOraConsegna>{moment}</DataOraConsegna>"
                     "<Destinatario><Codice>AAAAAA2</Codice><Descrizione>Destinatario</Descrizione></Destinatario>")
    else:
        parts.append("<ListaErrori>" + "".join(f"<Errore><Codice>{code}</Codice><Descrizione>{text}</Descrizione></Errore>"
                                               for code, text in errors) + "</ListaErrori>")
    message_id = int(hashlib.sha256(f"{kind}{einvoice.file_name}".encode()).hexdigest()[:8], 16)
    parts.append(f"<MessageId>{message_id}</MessageId></types:{root}>")
    return "".join(parts).encode("utf-8")
