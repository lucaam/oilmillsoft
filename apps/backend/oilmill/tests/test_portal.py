"""Customer portal from the receipt's QR (F5: services.portal, views.portal, public_payloads).

PORT-P01 (the criteria of docs/specs/fase-2-funzioni-competitor.md §4 F5), PORT-P02 deposit,
PORT-P03 extended privacy, PORT-P04 oil correction (amministrazione-sian-pacchetti.md §6.6).
"""

import json
import re
import time
from datetime import timedelta
from decimal import Decimal

import pytest
from django.core import signing
from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import AuditEvent, MillingBatch, OilCorrection, PublicLink, QueueTicket, UserProfile
from oilmill.public_payloads import mask_customer_name
from oilmill.services import pins, portal, receipts
from oilmill.tests.factories import (
    CultivarFactory,
    CustomerCampaignProfileFactory,
    CustomerFactory,
    FiscalDocumentCreditFactory,
    FiscalDocumentFactory,
    MillingBatchFactory,
    OilCorrectionFactory,
    OilSettlementFactory,
    PartitaChargeFactory,
    PartitaCreditFactory,
    PaymentAllocationFactory,
    PaymentFactory,
    QueueTicketFactory,
    ReconciliationItemFactory,
    StorageTankFactory,
    UserFactory,
    WeighingFactory,
    WeighingParcelFactory,
)
from oilmill.views import profile_public

pytestmark = pytest.mark.django_db

ROLES = (
    UserProfile.ROLE_SUPERUSER,
    UserProfile.ROLE_ADMIN,
    UserProfile.ROLE_OFFICE,
    UserProfile.ROLE_TABLET,
    UserProfile.ROLE_FORKLIFT,
    UserProfile.ROLE_VIEWER,
    None,  # anonymous
)

# A customer whose personal data must never reach the portal (values seeded to be searched)
PERSON = {
    "customer_number": "F2PORT01",
    "first_name": "Giuseppina",
    "middle_name": "Addolorata",
    "last_name": "Quartarone",
    "full_name": "Giuseppina Addolorata Quartarone",
    "tax_code": "QRTGPP70A41A662Z",
    "vat_number": "01234567897",
    "cuaa": "QRTCUA70A41B619K",
    "phone": "080 5559876",
    "mobile": "333 7654321",
    "email": "giuseppina.q@example.org",
    "address": "Via dei Mandorli 17",
    "street_name": "dei Mandorli",
    "street_number": "17",
    "city": "Bitonto",
    "postal_code": "70032",
    "birth_date": "1970-01-01",
}
SECRET_VALUES = [
    "Giuseppina", "Addolorata", "Quartarone", PERSON["tax_code"], PERSON["vat_number"], PERSON["cuaa"],
    PERSON["phone"], PERSON["mobile"], PERSON["email"], "Mandorli", "Bitonto", "1970-01-01",
]
PARCEL = {"foglio": "12QX", "particella": "345ZB"}
# keys that would carry personal data (exact names) or what wave E keeps out of the portal (any
# key containing them)
PERSONAL_KEYS = {
    "full_name", "first_name", "middle_name", "last_name", "name", "surname", "tax_code", "vat_number",
    "phone", "mobile", "email", "address", "street_name", "street_number", "city", "postal_code",
    "birth_date", "residence", "parcels", "foglio", "particella", "comune_code",
}
EXCLUDED_KEY_PARTS = (
    "residual", "credit", "payment", "fiscal", "fascicolo", "cuaa", "compliance", "tank", "owner",
    "correction", "reconciliation", "document",
)


@pytest.fixture(autouse=True)
def _clean_cache():
    cache.clear()  # the throttle buckets of the public unlock
    yield
    cache.clear()


@pytest.fixture
def office():
    return UserFactory(role=UserProfile.ROLE_OFFICE)


@pytest.fixture
def plain_pdf(monkeypatch):
    monkeypatch.setattr(receipts, "PAGE_COMPRESSION", 0)


def _pin(client, token, pin):
    return client.post(f"/api/v1/public/links/{token}/pin/", json.dumps({"pin": pin}), content_type="application/json")


def _portal(client, token, key=None, suffix="", **extra):
    headers = {"HTTP_X_PORTAL_KEY": key} if key is not None else {}
    return client.get(f"/api/v1/public/links/{token}/portal/{suffix}", **headers, **extra)


def _wrong(pin):
    return f"{(int(pin) + 1) % 1_000_000:06d}"


def _print(weighing, actor, copy="customer"):
    """The receipt as the office prints it: (link, PIN of the customer copy)."""
    printed = receipts.print_receipt(weighing.pk, actor=actor, copy=copy)
    return PublicLink.objects.get(weighing=weighing), printed.pin


