import importlib
import json

import pytest
from django.apps import apps as django_apps

from oilmill.models import UserProfile, Weighing
from oilmill.tests.factories import CustomerFactory, UserFactory, WeighingFactory

pytestmark = pytest.mark.django_db
PASSWORD = "Password123!"


def _login(client, user):
    response = client.post(
        "/api/v1/auth/login/", json.dumps({"username": user.username, "password": PASSWORD}), content_type="application/json"
    )
    return response


def _update(client, profile, payload):
    return client.patch(f"/api/v1/users/{profile.pk}/update-role/", json.dumps(payload), content_type="application/json")


def test_deactivated_user_loses_access_immediately_even_with_an_open_session(client):
    # Audit S4: UserProfile.is_active was stored but never enforced.
    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    admin = UserFactory(role=UserProfile.ROLE_ADMIN)
    assert _login(client, office).status_code == 200
    assert client.get("/api/v1/customers/").status_code == 200

    admin_client = type(client)()
    admin_client.force_login(admin)
    assert _update(admin_client, office.profile, {"is_active": False}).status_code == 200

    assert client.get("/api/v1/customers/").status_code in (401, 403)  # existing session rejected
    client.logout()
    assert _login(client, office).status_code != 200


def test_is_active_string_false_really_disables():
    from oilmill.views.users import _parse_bool

    assert _parse_bool("false") is False and _parse_bool(False) is False and _parse_bool("1") is True


def test_last_active_superuser_helper():
    # Defense in depth: through the API the acting superuser is itself active, so the
    # effective protection is the self-lockout rule below; the helper guards future paths.
    from oilmill.views.users import _is_last_active_superuser

    first = UserFactory(role=UserProfile.ROLE_SUPERUSER)
    assert _is_last_active_superuser(first.profile)
    second = UserFactory(role=UserProfile.ROLE_SUPERUSER)
    assert not _is_last_active_superuser(first.profile)
    second.is_active = False
    second.save()
    assert _is_last_active_superuser(first.profile)


def test_superuser_cannot_lock_themselves_out(client):
    me = UserFactory(role=UserProfile.ROLE_SUPERUSER)
    UserFactory(role=UserProfile.ROLE_SUPERUSER)
    client.force_login(me)
    assert _update(client, me.profile, {"is_active": False}).status_code == 400
    assert _update(client, me.profile, {"role": "viewer"}).status_code == 400


@pytest.mark.parametrize(
    "role,method,url,expected",
    [
        (UserProfile.ROLE_ADMIN, "get", "/api/v1/revenue/customers/", 200),
        (UserProfile.ROLE_OFFICE, "get", "/api/v1/queue-tickets/", 200),
        (UserProfile.ROLE_FORKLIFT, "get", "/api/v1/queue-tickets/", 403),
        (UserProfile.ROLE_TABLET, "get", "/api/v1/customers/", 200),
        (UserProfile.ROLE_TABLET, "post", "/api/v1/customers/", 403),
        (UserProfile.ROLE_VIEWER, "get", "/api/v1/audit-events/", 403),
        (UserProfile.ROLE_VIEWER, "get", "/api/v1/weighings/", 403),
        (UserProfile.ROLE_FORKLIFT, "get", "/api/v1/weighing-settings/", 200),
    ],
)
def test_role_matrix(client, role, method, url, expected):
    client.force_login(UserFactory(role=role))
    response = getattr(client, method)(url, json.dumps({}), content_type="application/json") if method == "post" else client.get(url)
    assert response.status_code == expected


def test_anonymous_requests_are_rejected_on_internal_endpoints(client):
    for url in ("/api/v1/customers/", "/api/v1/queue-tickets/", "/api/v1/weighings/", "/api/v1/audit-events/"):
        assert client.get(url).status_code in (401, 403)


def test_forklift_records_weights_but_cannot_price_or_delete(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_FORKLIFT))
    weighing = WeighingFactory(is_validated=False, customer=CustomerFactory())
    url = f"/api/v1/weighings/{weighing.id}/"
    assert client.patch(url, json.dumps({"applied_price_per_kg": "0.01"}), content_type="application/json").status_code == 403
    assert client.delete(url).status_code == 403
    assert Weighing.objects.filter(pk=weighing.pk).exists()


def test_only_admins_delete_validated_weighings(client):
    validated = WeighingFactory(is_validated=True)
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    assert client.delete(f"/api/v1/weighings/{validated.id}/").status_code == 403
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    assert client.delete(f"/api/v1/weighings/{validated.id}/").status_code == 204


def test_migration_disables_users_whose_profile_was_disabled():
    migration = importlib.import_module("oilmill.migrations.0032_sync_user_is_active")
    disabled = UserFactory(role=UserProfile.ROLE_OFFICE)
    UserProfile.objects.filter(user=disabled).update(is_active=False)
    kept = UserFactory(role=UserProfile.ROLE_OFFICE)

    migration.disable_users_with_inactive_profile(django_apps, None)

    disabled.refresh_from_db()
    kept.refresh_from_db()
    assert disabled.is_active is False
    assert kept.is_active is True


def _views(patterns):
    from django.urls import URLPattern, URLResolver

    for entry in patterns:
        if isinstance(entry, URLResolver):
            yield from _views(entry.url_patterns)
        elif isinstance(entry, URLPattern):
            view = getattr(entry.callback, "cls", None) or getattr(entry.callback, "view_class", None)
            if view is not None and view.__module__.startswith("oilmill.views"):
                yield str(entry.pattern), view


def test_every_view_of_the_api_declares_its_permission_classes():
    # CLAUDE.md: the checks live in oilmill/permissions.py, never in a view without permissions
    from django.urls import get_resolver

    unguarded = sorted({f"{view.__module__}.{view.__name__}" for _route, view in _views(get_resolver().url_patterns)
                        if not getattr(view, "permission_classes", None)})
    assert unguarded == []
