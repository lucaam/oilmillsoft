"""F2, provenance on the weighing (WP-PROV, docs/specs/fase-2-funzioni-competitor.md §4 F2):
who edits it and when, parcel validation, the partita invariant through the API, the
customer's parcels, privacy of the public pages, cultivars and their role matrix, audit."""

import json
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from oilmill.models import (
    AuditEvent,
    Campaign,
    Cultivar,
    PublicLink,
    PurchaseContract,
    QueueTicket,
    UserProfile,
    Weighing,
    WeighingParcel,
)
from oilmill.services import provenance as service
from oilmill.services import weighings as lifecycle
from oilmill.services.partita import PartitaError, attach_weighings, create_partita
from oilmill.tests.factories import (
    CultivarFactory,
    CustomerFactory,
    QueueTicketFactory,
    UserFactory,
    WeighingFactory,
    WeighingParcelFactory,
)

pytestmark = pytest.mark.django_db

R = UserProfile
ROLES = [R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER, None]
BARI = "072006"


def _as(client, role):
    if role is None:
        client.logout()
        return None
    user = UserFactory(role=role)
    client.force_login(user)
    return user


def _put(client, weighing, payload, **headers):
    return client.put(f"/api/v1/weighings/{weighing.pk}/provenance/", json.dumps(payload), content_type="application/json",
                      **headers)


def _send(client, method, url, payload=None):
    return getattr(client, method)(url, json.dumps(payload or {}), content_type="application/json")


def _body(**overrides):
    coratina = CultivarFactory(name="Coratina")
    return {
        "cultivar_id": coratina.id, "harvest_date": "2026-11-10", "harvest_method": "hand", "is_organic": True,
        "certification": "", "certification_name": "",
        "parcels": [{"comune_code": BARI, "sezione": "", "foglio": "12", "particella": "345"}],
        **overrides,
    }


# --- who edits, and when ------------------------------------------------------------------------


def test_forklift_edits_a_weighing_until_it_is_validated(client):
    _as(client, R.ROLE_FORKLIFT)
    weighing = WeighingFactory(is_validated=False, source="manual")
    response = _put(client, weighing, _body())
    assert response.status_code == 200, response.content
    data = response.json()
    assert (data["cultivar"], data["is_organic"], data["changed"]) == ("Coratina", True, True)
    assert data["parcels"] == [{"comune_code": BARI, "comune_name": "Bari", "sezione": "", "foglio": "12", "particella": "345"}]
    assert response["ETag"] == f'"{data["version"]}"'

    validated = WeighingFactory(is_validated=True)
    refused = _put(client, validated, _body())
    assert refused.status_code == 403 and refused.json()["code"] == "validated_weighing_staff_only"
    assert not validated.parcels.exists()
    assert client.get(f"/api/v1/weighings/{validated.pk}/provenance/").json()["can_edit"] is False


def test_office_edits_a_validated_weighing_in_a_queued_partita_not_in_a_milling_one(client):
    _as(client, R.ROLE_OFFICE)
    queued = WeighingFactory()
    QueueTicketFactory(customer=queued.customer, weighings=[queued])
    assert _put(client, queued, _body()).status_code == 200

    milled = WeighingFactory()
    ticket = QueueTicketFactory(customer=milled.customer, weighings=[milled], status=QueueTicket.STATUS_MILLING)
    refused = _put(client, milled, _body())
    assert refused.status_code == 409
    body = refused.json()
    assert (body["code"], body["queue_ticket_id"], body["current_status"]) == ("partita_milling", ticket.id, "milling")
    milled.refresh_from_db()
    assert milled.cultivar_id is None