def _partita(status=QueueTicket.STATUS_QUEUED, *, customer=None, weighings=1, **batch):
    """A partita of ``weighings`` validated deliveries (priced at validation) of ``customer``,
    with a batch when ``batch`` fields are given."""
    customer = customer or CustomerFactory()
    items = [
        WeighingFactory(
            customer=customer, gross_kg=Decimal("261.000"), box_count=11, net_kg=Decimal("250.000"),
            tare_kg=Decimal("11.000"), applied_price_per_kg=Decimal("0.2000"),
        )
        for _ in range(weighings)
    ]
    ticket = QueueTicketFactory(customer=customer, weighings=items, status=status, olives_kg=Decimal("250.00") * weighings)
    if batch:
        MillingBatchFactory(ticket=ticket, **batch)
    return ticket, items


OIL = {
    "completed_at": timezone.now,
    "oil_liters": Decimal("41.25"),
    "oil_kg": Decimal("37.79"),
    "oil_density_kg_per_l": Decimal("0.9160"),
    "oil_measured_unit": MillingBatch.UNIT_LITERS,
}


def _oil(**extra):
    values = {key: (value() if callable(value) else value) for key, value in OIL.items()}
    return {**values, **extra}


def _unlocked(client, weighing, actor):
    link, pin = _print(weighing, actor)
    response = _pin(client, link.token, pin)
    assert response.status_code == 200, response.content
    return link, response.json()["portal_key"]


def _walk(value, path=""):
    """Every (key path, key, leaf value) of a JSON document."""
    if isinstance(value, dict):
        for key, item in value.items():
            yield f"{path}.{key}", key, None
            yield from _walk(item, f"{path}.{key}")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from _walk(item, f"{path}[{index}]")
    else:
        yield path, None, value


# a timestamp's seconds can read as an amount ("21:55:41.435671" holds 41.43): they are never a secret
TIME_OF_DAY = re.compile(r"\d{2}:\d{2}:\d{2}\.\d+")


def _assert_private(payload, secrets=()):
    text = TIME_OF_DAY.sub("hh:mm:ss", json.dumps(payload, ensure_ascii=False))
    for _, key, _ in _walk(payload):
        if key is None:
            continue
        assert key not in PERSONAL_KEYS, key
        assert not any(part in key for part in EXCLUDED_KEY_PARTS), key
    for secret in (*SECRET_VALUES, *secrets):
        assert secret not in text, secret
    for value in PARCEL.values():
        assert value not in text


# --- PORT-P01: PIN ------------------------------------------------------------------------------


def test_the_right_pin_gives_a_portal_key_and_a_wrong_one_is_refused(client, office):
    ticket, (weighing,) = _partita()
    link, pin = _print(weighing, office)

    wrong = _pin(client, link.token, _wrong(pin))
    assert wrong.status_code == 403
    assert wrong.json() == {"detail": "PIN non corretto.", "code": "pin_invalid", "attempts_left": 4}
    assert wrong["Cache-Control"] == "no-store"

    right = _pin(client, link.token, pin)
    assert right.status_code == 200 and right["Cache-Control"] == "no-store"
    body = right.json()
    assert set(body) == {"portal_key", "expires_in"} and body["expires_in"] == 30 * 60
    assert pins.verify_portal_key(PublicLink.objects.get(pk=link.pk), body["portal_key"])
    link.refresh_from_db()
    # a success keeps the failure: the counters are shared with the birth-date unlock
    assert (link.unlock_failures, link.unlock_locked_until) == (1, None)


@pytest.mark.parametrize("candidate", ["", None, "12345", "1234567", "12a456", True, [1, 2]])
def test_a_malformed_pin_is_refused_without_counting(client, office, candidate):
    _, (weighing,) = _partita()
    link, _ = _print(weighing, office)
    response = _pin(client, link.token, candidate)
    assert response.status_code == 400 and response.json()["code"] == "invalid_pin"
    link.refresh_from_db()
    assert link.unlock_failures == 0


def test_a_pin_sent_as_a_number_works(client, office, monkeypatch):
    _, (weighing,) = _partita()
    link, _ = _print(weighing, office)
    monkeypatch.setattr(pins.secrets, "randbelow", lambda _: 654321)
    pin = pins.issue_pin(link)
    assert _pin(client, link.token, int(pin)).status_code == 200


def test_five_wrong_pins_lock_the_link_for_an_hour_even_for_the_right_pin(client, office):
    _, (weighing,) = _partita()
    link, pin = _print(weighing, office)

    answers = [_pin(client, link.token, _wrong(pin)) for _ in range(5)]
    assert [answer.status_code for answer in answers] == [403] * 5
    assert [answer.json()["attempts_left"] for answer in answers] == [4, 3, 2, 1, 0]

    locked = _pin(client, link.token, pin)
    assert locked.status_code == 429
    assert locked.json()["code"] == "pin_locked" and 3500 < locked.json()["retry_after"] <= 3600
    assert locked["Retry-After"] == str(locked.json()["retry_after"])
    assert locked["Cache-Control"] == "no-store"
    lockout = AuditEvent.objects.get(event_type="public.portal_locked")
    assert lockout.actor_type == AuditEvent.ACTOR_ANONYMOUS
    assert lockout.payload == {"weighing_id": weighing.pk, "customer_number": weighing.customer.customer_number,
                               "failures": 5, "disabled": False, "path": "pin"}

    # the lockout is in the database (a restart keeps it) and ends after the hour
    cache.clear()
    assert _pin(client, link.token, pin).status_code == 429
    PublicLink.objects.filter(pk=link.pk).update(unlock_locked_until=timezone.now() - timedelta(seconds=1))
    assert _pin(client, link.token, pin).status_code == 200


