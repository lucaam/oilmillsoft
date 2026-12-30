"""Wave E integration: the findings of the reviews (backend: money, stock, compliance; privacy and
security), each with the test that failed before its fix. The items of the stock and of the
delivery are in test_stock.py and test_molenda.py; here what crosses the packages:

- the credit follows a line added or removed after the pickup (pricing → credits);
- a withdrawal registered late on a day keeps the oil loaded that day, at the end of the day or
  at the time given; an impossible date is a 400, never a 500;
- two cash payments of one customer are serialized (the cash-split check sees the other one);
- a missing legal threshold is a 409 ``threshold_missing``, never a 500;
- the locks of the reconciliation items by increasing id; the payments listed a page at a time;
- the retirement of a tank in a permission class; the idempotency of the credit writes left;
- the pushes in a Celery task with a timeout; ``actor_id`` on the office events; the staff
  event ``portal.locked``; one rule for the CSV cells.
"""

import importlib
import threading
import uuid
from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.apps import apps as django_apps
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill import push_notifications, realtime, spreadsheet
from oilmill.models import (
    AuditEvent,
    Customer,
    OilSettlement,
    PartitaCredit,
    PublicLink,
    PushSubscription,
    QueueTicket,
    ReconciliationItem,
    RegulatoryThreshold,
    TankMovement,
    UserProfile,
)
from oilmill.services import credits, pricing, reconciliation, staff_alerts, stock, thresholds
from oilmill.services.credits import CreditError
from oilmill.tests.credit_helpers import commercial, login, patch, post
from oilmill.tests.factories import (
    AdminPolicyFactory,
    CustomerFactory,
    FiscalDocumentCreditFactory,
    PartitaCreditFactory,
    PaymentAllocationFactory,
    PaymentFactory,
    PushSubscriptionFactory,
    ReconciliationItemFactory,
    UserFactory,
    WeighingFactory,
)
from oilmill.tests.stock_helpers import balance, milled, price_list, tank

pytestmark = pytest.mark.django_db
D = Decimal
Q = QueueTicket
R = UserProfile
TM = TankMovement
SEED = importlib.import_module("oilmill.migrations.0061_e0_seed_thresholds")


@pytest.fixture(autouse=True)
def legal_thresholds():
    SEED.seed_thresholds(django_apps, None)  # a threaded test of another module may have flushed them


def _key():
    return {"HTTP_IDEMPOTENCY_KEY": str(uuid.uuid4())}


def _delete(client, url, **headers):
    return client.delete(url, content_type="application/json", **headers)


# --- pricing → credits: a line after the pickup ---------------------------------------------------


def test_a_line_added_or_removed_after_the_pickup_moves_the_provisional_credit(client):
    listed = price_list()
    office = login(client, R.ROLE_OFFICE)
    ticket, _batch = milled()  # 55.00 of milling
    assert post(office, f"/api/v1/queue-tickets/{ticket.id}/set-status/", {"status": "collected"}).status_code == 200
    credit = PartitaCredit.objects.get(ticket=ticket)
    assert (credit.is_provisional, str(credit.amount_due)) == (True, "55.00")

    result = pricing.add_line(ticket, listed.items.get(code="LAT5").id, "2", actor=office.user)  # 8.00
    credit.refresh_from_db()
    assert str(credit.amount_due) == "63.00"
    assert AuditEvent.objects.filter(event_type="credit.amount_changed", actor=office.user).count() == 1
    pricing.remove_line(ticket, result["line"]["id"], actor=office.user)
    credit.refresh_from_db()
    assert str(credit.amount_due) == "55.00"


# --- late withdrawals: the time of the day ---------------------------------------------------------


