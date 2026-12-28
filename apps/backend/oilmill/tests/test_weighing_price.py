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

from oilmill.tests.adm2_helpers import login, post  # noqa: E402
from oilmill.tests.factories import WeighingFactory  # noqa: E402

PRICE_FIELDS = {"applied_price_per_kg", "price_source"}


@pytest.mark.django_db
@pytest.mark.parametrize("role, sees_price", [
    (UserProfile.ROLE_SUPERUSER, True), (UserProfile.ROLE_ADMIN, True), (UserProfile.ROLE_OFFICE, True),
    (UserProfile.ROLE_FORKLIFT, False),
])
def test_the_price_of_a_weighing_reaches_the_office_only(client, role, sees_price):
    weighing = WeighingFactory(is_validated=False, applied_price_per_kg=Decimal("0.1500"))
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