def test_fifteen_wrong_pins_disable_the_portal_until_the_office_reissues_the_link(client, office):
    _, (weighing,) = _partita()
    link, pin = _print(weighing, office)
    PublicLink.objects.filter(pk=link.pk).update(unlock_failures=14)

    assert _pin(client, link.token, _wrong(pin)).json()["attempts_left"] == 0
    PublicLink.objects.filter(pk=link.pk).update(unlock_locked_until=timezone.now() - timedelta(seconds=1))
    disabled = _pin(client, link.token, pin)
    assert disabled.status_code == 429
    assert disabled.json() == {
        "detail": "Accesso al portale bloccato per questa ricevuta: rivolgiti all'ufficio.",
        "code": "pin_locked",
        "disabled": True,
    }
    assert AuditEvent.objects.get(event_type="public.portal_locked").payload["disabled"] is True

    client.force_login(office)
    reissued = client.post(f"/api/v1/weighings/{weighing.pk}/reissue-public-link/")
    assert reissued.status_code == 200
    client.logout()
    assert _pin(client, link.token, pin).status_code == 404  # the old QR is dead
    link.refresh_from_db()
    assert _pin(client, link.token, pin).json()["code"] == "no_pin"  # the reissue removed the PIN
    _, new_pin = _print(weighing, office)
    assert _pin(client, link.token, new_pin).status_code == 200


def test_a_link_without_pin_answers_409_and_a_gone_link_410(client, office):
    _, (weighing,) = _partita()
    link = PublicLink.for_weighing(weighing)
    no_pin = _pin(client, link.token, "123456")
    assert no_pin.status_code == 409 and no_pin.json()["code"] == "no_pin"

    _, pin = _print(weighing, office)
    PublicLink.objects.filter(pk=link.pk).update(revoked_at=timezone.now())
    gone = _pin(client, link.token, pin)
    assert gone.status_code == 410 and gone.json()["code"] == "link_gone"
    unknown = _pin(client, "not-a-real-token", pin)
    assert unknown.status_code == 404 and unknown.json()["code"] == "not_found"


def test_a_link_expired_after_the_pickup_answers_410(client, office):
    ticket, (weighing,) = _partita(QueueTicket.STATUS_COLLECTED)
    link, pin = _print(weighing, office)
    key = _pin(client, link.token, pin).json()["portal_key"]
    QueueTicket.objects.filter(pk=ticket.pk).update(updated_at=timezone.now() - timedelta(days=31))
    assert _pin(client, link.token, pin).status_code == 410
    assert _portal(client, link.token, key).status_code == 410  # whatever the key


def test_the_pin_counts_on_the_birth_date_unlock_counters(client, office):
    customer = CustomerFactory(birth_date="1975-05-04")
    _, (weighing,) = _partita(customer=customer)
    link, pin = _print(weighing, office)

    for day in (10, 11, 12):
        unlock = client.post(f"/api/v1/public/links/{link.token}/unlock/", json.dumps({"birth_date": f"1975-05-{day}"}),
                             content_type="application/json")
        assert unlock.status_code == 403
    assert _pin(client, link.token, _wrong(pin)).json()["attempts_left"] == 1
    assert _pin(client, link.token, _wrong(pin)).json()["attempts_left"] == 0
    assert _pin(client, link.token, pin).status_code == 429
    birth = client.post(f"/api/v1/public/links/{link.token}/unlock/", json.dumps({"birth_date": "1975-05-04"}),
                        content_type="application/json")
    assert birth.status_code == 429  # the same lockout


def test_a_correct_pin_does_not_restart_the_birth_date_attempts(client, office):
    """Whoever holds the receipt must not reset the shared counters with the PIN and guess the
    birth date for ever (4 wrong dates, the PIN, again): only a reprint restarts them."""
    customer = CustomerFactory(birth_date="1975-05-04")
    _, (weighing,) = _partita(customer=customer)
    link, pin = _print(weighing, office)

    def wrong_birth_date(day):
        return client.post(f"/api/v1/public/links/{link.token}/unlock/", json.dumps({"birth_date": f"1975-05-{day}"}),
                           content_type="application/json")

    assert [wrong_birth_date(day).status_code for day in (10, 11, 12, 13)] == [403] * 4
    assert _pin(client, link.token, pin).status_code == 200
    link.refresh_from_db()
    assert link.unlock_failures == 4
    assert wrong_birth_date(14).status_code == 403  # the 5th wrong answer: locked
    assert wrong_birth_date(15).status_code == 429
    assert _pin(client, link.token, pin).status_code == 429

    _, new_pin = _print(weighing, office)  # the office reprints: a new PIN, counters restarted
    link.refresh_from_db()
    assert (link.unlock_failures, link.unlock_locked_until) == (0, None)
    assert _pin(client, link.token, new_pin).status_code == 200


