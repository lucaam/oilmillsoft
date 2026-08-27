from django.urls import reverse
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase, APIClient
from oilmill.models import AppConfiguration, Customer
from oilmill.models import UserProfile
from decimal import Decimal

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
        self.assertEqual(float(data['applied_price_per_kg']), float(self.config.member_price_per_kg))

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
        self.assertEqual(float(data2['applied_price_per_kg']), float(self.config.non_member_price_per_kg))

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
        self.assertEqual(float(data2['applied_price_per_kg']), 4.20)
