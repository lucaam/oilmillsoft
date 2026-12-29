"""The merge of a duplicate customer into the one kept (POST /api/v1/customers/{id}/merge/): the deliveries
follow the kept customer, the duplicate is deleted; documents and registrations block it."""

import json

import pytest
from django.db import connection
from django.utils import timezone

from oilmill.models import (
    AuditEvent,
    Customer,
    CustomerCampaignProfile,
    PartitaCredit,
    QueueTicket,
    UserProfile,
    Weighing,
)
from oilmill.services import credits
from oilmill.services import customers as customers_service
from oilmill.tests.factories import (
    CustomerCampaignProfileFactory,
    CustomerFactory,
    PartitaCreditFactory,
    QueueTicketFactory,
    TankMovementFactory,
    WeighingFactory,
)
from oilmill.tests.lock_helpers import interleave
from oilmill.tests.stock_helpers import login, post

R = UserProfile


def _url(customer):
    return f"/api/v1/customers/{customer.id}/merge/"


def _pair():
    """The full record kept and a duplicate quick-created at the weighing: two weighings, one in a
    queued partita, its compliance profile of the campaign, an objection to the reminders."""
    kept = CustomerFactory(customer_number="C0012", first_name="Maria", last_name="Lorusso", tax_code="LRSMRA70A41A662T")
    duplicate = CustomerFactory(customer_number="C0099", first_name="Maria", last_name="Lorusso", mobile="+393331234567", reminders_opt_out=True, reminders_opt_out_at=timezone.now())
    free = WeighingFactory(customer=duplicate, is_validated=False)
    queued = WeighingFactory(customer=duplicate)
    ticket = QueueTicketFactory(customer=duplicate, weighings=[queued])
    CustomerCampaignProfileFactory(customer=duplicate)
    return kept, duplicate, free, queued, ticket


@pytest.mark.django_db
def test_the_deliveries_of_the_duplicate_follow_the_kept_customer(client):
    kept, duplicate, free, queued, ticket = _pair()
    versions = {free.id: free.version, queued.id: queued.version}
    login(client, R.ROLE_ADMIN)

    response = post(client, _url(kept), {"duplicate_id": duplicate.id})

    assert response.status_code == 200, response.content
    body = response.json()
    assert (body["customer"]["id"], body["merged_customer_id"], body["merged_customer_number"]) == (
        kept.id, duplicate.id, "C0099")
    assert body["moved"] == {"weighings": 2, "partite": 1, "credits": 0, "campaign_profiles": 1, "bookings": 0}
    assert (body["blockers"], body["dry_run"]) == ([], False)
    assert body["fields_only_on_duplicate"] == ["mobile"]
    assert not Customer.objects.filter(pk=duplicate.id).exists()
    assert set(Weighing.objects.filter(pk__in=versions).values_list("customer_id", flat=True)) == {kept.id}
    assert all(Weighing.objects.get(pk=pk).version == version + 1 for pk, version in versions.items())  # If-Match
    assert QueueTicket.objects.get(pk=ticket.id).customer_id == kept.id
    assert CustomerCampaignProfile.objects.get().customer_id == kept.id
    kept.refresh_from_db()
    assert kept.reminders_opt_out is True  # the objection is the person's
    (event,) = AuditEvent.objects.filter(event_type="customer.merged")
    assert event.actor == client.user and event.target_id == str(kept.id)
    assert event.payload == {
        "customer_id": kept.id, "customer_number": "C0012", "merged_customer_id": duplicate.id,
        "merged_customer_number": "C0099", "weighing_ids": sorted(versions), "queue_ticket_ids": [ticket.id],
        "credit_ids": [], "moved": body["moved"], "fields": ["reminders_opt_out"],
    }
    assert "Lorusso" not in json.dumps(event.payload) and "3331234567" not in json.dumps(event.payload)


@pytest.mark.django_db
def test_a_dry_run_tells_what_would_move_and_changes_nothing(client):
    kept, duplicate, free, _queued, _ticket = _pair()
    login(client, R.ROLE_ADMIN)

    response = post(client, _url(kept), {"duplicate_id": duplicate.id, "dry_run": True})

    assert response.status_code == 200, response.content
    assert (response.json()["moved"]["weighings"], response.json()["dry_run"]) == (2, True)
    assert Customer.objects.filter(pk=duplicate.id).exists()
    assert Weighing.objects.get(pk=free.id).customer_id == duplicate.id
    assert not AuditEvent.objects.filter(event_type="customer.merged").exists()


@pytest.mark.django_db
def test_the_open_credit_of_a_partita_follows_it(client):
    kept, duplicate = CustomerFactory(), CustomerFactory()
    credit = PartitaCreditFactory(ticket__customer=duplicate)
    login(client, R.ROLE_ADMIN)

    response = post(client, _url(kept), {"duplicate_id": duplicate.id})

    assert response.status_code == 200, response.content
    credit.refresh_from_db()
    assert (credit.customer_id, credit.ticket.customer_id, response.json()["moved"]["credits"]) == (kept.id, kept.id, 1)