def test_a_correct_birth_date_does_not_restart_the_pin_attempts(client, office):
    """The attack of the other path: whoever knows the customer's birth date must not reset the
    shared counters with it and guess the PIN for ever (4 wrong PINs, the birth date, again)."""
    customer = CustomerFactory(birth_date="1975-05-04")
    _, (weighing,) = _partita(customer=customer)
    link, pin = _print(weighing, office)

    def birth_date(value):
        return client.post(f"/api/v1/public/links/{link.token}/unlock/", json.dumps({"birth_date": value}),
                           content_type="application/json")

    assert [_pin(client, link.token, _wrong(pin)).status_code for _ in range(4)] == [403] * 4
    assert birth_date("1975-05-04").status_code == 200
    link.refresh_from_db()
    assert (link.unlock_failures, link.unlock_locked_until) == (4, None)
    fifth = _pin(client, link.token, _wrong(pin))
    assert (fifth.status_code, fifth.json()["attempts_left"]) == (403, 0)  # locked by the 5th wrong PIN
    assert _pin(client, link.token, pin).status_code == 429
    assert birth_date("1975-05-04").status_code == 429

    # and across lockouts the wrong PINs add up to the 15 that disable the link
    for _round in range(2):
        PublicLink.objects.filter(pk=link.pk).update(unlock_locked_until=timezone.now() - timedelta(seconds=1))
        assert birth_date("1975-05-04").status_code == 200
        assert [_pin(client, link.token, _wrong(pin)).status_code for _ in range(5)] == [403] * 5
    link.refresh_from_db()
    assert link.unlock_failures == 15
    PublicLink.objects.filter(pk=link.pk).update(unlock_locked_until=timezone.now() - timedelta(seconds=1))
    disabled = _pin(client, link.token, pin)
    assert (disabled.status_code, disabled.json()["disabled"]) == (429, True)
    assert birth_date("1975-05-04").status_code == 429


def test_the_lockout_rules_are_those_of_the_birth_date_unlock():
    assert (portal.UNLOCK_MAX_FAILURES, portal.UNLOCK_LOCKOUT, portal.UNLOCK_MAX_TOTAL_FAILURES) == (
        profile_public.UNLOCK_MAX_FAILURES, profile_public.UNLOCK_LOCKOUT, profile_public.UNLOCK_MAX_TOTAL_FAILURES,
    )


def test_the_pin_endpoint_is_throttled_per_ip(client, office, monkeypatch):
    from oilmill.throttling import PublicUnlockRateThrottle

    monkeypatch.setattr(PublicUnlockRateThrottle, "rate", "2/min", raising=False)
    _, (weighing,) = _partita()
    link, pin = _print(weighing, office)
    statuses = [_pin(client, link.token, _wrong(pin)).status_code for _ in range(3)]
    assert statuses == [403, 403, 429]
    throttled = _pin(client, link.token, pin)
    assert throttled.status_code == 429 and throttled.json()["code"] == "throttled"
    link.refresh_from_db()
    assert link.unlock_failures == 2  # a throttled request is never counted


# --- PORT-P01: portal key -------------------------------------------------------------------------


def test_the_portal_needs_a_valid_key(client, office):
    _, (weighing,) = _partita()
    link, key = _unlocked(client, weighing, office)

    assert _portal(client, link.token, key).status_code == 200
    for bad in (None, "", key[:-1] + ("A" if key[-1] != "A" else "B"), "garbage"):
        response = _portal(client, link.token, bad)
        assert response.status_code == 401
        assert response.json() == {"detail": "Inserisci il PIN della ricevuta.", "pin_required": True, "code": "pin_required"}
        assert response["Cache-Control"] == "no-store"
    assert _portal(client, "not-a-real-token", key).status_code == 404
    other_link, other_key = _unlocked(client, _partita()[1][0], office)
    assert _portal(client, link.token, other_key).status_code == 401  # a key opens its own link only
    assert _portal(client, other_link.token, other_key).status_code == 200


def test_a_key_expires_after_thirty_minutes(client, office, monkeypatch):
    _, (weighing,) = _partita()
    link, pin = _print(weighing, office)
    real_time = time.time()
    monkeypatch.setattr(signing.time, "time", lambda: real_time - 31 * 60)
    old_key = _pin(client, link.token, pin).json()["portal_key"]
    monkeypatch.undo()
    assert _portal(client, link.token, old_key).status_code == 401
    assert _portal(client, link.token, _pin(client, link.token, pin).json()["portal_key"]).status_code == 200


def test_a_reprint_with_a_new_pin_ends_the_session_and_the_old_pin(client, office, monkeypatch):
    drawn = iter([111111, 222222])
    monkeypatch.setattr(pins.secrets, "randbelow", lambda _: next(drawn))
    _, (weighing,) = _partita()
    link, old_pin = _print(weighing, office)
    key = _pin(client, link.token, old_pin).json()["portal_key"]

    _print(weighing, office, copy="mill")  # the mill copy keeps the PIN
    assert _portal(client, link.token, key).status_code == 200

    _, new_pin = _print(weighing, office)
    assert (old_pin, new_pin) == ("111111", "222222")
    assert _portal(client, link.token, key).status_code == 401
    assert _pin(client, link.token, old_pin).status_code == 403
    assert _portal(client, link.token, _pin(client, link.token, new_pin).json()["portal_key"]).status_code == 200