def test_admin_corrects_the_provenance_after_milling_with_audit(client):
    admin = _as(client, R.ROLE_ADMIN)
    weighing = WeighingFactory(is_organic=True)
    WeighingParcelFactory(weighing=weighing, foglio="1", particella="2")
    QueueTicketFactory(customer=weighing.customer, weighings=[weighing], status=QueueTicket.STATUS_COMPLETED)

    response = _put(client, weighing, _body(is_organic=True, certification="DOP", certification_name=" Terra di Bari "))
    assert response.status_code == 200, response.content
    assert (response.json()["certification"], response.json()["certification_name"]) == ("dop", "Terra di Bari")

    event = AuditEvent.objects.get(event_type="weighing.provenance_changed")
    assert event.actor == admin and event.target_id == str(weighing.pk)
    assert event.before["parcels"] == [{"comune_code": BARI, "sezione": "", "foglio": "1", "particella": "2"}]
    assert event.before["cultivar"] is None
    assert event.after["cultivar"] == "Coratina" and event.after["certification"] == "dop"
    assert event.after["parcels"] == [{"comune_code": BARI, "sezione": "", "foglio": "12", "particella": "345"}]
    assert sorted(event.payload["fields"]) == sorted(["cultivar", "harvest_date", "harvest_method", "certification",
                                                      "certification_name", "parcels"])


@pytest.mark.parametrize("role, get, put", [
    (R.ROLE_SUPERUSER, 200, 200), (R.ROLE_ADMIN, 200, 200), (R.ROLE_OFFICE, 200, 200), (R.ROLE_FORKLIFT, 200, 200),
    (R.ROLE_TABLET, 403, 403), (R.ROLE_VIEWER, 403, 403), (None, 403, 403),
])
def test_the_provenance_endpoint_role_matrix(client, role, get, put):
    weighing = WeighingFactory(is_validated=False)
    _as(client, role)
    assert client.get(f"/api/v1/weighings/{weighing.pk}/provenance/").status_code == get
    assert _put(client, weighing, _body()).status_code == put


def test_an_unchanged_provenance_writes_nothing_and_parcels_alone_bump_the_version(client):
    _as(client, R.ROLE_OFFICE)
    weighing = WeighingFactory()
    first = _put(client, weighing, _body()).json()
    again = _put(client, weighing, _body())
    assert again.json()["changed"] is False and again.json()["version"] == first["version"]
    assert AuditEvent.objects.filter(event_type="weighing.provenance_changed").count() == 1

    more = _body(parcels=[*_body()["parcels"], {"comune_code": BARI, "foglio": "12", "particella": "346"}])
    updated = _put(client, weighing, more).json()
    assert updated["version"] == first["version"] + 1 and len(updated["parcels"]) == 2


def test_if_match_refuses_a_stale_provenance(client):
    _as(client, R.ROLE_OFFICE)
    weighing = WeighingFactory()
    stale = weighing.version
    Weighing.objects.get(pk=weighing.pk).save()  # someone else changed it
    response = _put(client, weighing, _body(), HTTP_IF_MATCH=f'"{stale}"')
    assert response.status_code == 412 and response.json()["code"] == "version_mismatch"
    assert not WeighingParcel.objects.filter(weighing=weighing).exists()
    assert _put(client, weighing, _body(), HTTP_IF_MATCH=f'"{stale + 1}"').status_code == 200


def test_the_put_is_idempotent_with_a_key(client):
    _as(client, R.ROLE_OFFICE)
    weighing = WeighingFactory()
    key = "3f0c4a52-9a7e-4a8b-9c1d-2b6f7e8a9b0c"
    first = _put(client, weighing, _body(), HTTP_IDEMPOTENCY_KEY=key)
    replay = _put(client, weighing, _body(), HTTP_IDEMPOTENCY_KEY=key)
    assert first.status_code == replay.status_code == 200
    assert replay["Idempotent-Replayed"] == "true"
    assert AuditEvent.objects.filter(event_type="weighing.provenance_changed").count() == 1


# --- validation ------------------------------------------------------------------------------------