def _loaded_in_the_afternoon(days_back):
    storage, customer = tank(), CustomerFactory()
    day = timezone.localdate() - timedelta(days=days_back)
    afternoon = timezone.make_aware(datetime.combine(day, time(15, 0)))
    stock._move(kind=TM.KIND_OPENING_BALANCE, tank=storage, owner=customer, kg=D("50.00"), actor=None,
                reason="Giacenza di avvio del registro", occurred_at=afternoon)
    return storage, customer, day


def _withdraw(client, storage, customer, occurred_at, **extra):
    return post(client, "/api/v1/stock/withdrawals/", {"customer_id": customer.id, "tank_id": storage.id, "kg": "10.00",
                                                       "occurred_at": occurred_at, **extra})


def test_a_late_withdrawal_of_a_day_without_a_time_is_dated_at_the_end_of_that_day(client):
    """A load at 15:00 and a withdrawal of the same day registered 8 days later: without a time it
    is dated 23:59:59 (it was 12:00, before the load: 409 stock_negative)."""
    office = login(client, R.ROLE_OFFICE)
    storage, customer, day = _loaded_in_the_afternoon(8)
    response = _withdraw(office, storage, customer, day.isoformat(), reason="Ritiro registrato in ritardo")
    assert response.status_code == 201, response.content
    moved_at = timezone.localtime(TM.objects.get(kind="return_bulk").moved_at)
    assert (moved_at.date(), moved_at.time().replace(microsecond=0)) == (day, time(23, 59, 59))
    assert [warning["code"] for warning in response.json()["warnings"]] == ["late_registration"]
    assert balance(storage, customer) == "40.00"


def test_a_late_withdrawal_keeps_the_time_given(client):
    office = login(client, R.ROLE_OFFICE)
    storage, customer, day = _loaded_in_the_afternoon(8)
    before_the_load = _withdraw(office, storage, customer, f"{day.isoformat()}T10:00", reason="Ritiro registrato in ritardo")
    assert (before_the_load.status_code, before_the_load.json()["code"], before_the_load.json()["available_kg"]) == (
        409, "stock_negative", "0.00")
    evening = _withdraw(office, storage, customer, f"{day.isoformat()}T20:30", reason="Ritiro registrato in ritardo")
    assert evening.status_code == 201, evening.content
    moved_at = timezone.localtime(TM.objects.get(kind="return_bulk").moved_at)
    assert (moved_at.date(), moved_at.hour, moved_at.minute) == (day, 20, 30)
    # the 6-day rule stays on the date: without a reason, refused
    assert _withdraw(office, storage, customer, f"{day.isoformat()}T21:00").json()["code"] == "late_reason_required"


@pytest.mark.parametrize("value", ["2026-02-30", "2026-13-01", "ieri", "2026-11-14T25:00", 20261114])
def test_a_withdrawal_with_an_impossible_date_is_a_400(client, value):
    office = login(client, R.ROLE_OFFICE)
    storage, customer, _day = _loaded_in_the_afternoon(1)
    response = _withdraw(office, storage, customer, value)
    assert (response.status_code, response.json()["code"]) == (400, "invalid_date")