def test_an_allowed_origin_may_send_the_portal_key(client, office, settings):
    """A UI served from another allowed origin (OILMILL_CORS_ALLOWED_ORIGINS) sends X-Portal-Key:
    the preflight must allow it, or the browser never sends the portal request."""
    assert "x-portal-key" in settings.CORS_ALLOW_HEADERS
    settings.CORS_ALLOWED_ORIGINS = ["https://portale.example.org"]
    _, (weighing,) = _partita()
    link, key = _unlocked(client, weighing, office)

    preflight = client.options(
        f"/api/v1/public/links/{link.token}/portal/",
        HTTP_ORIGIN="https://portale.example.org",
        HTTP_ACCESS_CONTROL_REQUEST_METHOD="GET",
        HTTP_ACCESS_CONTROL_REQUEST_HEADERS="x-portal-key",
    )
    assert preflight.status_code == 200
    assert "x-portal-key" in preflight["Access-Control-Allow-Headers"].split(", ")
    answer = _portal(client, link.token, key, HTTP_ORIGIN="https://portale.example.org")
    assert answer.status_code == 200 and answer["Access-Control-Allow-Origin"] == "https://portale.example.org"


def test_a_revoked_link_answers_410_whatever_the_key(client, office):
    _, (weighing,) = _partita()
    link, key = _unlocked(client, weighing, office)
    PublicLink.objects.filter(pk=link.pk).update(revoked_at=timezone.now())
    response = _portal(client, link.token, key)
    assert response.status_code == 410 and response.json()["code"] == "link_gone"
    assert _portal(client, link.token, key, "receipt/").status_code == 410


# --- PORT-P01: roles and audit --------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_every_role_and_the_anonymous_get_the_same_answers(client, office, role):
    _, (weighing,) = _partita()
    link, pin = _print(weighing, office)
    if role is not None:
        client.force_login(UserFactory(role=role))

    assert _portal(client, link.token).status_code == 401  # a staff session is no portal key
    assert _pin(client, link.token, _wrong(pin)).status_code == 403
    unlocked = _pin(client, link.token, pin)
    assert unlocked.status_code == 200
    key = unlocked.json()["portal_key"]
    assert _portal(client, link.token, key).status_code == 200
    assert _portal(client, link.token, key, "receipt/").status_code == 200

    event = AuditEvent.objects.get(event_type="public.portal_unlocked")
    assert event.actor_type == AuditEvent.ACTOR_ANONYMOUS and event.actor is None
    assert event.payload == {"weighing_id": weighing.pk, "customer_number": weighing.customer.customer_number}
    assert (event.target_type, event.target_id) == ("weighing", str(weighing.pk))


def test_only_successes_are_audited_and_never_the_pin_or_the_key(client, office):
    _, (weighing,) = _partita()
    link, pin = _print(weighing, office)
    before = set(AuditEvent.objects.values_list("pk", flat=True))
    _pin(client, link.token, _wrong(pin))
    _pin(client, link.token, "12")
    assert not AuditEvent.objects.exclude(pk__in=before).exists()

    key = _pin(client, link.token, pin).json()["portal_key"]
    _portal(client, link.token, key)
    _portal(client, link.token, key, "receipt/")
    assert list(AuditEvent.objects.exclude(pk__in=before).values_list("event_type", flat=True)) == ["public.portal_unlocked"]
    dump = json.dumps(list(AuditEvent.objects.values("payload", "before", "after")), default=str)
    assert pin not in dump and key not in dump


# --- PORT-P01: content ------------------------------------------------------------------------------


def test_the_portal_of_a_queued_partita(client, office):
    ticket, weighings = _partita(weighings=2)
    cultivar = CultivarFactory(name="Coratina")
    first = weighings[0]
    first.cultivar = cultivar
    first.is_organic = True
    first.harvest_date = timezone.localdate() - timedelta(days=1)
    first.save()
    link, key = _unlocked(client, first, office)

    response = _portal(client, link.token, key)

    assert response.status_code == 200 and response["Cache-Control"] == "no-store"
    data = response.json()
    assert set(data) == {"branding", "partita", "customer", "receipt", "weighings", "oil", "charges", "delivery"}
    assert data["partita"] == {
        "queue_number": ticket.queue_number,
        "campaign": ticket.campaign.label,
        "status": "queued",
        "olives_kg": "500.00",
        "eta": data["partita"]["eta"],
    }
    eta = data["partita"]["eta"]
    assert eta is None or set(eta) == {"estimated_wait_minutes", "estimated_start_at", "estimated_end_at"}
    assert data["customer"] == {"customer_number": ticket.customer.customer_number, "masked": mask_customer_name(ticket.customer)}
    receipt = first.receipt
    assert data["receipt"] == {"number": receipt.number, "campaign": receipt.campaign.label}
    assert len(data["weighings"]) == 2
    assert data["weighings"][0] == {
        "occurred_at": timezone.localtime(first.occurred_at).isoformat(),
        "gross_kg": "261.000",
        "tare_kg": "11.000",
        "box_count": 11,
        "net_kg": "250.000",
        "is_validated": True,
        "cultivar": "Coratina",
        "is_organic": True,
        "certification": None,
        "certification_name": None,
        "harvest_date": first.harvest_date.isoformat(),
    }
    # charges of an open partita are computed (2 x 250 kg at 0.20 EUR); no oil, no delivery yet
    # review C2/D2: the gross amounts, and whether the list's prices include VAT (4 % by default)
    assert data["charges"]["closed"] is False and data["charges"]["vat_included"] is True
    assert (data["charges"]["total"], data["charges"]["vat_amount"], data["charges"]["prices_include_vat"]) == (
        "100.00", "3.85", True)
    assert data["charges"]["lines"] == [{
        "description": "Molitura", "unit": "kg", "quantity": "500.000", "unit_price": "0.2000", "amount": "100.00",
        "settled_in_oil": False, "vat_rate": "4.00", "amount_gross": "100.00",
    }]
    assert (data["oil"], data["delivery"]) == (None, None)


