"""Receipt PIN and customer-portal key (services.pins, permissions.PortalKeyRequired): F4, F5."""

import time
from datetime import timedelta

import pytest
from django.contrib.auth.models import AnonymousUser
from django.core import signing
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory
from rest_framework.views import APIView

from oilmill.models import AuditEvent, PublicLink
from oilmill.permissions import PORTAL_KEY_HEADER, PortalKeyRequired
from oilmill.services import pins
from oilmill.tests.factories import WeighingFactory

pytestmark = pytest.mark.django_db


@pytest.fixture
def link():
    return PublicLink.for_weighing(WeighingFactory())


# --- PIN ----------------------------------------------------------------------------------------


def test_a_pin_has_six_digits_and_only_its_hash_is_stored(link):
    link.unlock_failures = 7
    link.unlock_locked_until = timezone.now() + timedelta(hours=1)
    link.save()

    pin = pins.issue_pin(link)

    assert len(pin) == 6 and pin.isdigit()
    stored = PublicLink.objects.get(pk=link.pk)
    assert stored.pin_hash and pin not in stored.pin_hash
    assert stored.pin_issued_at is not None
    assert (stored.unlock_failures, stored.unlock_locked_until) == (0, None)  # the attempts restart
    assert (link.pin_hash, link.pin_issued_at) == (stored.pin_hash, stored.pin_issued_at)  # the caller's copy follows
    assert pins.check_pin(stored, pin)
    assert not AuditEvent.objects.filter(payload__icontains=pin).exists()


def test_a_new_pin_replaces_the_previous_one(link):
    first = pins.issue_pin(link)
    second = pins.issue_pin(link)
    stored = PublicLink.objects.get(pk=link.pk)
    if first != second:  # one chance in a million to draw the same PIN twice
        assert not pins.check_pin(stored, first)
    assert pins.check_pin(stored, second)


@pytest.mark.parametrize("candidate", [None, "", "12345", "1234567", "12345a", " 1 2 3", 123456])
def test_malformed_pins_never_match(link, candidate):
    pins.issue_pin(link)
    assert not pins.check_pin(PublicLink.objects.get(pk=link.pk), candidate)


def test_a_wrong_pin_or_a_link_without_pin_does_not_match(link):
    assert not pins.has_pin(link)
    assert not pins.check_pin(link, "000000")
    pin = pins.issue_pin(link)
    wrong = f"{(int(pin) + 1) % 1_000_000:06d}"
    assert not pins.check_pin(link, wrong)
    assert pins.check_pin(link, f" {pin} ")  # blanks around it are fine


def test_reissuing_the_link_removes_the_pin(link):
    pin = pins.issue_pin(link)
    old_token = link.token
    link.reissue()

    stored = PublicLink.objects.get(pk=link.pk)
    assert stored.token != old_token
    assert (stored.pin_hash, stored.pin_issued_at) == ("", None)
    assert not pins.check_pin(stored, pin)


# --- portal key -------------------------------------------------------------------------------


def test_a_portal_key_opens_its_link_only(link):
    pins.issue_pin(link)
    key = pins.portal_key(link)

    assert pins.verify_portal_key(link, key)
    other = PublicLink.for_weighing(WeighingFactory())
    pins.issue_pin(other)
    assert not pins.verify_portal_key(other, key)
    tampered = key[:-1] + ("A" if key[-1] != "A" else "B")
    assert not pins.verify_portal_key(link, tampered)
    assert not pins.verify_portal_key(link, "")
    assert not pins.verify_portal_key(link, None)
    # a key signed with another purpose (salt) is not a portal key
    assert not pins.verify_portal_key(link, signing.TimestampSigner(salt="other").sign(key.split(":")[0]))


def test_a_portal_key_expires_after_thirty_minutes(link, monkeypatch):
    pins.issue_pin(link)
    real_time = time.time()
    monkeypatch.setattr(signing.time, "time", lambda: real_time - 31 * 60)
    old_key = pins.portal_key(link)
    monkeypatch.setattr(signing.time, "time", lambda: real_time - 29 * 60)
    recent_key = pins.portal_key(link)
    monkeypatch.undo()

    assert not pins.verify_portal_key(link, old_key)
    assert pins.verify_portal_key(link, recent_key)


def test_a_new_pin_or_a_reissued_link_invalidates_the_keys(link):
    pins.issue_pin(link)
    key = pins.portal_key(link)
    pins.issue_pin(link)  # a reprint of the customer copy
    assert not pins.verify_portal_key(link, key)

    key = pins.portal_key(link)
    link.reissue()
    assert not pins.verify_portal_key(link, key)
    with pytest.raises(ValueError):
        pins.portal_key(link)  # no PIN, no key