@pytest.mark.parametrize("parcels, field", [
    ([{"comune_code": "999999", "foglio": "1", "particella": "2"}], "parcels[0].comune_code"),
    ([{"comune_code": BARI, "foglio": "12", "particella": ""}], "parcels[0].particella"),
    ([{"comune_code": BARI, "foglio": "", "particella": "345"}], "parcels[0].foglio"),
    ([{"comune_code": BARI, "foglio": "12", "particella": str(n)} for n in range(21)], "parcels"),
    ([{"comune_code": BARI, "foglio": "12", "particella": "1"}, {"comune_code": BARI, "foglio": "12", "particella": "1"}],
     "parcels[1]"),
    ([{"comune_code": BARI, "foglio": "123456789", "particella": "1"}], "parcels[0].foglio"),
    ("12/345", "parcels"),
])
def test_invalid_parcels_are_refused(client, parcels, field):
    _as(client, R.ROLE_OFFICE)
    weighing = WeighingFactory()
    response = _put(client, weighing, _body(parcels=parcels))
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_provenance" and field in response.json()["errors"]
    assert not WeighingParcel.objects.filter(weighing=weighing).exists()


def test_twenty_parcels_are_accepted(client):
    _as(client, R.ROLE_OFFICE)
    weighing = WeighingFactory()
    parcels = [{"comune_code": BARI, "foglio": "12", "particella": str(n)} for n in range(20)]
    assert _put(client, weighing, _body(parcels=parcels)).status_code == 200
    assert weighing.parcels.count() == 20


@pytest.mark.parametrize("override, field", [
    ({"cultivar_id": 999999}, "cultivar_id"),
    ({"harvest_date": "10/11/2026"}, "harvest_date"),
    ({"harvest_method": "drone"}, "harvest_method"),
    ({"is_organic": "maybe"}, "is_organic"),
    ({"certification": "stg"}, "certification"),
    ({"certification": "dop", "certification_name": "x" * 121}, "certification_name"),
])
def test_invalid_fields_are_refused(client, override, field):
    _as(client, R.ROLE_OFFICE)
    response = _put(client, WeighingFactory(), _body(**override))
    assert response.status_code == 400 and field in response.json()["errors"]


def test_a_certification_name_without_certification_is_dropped(client):
    _as(client, R.ROLE_OFFICE)
    data = _put(client, WeighingFactory(), _body(certification="", certification_name="Terra di Bari")).json()
    assert data["certification_name"] == ""


# --- the partita invariant ---------------------------------------------------------------------------