def test_the_public_eta_is_shared_by_the_open_portals_for_a_few_seconds(client, office, monkeypatch):
    from oilmill.services import insights

    ticket, (weighing,) = _partita()
    eta = {"estimated_wait_minutes": 40, "estimated_start_at": "2026-11-19T10:00:00+01:00", "estimated_end_at": None}
    calls = []

    def predictions(now=None):
        calls.append(now)
        return {"predictions": [{"ticket_id": ticket.id, "queue_number": 1, "customer_name": "Mario Rossi", **eta}]}

    monkeypatch.setattr(insights, "build_operations_insights", predictions)
    link, key = _unlocked(client, weighing, office)

    assert _portal(client, link.token, key).json()["partita"]["eta"] == eta
    assert _portal(client, link.token, key).json()["partita"]["eta"] == eta
    assert len(calls) == 1  # the second portal read the cache
    cached = cache.get(portal.ETA_CACHE_KEY)
    assert cached == {ticket.id: eta} and "Mario" not in json.dumps(cached)  # ids and times only
    cache.delete(portal.ETA_CACHE_KEY)
    _portal(client, link.token, key)
    assert len(calls) == 2


def test_a_delivery_not_yet_in_a_partita_shows_only_itself(client, office):
    weighing = WeighingFactory(gross_kg=None, box_count=None)
    link, key = _unlocked(client, weighing, office)
    data = _portal(client, link.token, key).json()
    assert (data["partita"], data["oil"], data["charges"], data["delivery"]) == (None, None, None, None)
    assert len(data["weighings"]) == 1
    assert (data["weighings"][0]["gross_kg"], data["weighings"][0]["box_count"]) == (None, None)


def test_the_portal_after_the_milling_and_the_delivery(client, office):
    ticket, (weighing,) = _partita(QueueTicket.STATUS_COLLECTED, **_oil())
    PartitaChargeFactory(ticket=ticket, settled_in_oil=False)  # 3 tins at 4.00
    QueueTicket.objects.filter(pk=ticket.pk).update(charges_closed_at=timezone.now())
    OilSettlementFactory(
        ticket=ticket, payment_mode="oil", molenda_mode="percent", molenda_rate=Decimal("10.00"),
        molenda_kg_computed=Decimal("3.78"), molenda_kg=Decimal("3.78"), oil_returned_kg=Decimal("34.01"),
        amount_total=Decimal("62.00"), amount_settled_in_oil=Decimal("50.00"), amount_due_cash=Decimal("12.00"),
    )
    link, key = _unlocked(client, weighing, office)

    data = _portal(client, link.token, key).json()

    batch = ticket.batch
    assert data["oil"] == {
        "oil_kg": "37.79",
        "oil_liters": "41.25",
        "yield_percent": "15.12",
        "completed_at": timezone.localtime(batch.completed_at).isoformat(),
    }
    assert data["charges"]["closed"] is True and data["charges"]["total"] == "12.00"
    assert data["delivery"] == {
        "delivered_at": data["delivery"]["delivered_at"],
        "molenda_kg": "3.78",
        "oil_returned_kg": "34.01",
        "amount_due_cash": "12.00",
        "vat_included": True,
        "destination": "immediate",
    }
    assert all(isinstance(value, (str, bool, int, type(None))) for _, _, value in _walk(data))
    assert not any(isinstance(value, float) for _, _, value in _walk(data))


def test_only_the_partita_of_the_link_is_shown(client, office):
    _, (weighing,) = _partita(**_oil())
    _, (other,) = _partita(**_oil(oil_kg=Decimal("44.44"), oil_liters=Decimal("48.52")))
    link, key = _unlocked(client, weighing, office)
    text = json.dumps(_portal(client, link.token, key).json())
    assert "44.44" not in text and "48.52" not in text
    assert other.customer.customer_number not in text and other.customer.full_name not in text