# --- PortalKeyRequired ------------------------------------------------------------------------


class _PortalView(APIView):
    permission_classes = [PortalKeyRequired]

    def get(self, request, token):
        return Response({"link_id": request.portal_link.pk})


def _call(token, key=None):
    headers = {PORTAL_KEY_HEADER: key} if key else {}
    request = APIRequestFactory().get(f"/api/v1/public/links/{token}/portal/", headers=headers)
    request.user = AnonymousUser()
    return _PortalView.as_view()(request, token=token)


def test_the_portal_permission_wants_a_valid_key_and_no_user(link):
    pins.issue_pin(link)

    missing = _call(link.token)
    assert missing.status_code == 401
    assert missing.data["pin_required"] is True and missing.data["detail"]
    assert missing["WWW-Authenticate"].startswith("Portal-Key")
    assert _call(link.token, "not-a-key").status_code == 401

    granted = _call(link.token, pins.portal_key(link))
    assert granted.status_code == 200
    assert granted.data == {"link_id": link.pk}  # the view gets the link from the permission

    assert _call("unknown-token", pins.portal_key(link)).status_code == 404


def test_the_portal_permission_refuses_a_key_superseded_by_a_reprint(link):
    pins.issue_pin(link)
    key = pins.portal_key(link)
    pins.issue_pin(link)
    response = _call(link.token, key)
    assert response.status_code == 401 and response.data["pin_required"] is True


def test_the_portal_permission_refuses_a_revoked_or_expired_link_whatever_the_key(link):
    pins.issue_pin(link)
    key = pins.portal_key(link)
    # the admin's revocation keeps the PIN, so the key still verifies on its own
    PublicLink.objects.filter(pk=link.pk).update(revoked_at=timezone.now())
    assert pins.verify_portal_key(PublicLink.objects.get(pk=link.pk), key)

    revoked = _call(link.token, key)
    assert revoked.status_code == 410 and "pin_required" not in revoked.data

    stale = PublicLink.for_weighing(WeighingFactory())  # a delivery never queued: valid for a while
    PublicLink.objects.filter(pk=stale.pk).update(created_at=timezone.now() - timedelta(days=PublicLink.VALID_WITHOUT_TICKET_DAYS + 1))
    pins.issue_pin(stale)
    assert _call(stale.token, pins.portal_key(stale)).status_code == 410
    assert _call(stale.token).status_code == 410  # no key needed to learn it is gone, as the public pages say


# --- a new customer of the weighing -------------------------------------------------------------------


@pytest.mark.parametrize("path", ["assign-customer", "patch"])
def test_a_new_customer_of_the_weighing_ends_the_printed_qr_and_pin(client, path):
    import json

    from oilmill.models import UserProfile
    from oilmill.services import receipts
    from oilmill.tests.factories import CustomerFactory, UserFactory

    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    client.force_login(office)
    weighing = WeighingFactory(is_validated=False, customer=CustomerFactory())
    printed = receipts.print_receipt(weighing.pk, actor=office)
    other = CustomerFactory()
    if path == "assign-customer":
        response = client.post(f"/api/v1/weighings/{weighing.pk}/assign-customer/", json.dumps({"customer_id": other.id}),
                               content_type="application/json")
    else:
        response = client.patch(f"/api/v1/weighings/{weighing.pk}/", json.dumps({"customer_id": other.id}),
                                content_type="application/json")
    assert response.status_code == 200, response.content
    assert response.json()["public_link_reissued"] is True  # the UI asks to print the copy again

    link = PublicLink.objects.get(weighing=weighing)
    assert link.token != printed.token and (link.pin_hash, link.pin_issued_at) == ("", None)
    client.logout()
    old = client.post(f"/api/v1/public/links/{printed.token}/pin/", json.dumps({"pin": printed.pin}),
                      content_type="application/json")
    assert (old.status_code, old.json()["code"]) == (404, "not_found")
    event = AuditEvent.objects.get(event_type="public_link.reissued")
    assert (event.actor, event.payload) == (office, {"weighing_id": weighing.pk, "cause": "customer_changed"})


def test_the_first_customer_of_a_weighing_keeps_its_link():
    from oilmill.services import weighings
    from oilmill.tests.factories import CustomerFactory, UserFactory

    weighing = WeighingFactory(is_validated=False, customer=None)
    link = PublicLink.for_weighing(weighing)
    assigned, _warnings = weighings.assign_customer(weighing.pk, CustomerFactory(), actor=UserFactory())
    assert assigned.public_link_reissued is False
    assert PublicLink.objects.get(pk=link.pk).token == link.token
    assert not AuditEvent.objects.filter(event_type="public_link.reissued").exists()
