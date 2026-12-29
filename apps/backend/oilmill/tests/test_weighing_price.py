from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework.test import APIClient, APITestCase

from oilmill.models import AppConfiguration, Customer, UserProfile


class WeighingPriceTests(APITestCase):
    def setUp(self):
        self.client = APIClient()
        user = get_user_model().objects.create_user(username='weighing_price_admin', password='pass12345')
        profile = UserProfile.objects.get(user=user)
        profile.role = UserProfile.ROLE_ADMIN
        profile.is_active = True
        profile.save(update_fields=['role', 'is_active', 'updated_at'])
        self.client.force_authenticate(user=user)
        # ensure config present
        AppConfiguration.objects.all().delete()
        self.config = AppConfiguration.get_current()
        self.config.member_price_per_kg = Decimal('2.50')
        self.config.non_member_price_per_kg = Decimal('3.75')
        self.config.save()

        # create a member and a non-member customer
        self.member = Customer.objects.create(customer_number='100', full_name='Mario Rossi', first_name='Mario', last_name='Rossi', is_member=True)
        self.non_member = Customer.objects.create(customer_number='200', full_name='Luigi Bianchi', first_name='Luigi', last_name='Bianchi', is_member=False)

    def test_manual_create_sets_default_price_for_member(self):
        url = '/api/v1/weighings/manual/'
        payload = {
            'customer_id': self.member.id,
            'occurred_at': '2026-06-12T10:00:00Z',
            'gross_kg': 100.0,
        }
        r = self.client.post(url, payload, format='json')
        self.assertEqual(r.status_code, 201)
        data = r.json()
        self.assertIn('applied_price_per_kg', data)
        # 4 decimals on every write path (F3): the default price comes from services.pricing
        self.assertEqual(data['applied_price_per_kg'], '2.5000')

    def test_validate_sets_default_price_if_missing(self):
        # create weighing via manual create but clear applied_price
        url = '/api/v1/weighings/manual/'
        payload = {
            'customer_id': self.non_member.id,
            'occurred_at': '2026-06-12T11:00:00Z',
            'gross_kg': 50.0,
        }
        r = self.client.post(url, payload, format='json')
        self.assertEqual(r.status_code, 201)
        data = r.json()
        wid = data['id']
        # ensure applied_price is present or will be set on validate
        # clear applied_price locally by PATCH
        patch_url = f'/api/v1/weighings/{wid}/'
        self.client.patch(patch_url, {'applied_price_per_kg': None}, format='json')

        # call validate
        validate_url = f'/api/v1/weighings/{wid}/validate/'
        r2 = self.client.post(validate_url, {}, format='json')
        self.assertEqual(r2.status_code, 200)

        # reload weighing
        r3 = self.client.get(patch_url, format='json')
        self.assertEqual(r3.status_code, 200)
        data2 = r3.json()
        self.assertIn('applied_price_per_kg', data2)
        self.assertEqual(data2['applied_price_per_kg'], '3.7500')

    def test_patch_updates_applied_price(self):
        url = '/api/v1/weighings/manual/'
        payload = {
            'customer_id': self.member.id,
            'occurred_at': '2026-06-12T12:00:00Z',
            'gross_kg': 10.0,
        }
        r = self.client.post(url, payload, format='json')
        self.assertEqual(r.status_code, 201)
        data = r.json()
        wid = data['id']
        patch_url = f'/api/v1/weighings/{wid}/'
        r2 = self.client.patch(patch_url, {'applied_price_per_kg': 4.20}, format='json')
        self.assertEqual(r2.status_code, 200)
        data2 = r2.json()
        self.assertEqual(data2['applied_price_per_kg'], '4.2000')

    def test_manual_weighing_keeps_a_price_with_four_decimals(self):
        # 13.50 €/q.le typed as 0.1350 €/kg: stored exactly, a fifth decimal is refused
        url = '/api/v1/weighings/manual/'
        payload = {'customer_id': self.non_member.id, 'occurred_at': '2026-06-12T13:00:00Z', 'gross_kg': '120.0'}
        r = self.client.post(url, {**payload, 'applied_price_per_kg': '0.1350'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()['applied_price_per_kg'], '0.1350')
        r = self.client.post(url, {**payload, 'applied_price_per_kg': '0.13505'}, format='json')
        self.assertEqual(r.status_code, 400)


# --- who reads the price ------------------------------------------------------------------------

import pytest  # noqa: E402

from oilmill.tests.factories import WeighingFactory  # noqa: E402
from oilmill.tests.stock_helpers import login, post  # noqa: E402

PRICE_FIELDS = {"applied_price_per_kg", "price_source"}


@pytest.mark.django_db
@pytest.mark.parametrize("role, sees_price", [
    (UserProfile.ROLE_SUPERUSER, True), (UserProfile.ROLE_ADMIN, True), (UserProfile.ROLE_OFFICE, True),
    (UserProfile.ROLE_FORKLIFT, False),
])
def test_the_price_of_a_weighing_reaches_the_office_only(client, role, sees_price):
    weighing = WeighingFactory(is_validated=False, applied_price_per_kg=Decimal("0.1500"), price_source="manual")
    login(client, role)
    bodies = [
        client.get("/api/v1/weighings/").json()["results"][0],
        client.get(f"/api/v1/weighings/{weighing.id}/").json(),
        post(client, f"/api/v1/weighings/{weighing.id}/validate/").json(),
    ]
    for body in bodies:
        assert body["id"] == weighing.id
        if sees_price:
            assert body["applied_price_per_kg"] == "0.1500"
        else:
            assert "applied_price_per_kg" not in body
            assert not PRICE_FIELDS & set(body)


# --- the price follows the customer and the day until the validation (price_source) ---------------

from datetime import timedelta  # noqa: E402

from django.utils import timezone  # noqa: E402

from oilmill.models import AuditEvent, Campaign, Weighing  # noqa: E402
from oilmill.services.ingest import ingest  # noqa: E402
from oilmill.tests import cooperative_helpers  # noqa: E402
from oilmill.tests.factories import CustomerFactory, PriceListFactory, PriceListItemFactory, UserFactory  # noqa: E402

MEMBER_PRICE, NON_MEMBER_PRICE = "0.1200", "0.1500"


def _milling_list(valid_from=None):
    """The list in force (milling 0.1200 €/kg for members, 0.1500 for the others); its milling item."""
    # from the campaign's start: the factory's dates follow its sequence and in a long session pass today
    price_list = PriceListFactory(valid_from=valid_from or Campaign.bounds_for(timezone.localdate())[1])
    return PriceListItemFactory(price_list=price_list, price_member=Decimal(MEMBER_PRICE),
                                price_non_member=Decimal(NON_MEMBER_PRICE))


def _from_the_scale(customer_code=""):
    record = {"source": "scale_device", "source_ref": f"s-{timezone.now().timestamp()}", "occurred_at": timezone.now(),
              "gross_kg": Decimal("300.000"), "tare_kg": Decimal("10.000"), "customer_code": customer_code}
    [result] = ingest([record], actor=UserFactory(role=UserProfile.ROLE_OFFICE))
    return Weighing.objects.get(pk=result["id"])


@pytest.mark.django_db
def test_an_automatic_price_follows_the_member_assigned_to_the_weighing(client):
    _milling_list()
    weighing = _from_the_scale()
    assert (weighing.applied_price_per_kg, weighing.price_source) == (Decimal(NON_MEMBER_PRICE), "auto")
    member = CustomerFactory(is_member=True)

    body = post(login(client, UserProfile.ROLE_OFFICE), f"/api/v1/weighings/{weighing.id}/assign-customer/",
                {"customer_id": member.id}).json()

    assert (body["applied_price_per_kg"], body["price_source"], body["warnings"]) == (MEMBER_PRICE, "auto", [])
    weighing.refresh_from_db()
    assert weighing.applied_price_per_kg == Decimal(MEMBER_PRICE)
    event = AuditEvent.objects.get(event_type="weighing.customer_assigned")
    assert event.before == {"applied_price_per_kg": NON_MEMBER_PRICE, "customer": None}
    assert event.after == {"applied_price_per_kg": MEMBER_PRICE, "customer": member.id}


@pytest.mark.django_db
def test_a_price_typed_by_hand_is_kept_and_the_office_is_warned(client):
    _milling_list()
    weighing = WeighingFactory(customer=None, is_validated=False, applied_price_per_kg=Decimal("0.1000"), price_source="manual")
    member = CustomerFactory(is_member=True)

    body = post(login(client, UserProfile.ROLE_OFFICE), f"/api/v1/weighings/{weighing.id}/assign-customer/",
                {"customer_id": member.id}).json()

    assert (body["applied_price_per_kg"], body["price_source"]) == ("0.1000", "manual")
    assert body["warnings"] == [{"code": "manual_price_kept", "manual": "0.1000", "list": MEMBER_PRICE}]
    weighing.refresh_from_db()
    assert weighing.applied_price_per_kg == Decimal("0.1000")


@pytest.mark.django_db
def test_the_forklift_assigning_a_customer_gets_no_price_in_the_warnings(client):
    _milling_list()
    weighing = WeighingFactory(customer=None, is_validated=False, applied_price_per_kg=Decimal("0.1000"), price_source="manual")

    body = post(login(client, UserProfile.ROLE_FORKLIFT), f"/api/v1/weighings/{weighing.id}/assign-customer/",
                {"customer_id": CustomerFactory(is_member=True).id}).json()

    assert body["id"] == weighing.id
    assert "warnings" not in body and "applied_price_per_kg" not in body


@pytest.mark.django_db
def test_the_validation_prices_an_automatic_price_with_the_list_in_force_on_the_day_of_the_weighing(client):
    item = _milling_list()
    customer = CustomerFactory(is_member=False)
    weighing = _from_the_scale(customer.customer_number)
    assert weighing.applied_price_per_kg == Decimal(NON_MEMBER_PRICE)
    item.price_non_member = Decimal("0.1800")
    item.save(update_fields=["price_non_member"])

    body = post(login(client, UserProfile.ROLE_OFFICE), f"/api/v1/weighings/{weighing.id}/validate/").json()

    assert (body["is_validated"], body["applied_price_per_kg"]) == (True, "0.1800")


@pytest.mark.django_db
def test_the_validation_keeps_a_price_typed_by_hand(client):
    _milling_list()
    weighing = WeighingFactory(is_validated=False, applied_price_per_kg=Decimal("0.1000"), price_source="manual")

    body = post(login(client, UserProfile.ROLE_OFFICE), f"/api/v1/weighings/{weighing.id}/validate/").json()

    assert (body["is_validated"], body["applied_price_per_kg"]) == (True, "0.1000")


@pytest.mark.django_db
def test_a_validated_price_stays_when_the_customer_becomes_a_member(client):
    _milling_list()
    customer = CustomerFactory(is_member=False)
    weighing = _from_the_scale(customer.customer_number)
    office = login(client, UserProfile.ROLE_OFFICE)
    assert post(office, f"/api/v1/weighings/{weighing.id}/validate/").json()["applied_price_per_kg"] == NON_MEMBER_PRICE
    customer.is_member = True
    customer.save(update_fields=["is_member"])

    again = post(office, f"/api/v1/weighings/{weighing.id}/validate/").json()

    assert (again["already_applied"], again["applied_price_per_kg"]) == (True, NON_MEMBER_PRICE)


@pytest.mark.django_db
def test_the_office_typing_a_price_makes_it_manual(client):
    _milling_list()
    customer = CustomerFactory(is_member=False)
    office = login(client, UserProfile.ROLE_OFFICE)
    manual = {"customer_id": customer.id, "occurred_at": timezone.now().isoformat(), "gross_kg": "120.000"}

    listed = post(office, "/api/v1/weighings/manual/", manual).json()
    typed = post(office, "/api/v1/weighings/manual/", {**manual, "applied_price_per_kg": "0.1000"}).json()
    patched = office.patch(f"/api/v1/weighings/{listed['id']}/", '{"applied_price_per_kg": "0.1300"}',
                           content_type="application/json").json()

    assert (listed["applied_price_per_kg"], listed["price_source"]) == (NON_MEMBER_PRICE, "auto")
    assert (typed["applied_price_per_kg"], typed["price_source"]) == ("0.1000", "manual")
    assert (patched["applied_price_per_kg"], patched["price_source"]) == ("0.1300", "manual")


@pytest.mark.django_db
def test_with_the_cooperative_on_the_members_book_on_the_day_of_the_weighing_decides_the_price(monkeypatch):
    cooperative_helpers.setup(monkeypatch)
    _milling_list(valid_from=cooperative_helpers.TODAY - timedelta(days=400))
    admitted = cooperative_helpers.member()  # admitted 200 days ago: Customer.is_member is true now
    before_admission = cooperative_helpers.third_party_weighing(admitted.customer, when=cooperative_helpers.NOW - timedelta(days=250))
    member_now = cooperative_helpers.third_party_weighing(admitted.customer)
    member_now.member_delivery = Weighing.MEMBER_DELIVERY_SERVICE
    member_now.save(update_fields=["member_delivery"])
    assert admitted.customer.is_member

    assert cooperative_helpers.validate(before_admission)[0].applied_price_per_kg == Decimal(NON_MEMBER_PRICE)
    type(admitted.customer).objects.filter(pk=admitted.customer.pk).update(is_member=False)  # the flag says otherwise
    assert cooperative_helpers.validate(member_now)[0].applied_price_per_kg == Decimal(MEMBER_PRICE)


@pytest.mark.django_db
@pytest.mark.parametrize(("validated", "role"), [(False, UserProfile.ROLE_OFFICE), (True, UserProfile.ROLE_ADMIN)])
def test_a_price_cleared_takes_the_list_again(client, validated, role):
    import json

    _milling_list()
    customer = CustomerFactory(is_member=False)
    weighing = WeighingFactory(customer=customer, is_validated=validated, applied_price_per_kg=Decimal("0.3000"),
                               price_source="manual")
    staff = login(client, role)
    response = staff.patch(f"/api/v1/weighings/{weighing.id}/", json.dumps({"applied_price_per_kg": None}),
                           content_type="application/json")
    assert response.status_code == 200, response.content
    assert (response.json()["applied_price_per_kg"], response.json()["price_source"]) == (NON_MEMBER_PRICE, "auto")
    weighing.refresh_from_db()
    assert (weighing.applied_price_per_kg, weighing.price_source) == (Decimal(NON_MEMBER_PRICE), "auto")
    event = AuditEvent.objects.get(event_type="weighing.edited")
    assert (event.before["applied_price_per_kg"], event.after["applied_price_per_kg"]) == ("0.3000", NON_MEMBER_PRICE)
