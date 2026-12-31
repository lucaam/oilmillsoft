import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from oilmill.models import AuditEvent, Customer, QueueTicket, UserProfile
from oilmill.tests.factories import CustomerFactory, QueueTicketFactory, UserFactory, WeighingFactory

User = get_user_model()


class CustomerDeleteTests(APITestCase):
    def setUp(self):
        user = User.objects.create_user(username='customer_delete_admin', password='pass12345')
        profile = UserProfile.objects.get(user=user)
        profile.role = UserProfile.ROLE_ADMIN
        profile.is_active = True
        profile.save(update_fields=['role', 'is_active', 'updated_at'])
        self.client.force_authenticate(user=user)
        # customer without references
        self.c1 = Customer.objects.create(customer_number='900', full_name='Uno Solo', first_name='Uno', last_name='Solo')
        # customer with a queue ticket (protected FK)
        self.c2 = Customer.objects.create(customer_number='901', full_name='Due Con Ticket', first_name='Due', last_name='Ticket')
        QueueTicket.objects.create(customer=self.c2, queue_number=1)

    def test_delete_protected_customer_returns_409_and_not_deleted(self):
        url = f'/api/v1/customers/{self.c2.id}/'
        r = self.client.delete(url)
        self.assertEqual((r.status_code, r.json()['code']), (409, 'customer_in_use'))
        # customer should still exist
        self.assertTrue(Customer.objects.filter(id=self.c2.id).exists())

    def test_delete_unreferenced_customer_returns_204_and_deleted(self):
        url = f'/api/v1/customers/{self.c1.id}/'
        r = self.client.delete(url)
        self.assertEqual(r.status_code, 204)
        # customer should be gone
        self.assertFalse(Customer.objects.filter(id=self.c1.id).exists())


@pytest.mark.django_db
def test_the_refusal_to_delete_a_customer_names_what_cites_it(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    customer = CustomerFactory()
    QueueTicketFactory(customer=customer, weighings=[WeighingFactory(customer=customer)])

    response = client.delete(f"/api/v1/customers/{customer.id}/")

    assert response.status_code == 409
    assert response.json() == {
        "detail": "Il cliente ha pesate, partite o documenti collegati: non si può eliminare.",
        "code": "customer_in_use", "related": ["queue_tickets", "weighings"],
    }
    assert Customer.objects.filter(pk=customer.id).exists()
    assert not AuditEvent.objects.filter(event_type="customer.deleted").exists()