def test_organic_and_conventional_never_share_a_partita(client):
    _as(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    organic, conventional = WeighingFactory(customer=customer, is_organic=True), WeighingFactory(customer=customer)

    mixed = _send(client, "post", "/api/v1/queue-tickets/enqueue-weighings/",
                  {"customer_id": customer.id, "weighing_ids": [organic.id, conventional.id]})
    assert mixed.status_code == 400, mixed.content
    assert not QueueTicket.objects.filter(customer=customer).exists()

    # weighings/{id}/enqueue: each delivery gets a partita of its own group
    first = _send(client, "post", f"/api/v1/weighings/{organic.id}/enqueue/")
    second = _send(client, "post", f"/api/v1/weighings/{conventional.id}/enqueue/")
    assert first.status_code == second.status_code == 201, (first.content, second.content)
    organic.refresh_from_db()
    conventional.refresh_from_db()
    assert organic.queue_ticket_id != conventional.queue_ticket_id

    # attach: a conventional delivery never joins the organic partita
    late = WeighingFactory(customer=customer)
    with pytest.raises(PartitaError):
        attach_weighings(organic.queue_ticket, [late])
    late.refresh_from_db()
    assert late.queue_ticket_id is None


def test_two_groups_give_two_suggestions_and_two_partite(client):
    _as(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    organic, conventional = WeighingFactory(customer=customer), WeighingFactory(customer=customer)
    assert _put(client, organic, _body(is_organic=True)).status_code == 200
    rows = [row for row in client.get("/api/v1/queue-tickets/suggestions/").json() if row["customer_id"] == customer.id]
    assert sorted(row["group"]["is_organic"] for row in rows) == [False, True]
    for row in rows:
        response = _send(client, "post", "/api/v1/queue-tickets/enqueue-weighings/", {**row["group"], "customer_id": customer.id})
        assert response.status_code == 201, response.content
    tickets = QueueTicket.objects.filter(customer=customer)
    assert tickets.count() == 2
    assert sorted(sorted(t.weighings.values_list("id", flat=True)) for t in tickets) == [[organic.id], [conventional.id]]


def test_changing_the_group_of_a_queued_delivery_is_refused_if_the_partita_would_mix(client):
    _as(client, R.ROLE_OFFICE)
    customer = CustomerFactory()
    one, two = WeighingFactory(customer=customer), WeighingFactory(customer=customer)
    ticket = create_partita(customer, [one, two], status=QueueTicket.STATUS_QUEUED)

    refused = _put(client, one, _body(is_organic=True))
    assert refused.status_code == 409 and refused.json()["code"] == "partita_mixed"
    assert refused.json()["queue_ticket_id"] == ticket.id
    one.refresh_from_db()
    assert one.is_organic is False and not one.parcels.exists()

    # the cultivar and the parcels are not the group: they change freely
    assert _put(client, one, _body(is_organic=False)).status_code == 200
    # alone in its partita a delivery may change group (the partita follows it)
    alone = WeighingFactory(customer=customer)
    create_partita(customer, [alone], status=QueueTicket.STATUS_QUEUED)
    assert _put(client, alone, _body(is_organic=True)).status_code == 200


def test_an_admin_corrects_a_milled_partita_one_delivery_at_a_time(client):
    _as(client, R.ROLE_ADMIN)
    customer = CustomerFactory()
    one, two = WeighingFactory(customer=customer, is_organic=True), WeighingFactory(customer=customer, is_organic=True)
    QueueTicketFactory(customer=customer, weighings=[one, two], status=QueueTicket.STATUS_COMPLETED)
    # wrongly flagged organic: the deliveries can no longer leave the partita, so no 409
    assert _put(client, one, _body(is_organic=False)).status_code == 200
    assert _put(client, two, _body(is_organic=False)).status_code == 200
    assert not Weighing.objects.filter(pk__in=[one.pk, two.pk], is_organic=True).exists()


def test_a_cultivar_deleted_meanwhile_is_a_400_not_a_broken_key(client, monkeypatch):
    _as(client, R.ROLE_OFFICE)
    weighing = WeighingFactory()
    body = _body()
    original = service.clean

    def clean_then_delete(data):
        values = original(data)
        Cultivar.objects.filter(pk=values["cultivar"].pk).delete()  # another administrator
        return values

    monkeypatch.setattr(service, "clean", clean_then_delete)
    response = _put(client, weighing, body)
    assert response.status_code == 400 and "cultivar_id" in response.json()["errors"]


# --- the customer's parcels, privacy ----------------------------------------------------------------


def test_the_suggested_parcels_are_the_customers_own_latest_distinct(client):
    _as(client, R.ROLE_FORKLIFT)
    customer, other = CustomerFactory(), CustomerFactory()
    old = WeighingFactory(customer=customer, occurred_at=timezone.now() - timedelta(days=3))
    new = WeighingFactory(customer=customer)
    WeighingParcelFactory(weighing=old, foglio="12", particella="345")
    WeighingParcelFactory(weighing=new, foglio="12", particella="345")  # the same parcel again
    WeighingParcelFactory(weighing=old, foglio="7", particella="8", sezione="B")
    WeighingParcelFactory(weighing=WeighingFactory(customer=other), foglio="99", particella="999")

    rows = client.get(f"/api/v1/provenance/customer-parcels/?customer_id={customer.id}").json()
    assert [(r["foglio"], r["particella"]) for r in rows] == [("12", "345"), ("7", "8")]
    assert rows[0]["comune_name"] == "Bari" and rows[1]["sezione"] == "B"
    assert client.get("/api/v1/provenance/customer-parcels/").status_code == 400

    for n in range(55):
        WeighingParcelFactory(weighing=new, foglio="1", particella=f"p{n}")
    assert len(client.get(f"/api/v1/provenance/customer-parcels/?customer_id={customer.id}").json()) == 50


@pytest.mark.parametrize("role, code", [
    (R.ROLE_SUPERUSER, 200), (R.ROLE_ADMIN, 200), (R.ROLE_OFFICE, 200), (R.ROLE_FORKLIFT, 200),
    (R.ROLE_TABLET, 403), (R.ROLE_VIEWER, 403), (None, 403),
])
def test_the_customer_parcels_role_matrix(client, role, code):
    customer = CustomerFactory()
    _as(client, role)
    assert client.get(f"/api/v1/provenance/customer-parcels/?customer_id={customer.id}").status_code == code


def test_the_public_link_never_shows_the_parcels(client):
    weighing = WeighingFactory(is_organic=True, cultivar=CultivarFactory(name="Coratina"))
    WeighingParcelFactory(weighing=weighing, comune_code=BARI, foglio="9876", particella="54321")
    QueueTicketFactory(customer=weighing.customer, weighings=[weighing])
    token = PublicLink.for_weighing(weighing).token
    client.logout()
    response = client.get(f"/api/v1/public/links/{token}/")
    assert response.status_code == 200
    text = response.content.decode()
    assert "54321" not in text and "9876" not in text and "particella" not in text and "foglio" not in text


def test_the_deletion_snapshot_keeps_the_provenance(client):
    admin = _as(client, R.ROLE_ADMIN)
    weighing = WeighingFactory(is_validated=False)
    assert _put(client, weighing, _body()).status_code == 200
    lifecycle.delete(weighing.pk, actor=admin)
    event = AuditEvent.objects.get(event_type="weighing.deleted")
    assert event.payload["provenance"]["cultivar"] == "Coratina"
    assert event.payload["provenance"]["parcels"][0]["particella"] == "345"


# --- cultivars ---------------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_the_cultivar_role_matrix(client, role):
    used = CultivarFactory(name="Usata")
    free = CultivarFactory(name="Libera")
    WeighingFactory(cultivar=used)
    _as(client, role)
    readers = (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT)
    admins = (R.ROLE_SUPERUSER, R.ROLE_ADMIN)
    assert client.get("/api/v1/cultivars/").status_code == (200 if role in readers else 403)
    created = _send(client, "post", "/api/v1/cultivars/", {"name": f"Nuova {role}"})
    assert created.status_code == (201 if role in admins else 403)
    assert _send(client, "patch", f"/api/v1/cultivars/{free.id}/", {"is_active": False}).status_code == (200 if role in admins else 403)
    assert client.delete(f"/api/v1/cultivars/{used.id}/").status_code == (409 if role in admins else 403)
    assert client.delete(f"/api/v1/cultivars/{free.id}/").status_code == (204 if role in admins else 403)
    assert Cultivar.objects.filter(pk=used.pk).exists()


IN_USE = "La cultivar è già usata da pesate o contratti registrati: creane una nuova e disattiva questa."


def test_a_cultivar_in_use_keeps_its_name(client):
    _as(client, R.ROLE_ADMIN)
    used = CultivarFactory(name="Coratina")
    WeighingFactory(cultivar=used)
    refused = _send(client, "patch", f"/api/v1/cultivars/{used.id}/", {"name": "Coratina di Andria"})
    assert (refused.status_code, refused.json().get("code"), refused.json().get("detail")) == (409, "cultivar_in_use", IN_USE)
    assert Cultivar.objects.get(pk=used.pk).name == "Coratina"
    # a purchase contract uses it too
    contracted = CultivarFactory(name="Peranzana")
    today = timezone.localdate()
    PurchaseContract.objects.create(counterparty=CustomerFactory(), campaign=Campaign.for_date(today), year=today.year, number=1,
                                    subject=PurchaseContract.SUBJECT_OLIVES, start_date=today, end_date=today,
                                    price_mode=PurchaseContract.PRICE_PER_KG_OLIVES, cultivar=contracted)
    refused = _send(client, "patch", f"/api/v1/cultivars/{contracted.id}/", {"name": "Peranzana di Torremaggiore"})
    assert (refused.status_code, refused.json().get("code"), refused.json().get("detail")) == (409, "cultivar_in_use", IN_USE)
    assert Cultivar.objects.get(pk=contracted.pk).name == "Peranzana"
    assert not AuditEvent.objects.filter(event_type="cultivar.updated").exists()
    # it is deactivated, and a new one is made
    assert _send(client, "patch", f"/api/v1/cultivars/{used.id}/", {"is_active": False}).status_code == 200
    assert _send(client, "patch", f"/api/v1/cultivars/{used.id}/", {"name": "Coratina", "is_active": True}).status_code == 200
    assert _send(client, "post", "/api/v1/cultivars/", {"name": "Coratina di Andria"}).status_code == 201
    free = CultivarFactory(name="Libera")
    assert _send(client, "patch", f"/api/v1/cultivars/{free.id}/", {"name": "Libera rinominata"}).json()["name"] == "Libera rinominata"


def test_the_cultivars_say_whether_a_delivery_uses_them(client, django_assert_max_num_queries):
    _as(client, R.ROLE_OFFICE)
    used = CultivarFactory(name="Coratina")
    WeighingFactory(cultivar=used)
    free = CultivarFactory(name="Libera")
    rows = {row["id"]: row for row in client.get("/api/v1/cultivars/").json()}
    assert (rows[used.id].get("in_use"), rows[free.id].get("in_use")) == (True, False)
    assert client.get(f"/api/v1/cultivars/{used.id}/").json().get("in_use") is True
    with CaptureQueriesContext(connection) as one:
        client.get("/api/v1/cultivars/")
    for index in range(5):
        WeighingFactory(cultivar=CultivarFactory(name=f"Altra {index}"))
    with django_assert_max_num_queries(len(one)):
        assert len(client.get("/api/v1/cultivars/").json()) >= 7


def test_cultivars_are_created_deactivated_and_deleted_with_audit(client):
    admin = _as(client, R.ROLE_ADMIN)
    created = _send(client, "post", "/api/v1/cultivars/", {"name": "  Ogliarola salentina "})
    assert created.status_code == 201 and created.json()["name"] == "Ogliarola salentina"
    cultivar_id = created.json()["id"]
    duplicate = _send(client, "post", "/api/v1/cultivars/", {"name": "ogliarola SALENTINA"})
    assert duplicate.status_code == 409 and duplicate.json()["code"] == "duplicate_name"
    assert _send(client, "post", "/api/v1/cultivars/", {"name": " "}).status_code == 400

    assert _send(client, "patch", f"/api/v1/cultivars/{cultivar_id}/", {"is_active": False}).json()["is_active"] is False
    active = [c["id"] for c in client.get("/api/v1/cultivars/?active=1").json()]
    assert cultivar_id not in active and cultivar_id in [c["id"] for c in client.get("/api/v1/cultivars/").json()]

    WeighingFactory(cultivar_id=cultivar_id)
    in_use = client.delete(f"/api/v1/cultivars/{cultivar_id}/")
    assert in_use.status_code == 409 and in_use.json()["code"] == "cultivar_in_use"
    Weighing.objects.filter(cultivar_id=cultivar_id).update(cultivar=None)
    assert client.delete(f"/api/v1/cultivars/{cultivar_id}/").status_code == 204

    events = list(AuditEvent.objects.filter(event_type__startswith="cultivar.").order_by("id"))
    assert [e.event_type for e in events] == ["cultivar.created", "cultivar.updated", "cultivar.deleted"]
    assert all(e.actor == admin for e in events)
    assert events[1].before == {"name": "Ogliarola salentina", "is_active": True} and events[1].after["is_active"] is False
    assert events[2].payload["cultivar_id"] == cultivar_id


def test_the_seeded_cultivars_are_listed_by_name(client):
    _as(client, R.ROLE_FORKLIFT)
    names = [c["name"] for c in client.get("/api/v1/cultivars/?active=1").json()]
    assert "Coratina" in names and names == sorted(names)


def test_the_service_checks_the_role_under_the_lock():
    forklift = UserFactory(role=R.ROLE_FORKLIFT)
    weighing = WeighingFactory(is_validated=False)
    Weighing.objects.filter(pk=weighing.pk).update(is_validated=True)  # validated meanwhile
    with pytest.raises(service.ProvenanceError) as exc:
        service.update(weighing.pk, {"is_organic": True}, actor=forklift)
    assert exc.value.status == 403
    assert Weighing.objects.get(pk=weighing.pk).net_kg == Decimal("250.000")