def test_a_partita_mixing_two_customers_shows_only_the_link_delivery(client, office):
    ticket, (weighing,) = _partita(**_oil())
    # someone else's delivery wrongly attached to the partita (the invariant of services.partita
    # forbids it): its kilos would reach the charges, so the partita is not shown at all
    stray = WeighingFactory(net_kg=Decimal("987.654"))
    stray.queue_ticket = ticket
    stray.save(update_fields=["queue_ticket"])
    link, key = _unlocked(client, weighing, office)

    data = _portal(client, link.token, key).json()

    assert (data["partita"], data["oil"], data["charges"], data["delivery"]) == (None, None, None, None)
    assert [item["net_kg"] for item in data["weighings"]] == ["250.000"]
    text = json.dumps(data)
    assert "987.654" not in text and stray.customer.customer_number not in text


def test_a_partita_of_another_customer_is_never_shown(client, office):
    ticket, _ = _partita(**_oil())
    weighing = WeighingFactory()  # someone else's delivery pointing at the partita (bad data)
    weighing.queue_ticket = ticket
    weighing.save(update_fields=["queue_ticket"])
    link, key = _unlocked(client, weighing, office)
    data = _portal(client, link.token, key).json()
    assert (data["partita"], data["oil"], data["charges"], data["delivery"]) == (None, None, None, None)
    assert len(data["weighings"]) == 1


@pytest.mark.parametrize("status", [QueueTicket.STATUS_QUEUED, QueueTicket.STATUS_COMPLETED])
def test_the_portal_costs_the_same_queries_with_1_or_20_weighings(client, office, status):
    counts = []
    for count in (1, 20):
        ticket, weighings = _partita(status, weighings=count, **(_oil() if status != QueueTicket.STATUS_QUEUED else {}))
        PartitaChargeFactory(ticket=ticket)
        link, key = _unlocked(client, weighings[0], office)
        cache.delete(portal.ETA_CACHE_KEY)  # both runs compute the queue's ETA
        with CaptureQueriesContext(connection) as queries:
            response = _portal(client, link.token, key)
        assert response.status_code == 200 and len(response.json()["weighings"]) == count
        counts.append(len(queries))
    assert counts[0] == counts[1], counts


# --- PORT-P01: receipt ------------------------------------------------------------------------------


def test_the_portal_receipt_is_a_pdf_with_the_masked_name_and_no_pin(client, office, plain_pdf):
    customer = CustomerFactory(first_name="Anna", last_name="Verdi", full_name="Anna Verdi")
    _, (weighing,) = _partita(customer=customer)
    link, pin = _print(weighing, office)
    key = _pin(client, link.token, pin).json()["portal_key"]

    response = _portal(client, link.token, key, "receipt/")

    assert response.status_code == 200
    assert response["Content-Type"] == "application/pdf" and response["Cache-Control"] == "no-store"
    receipt = weighing.receipt
    filename = f"ricevuta-{receipt.campaign.label.replace('/', '-')}-{receipt.number}.pdf"
    assert response["Content-Disposition"] == f'attachment; filename="{filename}"'
    pdf = response.content
    assert pdf.startswith(b"%PDF")
    assert b"Copia dal portale" in pdf and b"A*** V***" in pdf
    assert b"Anna Verdi" not in pdf and b"Verdi" not in pdf
    assert b"Serve per vedere i dettagli dal QR" not in pdf  # no PIN box

    english = _portal(client, link.token, key, "receipt/?fmt=t80&lang=en")
    assert english.status_code == 200 and b"Portal copy" in english.content
    width = re.search(rb"/MediaBox \[\s*[\d.]+ [\d.]+ ([\d.]+) [\d.]+\s*\]", english.content).group(1)
    assert float(width) == pytest.approx(226.77, abs=0.01)  # the 80 mm roll
    invalid = _portal(client, link.token, key, "receipt/?fmt=a5")
    assert invalid.status_code == 400 and invalid.json()["code"] == "invalid_format"
    wrong_lang = _portal(client, link.token, key, "receipt/?lang=fr")
    assert wrong_lang.status_code == 400 and wrong_lang.json()["code"] == "invalid_lang"
    assert _portal(client, link.token, None, "receipt/").status_code == 401


# --- PORT-P02: deposit ------------------------------------------------------------------------------


def test_a_t0b_delivery_shows_the_oil_left_in_deposit(client, office):
    tank = StorageTankFactory(code="BZX9", name="Botte zeta", sian_code="SZX9")
    ticket, (weighing,) = _partita(QueueTicket.STATUS_COLLECTED, **_oil(sian_mode="t0b", storage_tank=tank))
    OilSettlementFactory(
        ticket=ticket, payment_mode="oil", molenda_kg=Decimal("3.78"), oil_returned_kg=Decimal("10.00"),
        oil_kept_in_stock_kg=Decimal("24.01"),
    )
    link, key = _unlocked(client, weighing, office)

    data = _portal(client, link.token, key).json()

    assert data["delivery"]["destination"] == "deposit"
    assert data["delivery"]["oil_kept_in_stock_kg"] == "24.01"
    assert data["delivery"]["oil_returned_kg"] == "10.00"
    text = json.dumps(data)
    assert "BZX9" not in text and "SZX9" not in text and "Botte zeta" not in text


