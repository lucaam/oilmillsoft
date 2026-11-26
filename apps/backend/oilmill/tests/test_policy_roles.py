"""Configurable role fields of the AdminPolicy (wave E, E0; docs/specs/amministrazione-sian-pacchetti.md
§1.3): ``permissions.policy_roles(<field>)`` lets ``admins`` or ``staff`` in, as the policy says
at every request, and ``/api/v1/me/`` exposes the groups as ``policy_roles``."""

import pytest
from django.db import IntegrityError, transaction
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory, force_authenticate
from rest_framework.views import APIView

from oilmill.models import AdminPolicy, UserProfile
from oilmill.permissions import TABLET, policy_groups, policy_roles
from oilmill.tests.factories import AdminPolicyFactory, UserFactory

pytestmark = pytest.mark.django_db
R = UserProfile
ROLES = [R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE, R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER]
EXPECTED = {
    "admins": {R.ROLE_SUPERUSER, R.ROLE_ADMIN},
    "staff": {R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE},
}
factory = APIRequestFactory()


def _view(field, read=()):
    class Guarded(APIView):
        permission_classes = [policy_roles(field, read=read)]

        def get(self, request):
            return Response({"ok": True})

        def post(self, request):
            return Response({"ok": True})

    return Guarded.as_view()


def _status(view, role, method="post"):
    request = getattr(factory, method)("/guarded/", {}, format="json")
    if role is not None:
        force_authenticate(request, user=UserFactory(role=role))
    return view(request).status_code


@pytest.mark.parametrize("field", AdminPolicy.ROLE_FIELDS)
@pytest.mark.parametrize("group", ["admins", "staff"])
def test_the_role_matrix_follows_the_policy(field, group):
    AdminPolicyFactory(**{field: group})
    view = _view(field)
    for role in ROLES:
        expected = 200 if role in EXPECTED[group] else 403
        assert _status(view, role) == expected, (field, group, role)
    assert _status(view, None) == 403  # anonymous


def test_the_default_is_the_administrators():
    policy = AdminPolicy.get_current()
    assert {field: getattr(policy, field) for field in AdminPolicy.ROLE_FIELDS} == dict.fromkeys(AdminPolicy.ROLE_FIELDS, "admins")
    view = _view("oil_correction_roles")
    assert _status(view, R.ROLE_ADMIN) == 200
    assert _status(view, R.ROLE_OFFICE) == 403


def test_a_policy_change_applies_at_the_next_request():
    view = _view("stock_adjustment_roles")
    office = UserFactory(role=R.ROLE_OFFICE)

    def office_status():
        request = factory.post("/guarded/", {}, format="json")
        force_authenticate(request, user=office)
        return view(request).status_code

    assert office_status() == 403
    AdminPolicyFactory(stock_adjustment_roles="staff")
    assert office_status() == 200
    AdminPolicyFactory(stock_adjustment_roles="admins")
    assert office_status() == 403


def test_read_roles_may_use_the_safe_methods_only():
    view = _view("reconciliation_close_roles", read=(TABLET,))
    assert _status(view, R.ROLE_TABLET, "get") == 200
    assert _status(view, R.ROLE_TABLET, "post") == 403
    assert _status(view, R.ROLE_FORKLIFT, "get") == 403


def test_an_inactive_account_is_refused():
    view = _view("oil_correction_roles")
    admin = UserFactory(role=R.ROLE_ADMIN)
    admin.is_active = False
    admin.save(update_fields=["is_active"])
    request = factory.post("/guarded/", {}, format="json")
    force_authenticate(request, user=admin)
    assert view(request).status_code == 403


def test_an_unknown_field_is_a_programming_error():
    with pytest.raises(ValueError):
        policy_roles("self_use_policy")  # a policy field, not a role field
    with pytest.raises(ValueError):
        policy_roles("nonexistent_roles")


def test_the_role_fields_hold_one_of_the_two_groups_only():
    AdminPolicy.get_current()
    for field in AdminPolicy.ROLE_FIELDS:
        with pytest.raises(IntegrityError), transaction.atomic():
            AdminPolicy.objects.filter(pk=1).update(**{field: "office"})


def test_policy_groups_reads_every_role_field():
    AdminPolicyFactory(oil_correction_roles="staff")
    assert policy_groups() == {
        "oil_correction_roles": "staff",
        "stock_adjustment_roles": "admins",
        "reconciliation_close_roles": "admins",
        "sian_confirm_roles": "admins",  # wave F (F0)
        "retail_void_roles": "admins",  # wave H (H0-7)
        "supplier_payment_void_roles": "admins",
    }


@pytest.mark.parametrize("role", ROLES)
def test_me_exposes_the_policy_roles(client, role):
    AdminPolicyFactory(reconciliation_close_roles="staff")
    client.force_login(UserFactory(role=role))
    body = client.get("/api/v1/me/").json()
    assert body["policy_roles"] == {
        "oil_correction_roles": "admins",
        "stock_adjustment_roles": "admins",
        "reconciliation_close_roles": "staff",
        "sian_confirm_roles": "admins",
        "retail_void_roles": "admins",  # wave H (H0-7)
        "supplier_payment_void_roles": "admins",
    }
    assert body["role"] == role


def test_me_follows_a_policy_change(client):
    client.force_login(UserFactory(role=R.ROLE_OFFICE))
    assert client.get("/api/v1/me/").json()["policy_roles"]["oil_correction_roles"] == "admins"
    AdminPolicyFactory(oil_correction_roles="staff")
    assert client.get("/api/v1/me/").json()["policy_roles"]["oil_correction_roles"] == "staff"


def test_me_needs_a_login(client):
    assert client.get("/api/v1/me/").status_code in (401, 403)


def test_the_users_list_reads_the_policy_once(client, django_assert_max_num_queries):
    client.force_login(UserFactory(role=R.ROLE_ADMIN))
    for role in ROLES:
        UserFactory(role=role)
    response = client.get("/api/v1/users/")
    assert response.status_code == 200
    rows = response.json()
    rows = rows["results"] if isinstance(rows, dict) else rows
    assert len(rows) >= len(ROLES) and all(row["policy_roles"]["oil_correction_roles"] == "admins" for row in rows)
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    with CaptureQueriesContext(connection) as few:
        client.get("/api/v1/users/")
    for role in ROLES:
        UserFactory(role=role)
    with CaptureQueriesContext(connection) as many:
        client.get("/api/v1/users/")
    policy_reads = [q for q in many.captured_queries if "oilmill_adminpolicy" in q["sql"]]
    assert len(policy_reads) == len([q for q in few.captured_queries if "oilmill_adminpolicy" in q["sql"]]) == 1
