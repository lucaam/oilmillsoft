import pytest

from oilmill.models import Customer, UserProfile
from oilmill.tests.factories import UserFactory

pytestmark = pytest.mark.django_db


def test_page_size_query_param_is_honoured_and_capped(client):
    Customer.objects.bulk_create(
        [Customer(customer_number=f"P{i:05d}", full_name=f"Cliente {i}") for i in range(230)]
    )
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))

    assert len(client.get("/api/v1/customers/").json()["results"]) == 25
    assert len(client.get("/api/v1/customers/?page_size=50").json()["results"]) == 50

    data = client.get("/api/v1/customers/?page_size=500").json()
    assert data["count"] == 230
    assert len(data["results"]) == 200