@pytest.mark.django_db
def test_a_closed_credit_of_the_duplicate_moves_too(client):
    # the duplicate is deleted and its closed credits are the same person's: every credit moves
    kept, duplicate = CustomerFactory(), CustomerFactory()
    credit = PartitaCreditFactory(ticket__customer=duplicate, status=PartitaCredit.STATUS_SETTLED)
    login(client, R.ROLE_ADMIN)
    response = post(client, _url(kept), {"duplicate_id": duplicate.id})
    assert response.status_code == 200, response.content
    credit.refresh_from_db()
    assert (credit.customer_id, response.json()["moved"]["credits"]) == (kept.id, 1)


@pytest.mark.django_db
def test_oil_in_a_tank_or_a_document_of_the_duplicate_blocks_the_merge(client):
    kept, duplicate = CustomerFactory(), CustomerFactory()
    weighing = WeighingFactory(customer=duplicate)
    TankMovementFactory(owner=duplicate)
    login(client, R.ROLE_ADMIN)

    preview = post(client, _url(kept), {"duplicate_id": duplicate.id, "dry_run": True})
    refused = post(client, _url(kept), {"duplicate_id": duplicate.id})

    assert preview.json()["blockers"] == ["tank_movements"]
    assert refused.status_code == 409
    assert (refused.json()["code"], refused.json()["blockers"]) == ("merge_blocked", ["tank_movements"])
    assert Customer.objects.filter(pk=duplicate.id).exists()
    assert Weighing.objects.get(pk=weighing.id).customer_id == duplicate.id
    assert not AuditEvent.objects.filter(event_type="customer.merged").exists()


@pytest.mark.django_db
def test_two_compliance_profiles_of_the_same_campaign_block_the_merge(client):
    kept, duplicate = CustomerFactory(), CustomerFactory()
    CustomerCampaignProfileFactory(customer=kept)
    CustomerCampaignProfileFactory(customer=duplicate)
    login(client, R.ROLE_ADMIN)

    refused = post(client, _url(kept), {"duplicate_id": duplicate.id})

    assert (refused.status_code, refused.json()["blockers"]) == (409, ["campaign_profiles"])
    assert CustomerCampaignProfile.objects.filter(customer=duplicate).exists()


@pytest.mark.django_db
@pytest.mark.parametrize("role", [R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER, None])
def test_only_the_admins_merge_customers(client, role):
    kept, duplicate, free, _queued, _ticket = _pair()
    login(client, role)

    assert post(client, _url(kept), {"duplicate_id": duplicate.id}).status_code == 403
    assert Customer.objects.filter(pk=duplicate.id).exists()
    assert Weighing.objects.get(pk=free.id).customer_id == duplicate.id


@pytest.mark.django_db
def test_a_merge_names_an_existing_other_customer(client):
    kept = CustomerFactory()
    login(client, R.ROLE_ADMIN)

    same = post(client, _url(kept), {"duplicate_id": kept.id})
    missing = post(client, _url(kept), {})
    unknown = post(client, _url(kept), {"duplicate_id": 999999})

    assert (same.status_code, same.json()["code"], same.json()["field"]) == (400, "merge_same_customer", "duplicate_id")
    assert (missing.status_code, missing.json()["code"], missing.json()["field"]) == (400, "invalid_parameter", "duplicate_id")
    assert (unknown.status_code, unknown.json()["code"]) == (404, "not_found")
    assert Customer.objects.filter(pk=kept.id).exists()


def test_every_relation_of_a_customer_either_moves_or_blocks_the_merge():
    """A new model citing the customer blocks the merge until it is classified here."""
    moved = {code for code in customers_service.MERGE_MOVES.values()}
    accessors = {relation.get_accessor_name(): relation.related_model for relation in Customer._meta.related_objects}
    following = {name for name, model in accessors.items()
                 if model in {model for model, _field in customers_service.MERGE_MOVES}}
    assert moved == {"weighings", "partite", "credits", "campaign_profiles", "bookings"}
    assert following == {"weighings", "queue_tickets", "credits", "campaign_profiles", "bookings"}
    assert set(accessors) - following == {
        "tank_movements", "fiscal_documents", "payments", "olive_intakes", "supplier_payments", "purchase_contracts",
        "oil_sales_to_mill", "bulk_oil_purchases", "bulk_oil_receptions", "purchase_documents", "member",
        "reconciliation_items", "bottling_orders", "bottling_runs", "finished_goods_returns", "delivery_notes",
        "sian_operations", "principal_sian_operations", "oil_classifications", "byproduct_sales", "retail_sales",
        "oil_samples", "pomace_movements", "pomace_received", "spreading_parcels", "einvoices",
    }


@pytest.mark.django_db(transaction=True)
def test_two_opposite_merges_of_the_same_pair_never_deadlock(monkeypatch):
    first, second = CustomerFactory(), CustomerFactory()
    WeighingFactory(customer=first)
    WeighingFactory(customer=second)
    locks = [(credits, "lock_customer")]
    forward = ("forward", lambda: customers_service.merge(first.id, second.id, actor=None), locks)
    backward = ("backward", lambda: customers_service.merge(second.id, first.id, actor=None), locks)

    result = interleave(monkeypatch, forward, backward, refusals=(customers_service.CustomerError,))

    assert not result["errors"], result
    assert result["overlap"] == "follower_waiting", result  # the same first lock: the lower id
    assert result["outcomes"] == {"forward": "ok", "backward": "not_found"}
    assert list(Customer.objects.values_list("id", flat=True)) == [first.id]
    assert Weighing.objects.filter(customer_id=first.id).count() == 2
    connection.close()