@pytest.mark.parametrize("sian_mode", ["t0a", ""])
def test_a_t0a_delivery_has_no_deposit(client, office, sian_mode):
    ticket, (weighing,) = _partita(QueueTicket.STATUS_COLLECTED, **_oil(sian_mode=sian_mode))
    OilSettlementFactory(ticket=ticket)
    link, key = _unlocked(client, weighing, office)
    delivery = _portal(client, link.token, key).json()["delivery"]
    assert delivery["destination"] == "immediate"
    assert "oil_kept_in_stock_kg" not in delivery


# --- PORT-P03: extended privacy ---------------------------------------------------------------------


def test_the_portal_carries_no_personal_credit_fiscal_compliance_or_tank_data(client, office):
    customer = CustomerFactory(**PERSON)
    tank = StorageTankFactory(code="BQK7", name="Botte kappa", sian_code="SQK7")
    ticket, (weighing,) = _partita(QueueTicket.STATUS_COLLECTED, customer=customer,
                                    **_oil(sian_mode="t0b", storage_tank=tank))
    WeighingParcelFactory(weighing=weighing, **PARCEL)
    OilSettlementFactory(ticket=ticket, oil_kept_in_stock_kg=Decimal("24.01"), amount_total=Decimal("55.00"),
                         amount_due_cash=Decimal("55.00"))
    credit = PartitaCreditFactory(ticket=ticket, amount_due=Decimal("55.00"))
    payment = PaymentFactory(customer=customer, amount=Decimal("13.57"))
    PaymentAllocationFactory(credit=credit, payment=payment, amount=Decimal("13.57"))
    document = FiscalDocumentFactory(customer=customer, number="FD-7788", amount=Decimal("13.57"))
    FiscalDocumentCreditFactory(credit=credit, document=document, amount=Decimal("13.57"))
    ReconciliationItemFactory(payment=payment)
    CustomerCampaignProfileFactory(customer=customer)
    link, key = _unlocked(client, weighing, office)

    data = _portal(client, link.token, key).json()

    _assert_private(data, secrets=("BQK7", "SQK7", "Botte kappa", "13.57", "41.43", "FD-7788", "PAYMENT_WITHOUT"))
    assert data["customer"] == {"customer_number": "F2PORT01", "masked": "G*** Q***"}
    assert data["delivery"]["oil_kept_in_stock_kg"] == "24.01"


def test_the_portal_receipt_carries_no_personal_data(client, office, plain_pdf):
    customer = CustomerFactory(**PERSON)
    _, (weighing,) = _partita(customer=customer)
    WeighingParcelFactory(weighing=weighing, **PARCEL)
    link, key = _unlocked(client, weighing, office)
    pdf = _portal(client, link.token, key, "receipt/").content
    for secret in ("Giuseppina", "Quartarone", PERSON["tax_code"], PERSON["vat_number"], PERSON["cuaa"], "Mandorli",
                   *PARCEL.values()):
        assert secret.encode() not in pdf, secret


# --- PORT-P04: oil correction -----------------------------------------------------------------------


def test_after_an_applied_correction_the_portal_shows_the_corrected_oil_only(client, office):
    correction = OilCorrectionFactory(
        status=OilCorrection.STATUS_APPLIED, reason="Rilettura contatore centrifuga ZQ", decided_at=timezone.now(),
    )
    batch = correction.batch
    # what applying the correction leaves on the batch (ADM-1, services.compliance)
    MillingBatch.objects.filter(pk=batch.pk).update(oil_kg=Decimal("36.46"), oil_liters=Decimal("39.80"))
    ticket = batch.ticket
    weighing = WeighingFactory(customer=ticket.customer, net_kg=Decimal("250.000"))
    weighing.queue_ticket = ticket
    weighing.save(update_fields=["queue_ticket"])
    link, key = _unlocked(client, weighing, office)

    data = _portal(client, link.token, key).json()

    assert (data["oil"]["oil_liters"], data["oil"]["oil_kg"]) == ("39.80", "36.46")
    # the timestamps are left out: their digits ("…:13.529505") could match a leftover by chance
    text = json.dumps([(path, key, value) for path, key, value in _walk(data) if not path.endswith("_at")])
    for leftover in ("41.25", "37.79", "3.52", "Rilettura", "correction", "before", "deviation"):
        assert leftover not in text, leftover


def test_a_pending_correction_changes_nothing_on_the_portal(client, office):
    correction = OilCorrectionFactory()  # pending: 41.25 L -> 39.80 L waits for a second approval
    ticket = correction.batch.ticket
    weighing = WeighingFactory(customer=ticket.customer)
    weighing.queue_ticket = ticket
    weighing.save(update_fields=["queue_ticket"])
    link, key = _unlocked(client, weighing, office)
    oil = _portal(client, link.token, key).json()["oil"]
    assert (oil["oil_liters"], oil["oil_kg"]) == ("41.25", "37.79")
    assert "39.80" not in json.dumps(oil)