def test_a_withdrawal_in_the_future_is_a_400(client):
    office = login(client, R.ROLE_OFFICE)
    storage, customer, _day = _loaded_in_the_afternoon(1)
    later = timezone.localtime(timezone.now() + timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M")
    assert _withdraw(office, storage, customer, later).json()["code"] == "date_in_future"


@pytest.mark.parametrize("param", ["date_from", "date_to"])
def test_the_movements_list_answers_400_to_an_impossible_date(client, param):
    office = login(client, R.ROLE_OFFICE)
    response = office.get("/api/v1/tank-movements/", {param: "2026-02-30"})
    assert (response.status_code, response.json()["code"], response.json()["field"]) == (400, "invalid_date", param)


# --- two cash payments of one customer --------------------------------------------------------------


@pytest.mark.django_db(transaction=True)
def test_two_cash_payments_of_a_customer_are_serialized_and_the_second_sees_the_first(monkeypatch):
    """R6: 3 000 € + 3 000 € in cash within the window reach the 5 000 € limit. The first payment
    holds the customer's row while the second waits for it, then counts the first: 409
    confirmation_required (without the lock both passed the check)."""
    SEED.seed_thresholds(django_apps, None)
    customer = CustomerFactory()
    actor = UserFactory(role=R.ROLE_OFFICE)
    first_checked = threading.Event()
    check = credits._check_cash

    def slow_check(*args, **kwargs):
        result = check(*args, **kwargs)
        if threading.current_thread().name == "first":
            first_checked.set()
            threading.Event().wait(1.0)  # the first one keeps its transaction open a while
        return result

    monkeypatch.setattr(credits, "_check_cash", slow_check)
    outcomes = {}

    def pay(name):
        try:
            if name == "second":
                first_checked.wait(timeout=10)
            credits.record_payment({"customer_id": customer.id, "amount": "3000.00", "method": "cash",
                                    "fiscal_document": commercial()}, actor=actor)
            outcomes[name] = "ok"
        except CreditError as exc:
            outcomes[name] = exc.code
        finally:
            connection.close()

    threads = [threading.Thread(target=pay, args=(name,), name=name) for name in ("first", "second")]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    assert outcomes == {"first": "ok", "second": "confirmation_required"}
    assert customer.payments.count() == 1


# --- a missing legal threshold --------------------------------------------------------------------


def _without(code):
    RegulatoryThreshold.objects.filter(code=code).delete()


def test_a_missing_terms_threshold_is_a_409_on_the_terms_and_the_credits_policy(client):
    _without(thresholds.B2B_TERMS_AGREEMENT_OVER)
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    refused = patch(office, f"/api/v1/customers/{customer.id}/payment-terms/", {"payment_terms_days": 30})
    assert (refused.status_code, refused.json()["code"], refused.json()["threshold"]) == (
        409, "threshold_missing", "B2B_TERMS_AGREEMENT_OVER")
    customer.refresh_from_db()
    assert customer.payment_terms_days is None
    admin = login(client, R.ROLE_ADMIN)
    policy = patch(admin, "/api/v1/admin-policy/credits/", {"payment_terms_b2b_days": 45})
    assert (policy.status_code, policy.json()["code"]) == (409, "threshold_missing")


def test_a_missing_terms_threshold_stops_the_delivery_without_writes(client):
    price_list()
    office = login(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    Customer.objects.filter(pk=customer.pk).update(payment_terms_days=10)
    ticket, _batch = milled(customer=customer)
    _without(thresholds.B2B_TERMS_AGREEMENT_OVER)
    refused = post(office, f"/api/v1/queue-tickets/{ticket.id}/delivery/", {"payment_mode": "cash"})
    assert (refused.status_code, refused.json()["code"]) == (409, "threshold_missing")
    ticket.refresh_from_db()
    assert ticket.status == Q.STATUS_COMPLETED and not OilSettlement.objects.exists() and ticket.charges_closed_at is None


def test_a_missing_cash_limit_is_still_a_409():
    _without(thresholds.CASH_LIMIT)
    with pytest.raises(CreditError) as refused:
        credits.record_payment({"customer_id": CustomerFactory().id, "amount": "10.00", "method": "cash",
                                "fiscal_document": commercial()}, actor=None)
    assert (refused.value.status, refused.value.code, refused.value.extra["threshold"]) == (409, "threshold_missing", "CASH_LIMIT")


# --- locks and pagination -------------------------------------------------------------------------


def _locking_queries(queries):
    return [query["sql"] for query in queries if "FOR UPDATE" in query["sql"] and "oilmill_reconciliationitem" in query["sql"]]


def _by_increasing_id(sql):
    # the id column by name, or by position when it is the only one selected
    return 'ORDER BY "oilmill_reconciliationitem"."id" ASC' in sql or ('SELECT "oilmill_reconciliationitem"."id" AS "id" FROM' in sql
                                                                       and "ORDER BY 1 ASC" in sql)


def test_the_policy_severity_locks_the_open_items_by_increasing_id():
    for _ in range(3):
        ReconciliationItemFactory()
    with CaptureQueriesContext(connection) as queries:
        reconciliation.apply_policy_severity(AdminPolicyFactory(reconciliation_item_policies={"PAYMENT_WITHOUT_DOCUMENT": "block_delivery"}))
    (sql,) = _locking_queries(queries.captured_queries)
    assert _by_increasing_id(sql)
    assert set(ReconciliationItem.objects.values_list("severity", flat=True)) == {"block"}


def test_the_digest_locks_the_items_it_reminds_by_increasing_id(django_capture_on_commit_callbacks):
    old = []
    for _ in range(2):
        item = ReconciliationItemFactory()
        ReconciliationItem.objects.filter(pk=item.pk).update(detected_at=timezone.now() - timedelta(days=5))
        old.append(item.id)
    with CaptureQueriesContext(connection) as queries, django_capture_on_commit_callbacks(execute=True):
        assert staff_alerts.run_digest()["reconciliation.digest"] == 2
    (sql,) = _locking_queries(queries.captured_queries)
    assert _by_increasing_id(sql)
    assert set(ReconciliationItem.objects.filter(last_reminded_at__isnull=False).values_list("id", flat=True)) == set(old)


def test_the_payments_are_listed_a_page_at_a_time_from_the_database(client):
    customer = CustomerFactory()
    for _ in range(25):
        PaymentFactory(customer=customer, method="pos")
    office = login(client, R.ROLE_OFFICE)
    with CaptureQueriesContext(connection) as queries:
        body = office.get("/api/v1/payments/", {"customer_id": customer.id, "page": 3, "page_size": 10}).json()
    assert (body["count"], body["next"], len(body["results"])) == (25, None, 5)
    selects = [query["sql"] for query in queries.captured_queries if 'FROM "oilmill_payment"' in query["sql"]]
    assert any("LIMIT 5 OFFSET 20" in sql for sql in selects)  # the last page: its 5 rows, from the database
    assert not any("LIMIT 500" in sql for sql in selects)


def test_the_fiscal_documents_are_listed_a_page_at_a_time_too(client):
    from oilmill.tests.factories import FiscalDocumentFactory

    for _ in range(12):
        FiscalDocumentFactory()
    office = login(client, R.ROLE_OFFICE)
    body = office.get("/api/v1/fiscal-documents/", {"page": 2, "page_size": 10}).json()
    assert (body["count"], len(body["results"])) == (12, 2)


# --- permissions and idempotency ------------------------------------------------------------------


def test_the_retirement_of_a_tank_is_a_permission_class_of_the_admins(client):
    from oilmill.views.tanks import StorageTankViewSet

    assert any(permission.__name__ == "FieldsRequire_retired_at" for permission in StorageTankViewSet.permission_classes)
    office = login(client, R.ROLE_OFFICE)
    created = post(office, "/api/v1/storage-tanks/", {"code": "S9", "name": "Botte 9", "capacity_liters": "500.00",
                                                      "retired_at": timezone.now().isoformat()})
    assert (created.status_code, created.json()["detail"]) == (403, "Solo un amministratore ritira una botte.")
    assert post(office, "/api/v1/storage-tanks/", {"code": "S9", "name": "Botte 9", "capacity_liters": "500.00"}).status_code == 201


def _replayed(first, second):
    return (first.status_code, second.status_code, second.get("Idempotent-Replayed")) == (200, 200, "true")


def test_the_agreed_due_date_and_the_payment_terms_are_idempotent(client):
    admin = login(client, R.ROLE_ADMIN)
    credit = PartitaCreditFactory()
    url = f"/api/v1/credits/{credit.id}/"
    later = (timezone.localdate() + timedelta(days=40)).isoformat()
    body, key = {"due_date": later, "agreement_note": "Dilazione concordata con la figlia"}, _key()
    first, second = patch(admin, url, body, **key), patch(admin, url, body, **key)
    assert _replayed(first, second) and "agreement_note" not in second.json()
    assert AuditEvent.objects.filter(event_type="credit.due_date_changed").count() == 1

    customer = CustomerFactory()
    terms_url, key = f"/api/v1/customers/{customer.id}/payment-terms/", _key()
    body = {"payment_terms_days": 20, "payment_terms_agreement": "Accordo con Giuseppina"}
    first, second = patch(admin, terms_url, body, **key), patch(admin, terms_url, body, **key)
    assert _replayed(first, second) and "payment_terms_agreement" not in second.json()
    assert AuditEvent.objects.filter(event_type="customer.payment_terms_changed").count() == 1


def test_closing_an_item_and_removing_an_allocation_or_a_link_are_idempotent(client):
    admin = login(client, R.ROLE_ADMIN)
    item = ReconciliationItemFactory(code="DOCUMENT_AMOUNT_MISMATCH")
    url, key = f"/api/v1/reconciliation/items/{item.id}/close/", _key()
    body = {"reason": "Verificato con il cliente al telefono"}
    first, second = post(admin, url, body, **key), post(admin, url, body, **key)
    assert _replayed(first, second) and second.json()["status"] == "closed" and "close_reason" not in second.json()
    assert AuditEvent.objects.filter(event_type="reconciliation.item_closed").count() == 1

    allocation = PaymentAllocationFactory()
    url, key = f"/api/v1/payments/{allocation.payment_id}/allocations/{allocation.id}/", _key()
    first, second = _delete(admin, url, **key), _delete(admin, url, **key)
    assert _replayed(first, second)
    assert AuditEvent.objects.filter(event_type="payment.unallocated").count() == 1

    link = FiscalDocumentCreditFactory()
    url, key = f"/api/v1/fiscal-documents/{link.document_id}/credits/{link.id}/", _key()
    first, second = _delete(admin, url, **key), _delete(admin, url, **key)
    assert _replayed(first, second)
    assert AuditEvent.objects.filter(event_type="fiscal_document.unlinked").count() == 1


# --- pushes: out of the request -------------------------------------------------------------------


@pytest.fixture
def queued(monkeypatch):
    """The push tasks started: (task name, payload)."""
    started = []
    for task in (push_notifications.deliver_push_event, push_notifications.deliver_staff_push):
        monkeypatch.setattr(task, "apply_async", lambda args, retry=True, _name=task.name, **kw: started.append((_name, args[0])))
    return started


def test_the_pushes_are_tasks_started_once_committed(queued, django_capture_on_commit_callbacks):
    AdminPolicyFactory(push_staff_events=True)
    with django_capture_on_commit_callbacks(execute=False) as callbacks:
        staff_alerts.publish("oil_correction.requested", id=5, batch_id=8, ticket_id=13)
        weighing = WeighingFactory()  # weighing.created, from the signal
        assert queued == []  # never before the commit, never in the request's own call
    for callback in callbacks:
        callback()
    assert [name for name, _payload in queued] == [
        "oilmill.push_notifications.deliver_staff_push", "oilmill.push_notifications.deliver_push_event",
    ]
    assert queued[0][1] == {"event": "oil_correction.requested", "id": 5, "batch_id": 8, "ticket_id": 13}
    assert (queued[1][1]["event"], queued[1][1]["id"]) == ("weighing.created", weighing.id)


def test_the_worker_registers_the_push_tasks():
    from oilmill import tasks

    assert tasks.deliver_push_event is push_notifications.deliver_push_event
    assert tasks.deliver_staff_push is push_notifications.deliver_staff_push


def test_a_broker_down_never_reaches_the_caller(monkeypatch, django_capture_on_commit_callbacks):
    def down(*args, **kwargs):
        raise ConnectionError("broker unreachable")

    monkeypatch.setattr(push_notifications.deliver_staff_push, "apply_async", down)
    AdminPolicyFactory(push_staff_events=True)
    with django_capture_on_commit_callbacks(execute=True):
        staff_alerts.publish("payment.recorded", id=1, customer_id=2)


def test_a_push_service_that_hangs_times_out_and_the_payment_is_recorded(client, monkeypatch, django_capture_on_commit_callbacks):
    import pywebpush
    import requests

    calls = []

    def hanging(subscription_info, data, **kwargs):
        calls.append(kwargs)
        raise requests.exceptions.Timeout("no answer")

    monkeypatch.setenv("OILMILL_VAPID_PUBLIC_KEY", "test-public-key")
    monkeypatch.setenv("OILMILL_VAPID_PRIVATE_KEY", "test-key")
    monkeypatch.setattr(pywebpush, "webpush", hanging)
    AdminPolicyFactory(push_staff_events=True)
    colleague = UserFactory(role=R.ROLE_ADMIN)
    UserProfile.objects.filter(user=colleague).update(notification_preferences=["payment.recorded"])
    PushSubscriptionFactory(user=colleague)
    office = login(client, R.ROLE_OFFICE)
    with django_capture_on_commit_callbacks(execute=True):
        response = post(office, "/api/v1/payments/", {"customer_id": CustomerFactory().id, "amount": "27.00", "method": "pos",
                                                      "fiscal_document": commercial()})
    assert response.status_code == 201
    assert calls and all((kwargs["timeout"], kwargs["ttl"]) == (5, 3600) for kwargs in calls)


# --- actor_id on the office events ----------------------------------------------------------------


@pytest.fixture
def sent(monkeypatch):
    events = []
    monkeypatch.setattr(realtime, "async_to_sync", lambda send: lambda group, message: events.append((group, message["payload"])))
    return events


def test_the_office_events_carry_their_author_and_its_own_push_is_skipped(sent, queued, django_capture_on_commit_callbacks):
    author = UserFactory(role=R.ROLE_OFFICE)
    with django_capture_on_commit_callbacks(execute=True):
        staff_alerts.publish("payment.recorded", actor=author, id=1, customer_id=2)
        staff_alerts.publish("credit.overdue", count=3)  # the digest: the system, no author
    assert sent == [("staff", {"event": "payment.recorded", "id": 1, "customer_id": 2, "actor_id": author.id}),
                    ("staff", {"event": "credit.overdue", "count": 3})]
    subscription = PushSubscription.objects.create(user=author, endpoint="https://push.example/author", p256dh="k", auth="a")
    assert push_notifications.recipients("payment.recorded", exclude_user_id=author.id).filter(pk=subscription.pk).count() == 0


def test_a_payment_and_a_correction_say_who_made_them(client, sent, django_capture_on_commit_callbacks):
    office = login(client, R.ROLE_OFFICE)
    with django_capture_on_commit_callbacks(execute=True):
        post(office, "/api/v1/payments/", {"customer_id": CustomerFactory().id, "amount": "27.00", "method": "pos",
                                           "fiscal_document": commercial()})
    (recorded,) = [payload for group, payload in sent if payload["event"] == "payment.recorded"]
    assert recorded["actor_id"] == office.user.id


# --- portal.locked ------------------------------------------------------------------------------------


def _link():
    customer = CustomerFactory(birth_date="1975-05-04")
    weighing = WeighingFactory(customer=customer)
    return PublicLink.for_weighing(weighing), weighing


def _wrong_birth_dates(client, link, days):
    for day in days:
        client.post(f"/api/v1/public/links/{link.token}/unlock/", f'{{"birth_date": "1975-05-{day}"}}', content_type="application/json")


def test_a_link_locked_by_wrong_birth_dates_tells_the_office_with_ids_only(client, sent, django_capture_on_commit_callbacks):
    from django.core.cache import cache

    cache.clear()
    link, weighing = _link()
    with django_capture_on_commit_callbacks(execute=True):
        _wrong_birth_dates(client, link, range(10, 15))
    assert ("staff", {"event": "portal.locked", "weighing_id": weighing.id, "status": "locked"}) in sent
    event = AuditEvent.objects.get(event_type="public.portal_locked")
    assert (event.payload["path"], event.payload["disabled"], event.actor_type) == ("birth_date", False, AuditEvent.ACTOR_ANONYMOUS)
    assert staff_alerts.summary()["locked_links"] == 1

    sent.clear()
    PublicLink.objects.filter(pk=link.pk).update(unlock_failures=14, unlock_locked_until=None)
    with django_capture_on_commit_callbacks(execute=True):
        _wrong_birth_dates(client, link, [20])
    assert sent == [("staff", {"event": "portal.locked", "weighing_id": weighing.id, "status": "disabled"})]
    PublicLink.objects.filter(pk=link.pk).update(unlock_failures=0, unlock_locked_until=None)
    assert staff_alerts.summary()["locked_links"] == 0
    cache.clear()


def test_portal_locked_is_an_office_type_on_for_the_staff_only():
    from oilmill import notification_prefs

    assert "portal.locked" in notification_prefs.STAFF_TYPES
    assert "portal.locked" in notification_prefs.default_preferences_for(R.ROLE_OFFICE)
    assert "portal.locked" not in notification_prefs.types_for(R.ROLE_TABLET)
    assert push_notifications.staff_push_text({"event": "portal.locked", "weighing_id": 3})[0] == "Link di una ricevuta bloccato"


def test_the_seed_0070_adds_portal_locked_to_the_staff_profiles_and_its_reverse_takes_it_out():
    seed = importlib.import_module("oilmill.migrations.0070_portal_locked_preference")
    office, tablet = UserFactory(role=R.ROLE_OFFICE), UserFactory(role=R.ROLE_TABLET)
    UserProfile.objects.filter(user=office).update(notification_preferences=["queue.updated"])
    UserProfile.objects.filter(user=tablet).update(notification_preferences=["queue.updated"])
    seed.seed(django_apps, None)
    assert UserProfile.objects.get(user=office).notification_preferences == ["queue.updated", "portal.locked"]
    assert UserProfile.objects.get(user=tablet).notification_preferences == ["queue.updated"]
    seed.unseed(django_apps, None)
    assert UserProfile.objects.get(user=office).notification_preferences == ["queue.updated"]


# --- the CSV cells: one rule ---------------------------------------------------------------------------


@pytest.mark.parametrize(("value", "cell"), [
    ("=HYPERLINK(\"http://x\")", "'=HYPERLINK(\"http://x\")"),
    ("+39 333 1234567", "'+39 333 1234567"),
    ("@SUM(A1)", "'@SUM(A1)"),
    ("\tTab", "'\tTab"),
    ("-3", "-3"),
    ("-12,5", "-12,5"),
    ("+4.50", "+4.50"),
    ("-1e5", "'-1e5"),
    ("Rossi", "Rossi"),
    (None, ""),
])
def test_one_rule_for_the_csv_text_cells(value, cell):
    assert spreadsheet.text_cell(value) == cell


def test_every_export_uses_the_shared_rule():
    from oilmill.views import compliance
    from oilmill.views import credits as credit_views
    from oilmill.views import reconciliation as reconciliation_views

    assert credit_views._csv_text is compliance._csv_text is spreadsheet.text_cell
    assert credit_views._csv_number is compliance._csv_kg is reconciliation_views._number is spreadsheet.number_cell
    assert reconciliation_views._cell("=1+1") == "'=1+1" and reconciliation_views._cell(True) == "sì"
    assert spreadsheet.number_cell(D("12.50")) == "12,50" and spreadsheet.number_cell(None) == ""
