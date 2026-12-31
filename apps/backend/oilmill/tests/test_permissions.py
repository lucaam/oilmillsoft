import ast
import importlib
import json
import re
from decimal import Decimal
from pathlib import Path

import pytest
from django.apps import apps as django_apps

from oilmill.models import AuditEvent, UserProfile, Weighing
from oilmill.services import audit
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


def _permission_refusal(method, url, body, *, user, token=None, obj=None):
    """The refusal of the endpoint's permission classes, before its handler runs (on ``obj`` too, when
    given, as ``get_object`` checks it); None when they admit the request."""
    from django.urls import resolve
    from rest_framework.exceptions import APIException
    from rest_framework.test import APIRequestFactory, force_authenticate

    from oilmill.errors import DomainError

    match = resolve(url)
    request = getattr(APIRequestFactory(), method)(url, body, format="json")
    force_authenticate(request, user=user, token=token)
    view = match.func.cls(**match.func.initkwargs)  # an @action's own permission_classes included
    view.action_map = getattr(match.func, "actions", {})
    view.args, view.kwargs, view.format_kwarg = (), match.kwargs, None
    view.request = view.initialize_request(request)
    try:
        view.check_permissions(view.request)
        if obj is not None:
            view.check_object_permissions(view.request, obj)
    except (APIException, DomainError) as refusal:
        return refusal
    return None


INGEST = "/api/v1/weighings/ingest/"


@pytest.mark.parametrize("role", [UserProfile.ROLE_TABLET, UserProfile.ROLE_VIEWER])
def test_the_ingest_permission_refuses_the_sessions_outside_intake(role):
    refusal = _permission_refusal("post", INGEST, {"records": []}, user=UserFactory(role=role))
    assert refusal is not None, "the permission classes admit the session: the view would refuse it in post()"
    assert (refusal.status_code, refusal.get_codes()) == (403, "permission_denied")
    assert str(refusal.detail) == "Permessi insufficienti per acquisire pesate."


def test_the_ingest_permission_admits_the_intake_sessions_and_the_ingest_devices():
    from oilmill.device_auth import issue_device_token
    from oilmill.models import DeviceToken

    for role in (UserProfile.ROLE_OFFICE, UserProfile.ROLE_FORKLIFT, UserProfile.ROLE_ADMIN, UserProfile.ROLE_SUPERUSER):
        assert _permission_refusal("post", INGEST, {"records": []}, user=UserFactory(role=role)) is None
    scale = issue_device_token("scale", "scale-key-0123456789abcdefghij", scopes=[DeviceToken.SCOPE_INGEST])
    assert _permission_refusal("post", INGEST, {"records": []}, user=scale.user, token=scale) is None
    plant = issue_device_token("plant", "plant-key-0123456789abcdefghij", scopes=["plant"])
    assert _permission_refusal("post", INGEST, {"records": []}, user=plant.user, token=plant).status_code == 403


def test_the_forklift_price_is_refused_by_the_permission_classes():
    weighing = WeighingFactory(is_validated=False)
    forklift, office = UserFactory(role=UserProfile.ROLE_FORKLIFT), UserFactory(role=UserProfile.ROLE_OFFICE)
    url, manual = f"/api/v1/weighings/{weighing.id}/", "/api/v1/weighings/manual/"
    for refusal in (_permission_refusal("patch", url, {"applied_price_per_kg": "0.01"}, user=forklift),
                    _permission_refusal("post", manual, {"applied_price_per_kg": "0.01"}, user=forklift)):
        assert refusal is not None, "the permission classes admit the forklift's price: the view would refuse it"
        assert (refusal.status, refusal.as_dict()) == (403, {"detail": "Il mulettista non imposta i prezzi.",
                                                             "code": "permission_denied", "field": "applied_price_per_kg"})
    assert _permission_refusal("patch", url, {"net_kg": "301.000"}, user=forklift) is None
    assert _permission_refusal("post", manual, {"applied_price_per_kg": None}, user=forklift) is None  # the list's price
    assert _permission_refusal("post", manual, {"applied_price_per_kg": ""}, user=forklift) is None
    assert _permission_refusal("patch", url, {"applied_price_per_kg": "0.01"}, user=office) is None


def test_the_forklift_never_sets_a_price_and_the_office_does(client):
    weighing = WeighingFactory(is_validated=False, applied_price_per_kg=Decimal("0.30"))
    url = f"/api/v1/weighings/{weighing.id}/"
    client.force_login(UserFactory(role=UserProfile.ROLE_FORKLIFT))
    events, weighings = AuditEvent.objects.count(), Weighing.objects.count()
    refused = client.patch(url, json.dumps({"applied_price_per_kg": "0.01"}), content_type="application/json")
    assert (refused.status_code, refused.json()) == (403, {"detail": "Il mulettista non imposta i prezzi.",
                                                           "code": "permission_denied", "field": "applied_price_per_kg"})
    body = {"customer_id": weighing.customer_id, "occurred_at": "2026-11-12T09:00:00+01:00", "net_kg": "300.000",
            "applied_price_per_kg": "0.01"}
    created = client.post("/api/v1/weighings/manual/", json.dumps(body), content_type="application/json")
    assert (created.status_code, created.json()["field"]) == (403, "applied_price_per_kg")
    weighing.refresh_from_db()
    assert weighing.applied_price_per_kg == Decimal("0.30")
    assert (AuditEvent.objects.count(), Weighing.objects.count()) == (events, weighings)

    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    priced = client.patch(url, json.dumps({"applied_price_per_kg": "0.45"}), content_type="application/json")
    assert priced.status_code == 200, priced.content
    weighing.refresh_from_db()
    assert weighing.applied_price_per_kg == Decimal("0.45")


def test_the_forklift_deletes_no_weighing_and_a_validated_one_stays(client):
    validated, pending = WeighingFactory(is_validated=True), WeighingFactory(is_validated=False)
    client.force_login(UserFactory(role=UserProfile.ROLE_FORKLIFT))
    for weighing in (validated, pending):
        refused = client.delete(f"/api/v1/weighings/{weighing.id}/")
        assert (refused.status_code, refused.json()["code"]) == (403, "forbidden")
    assert set(Weighing.objects.values_list("id", flat=True)) == {validated.id, pending.id}
    assert not AuditEvent.objects.filter(event_type="weighing.deleted").exists()


def test_the_forklift_deletion_and_invalidation_are_refused_by_the_permission_classes():
    weighing = WeighingFactory(is_validated=True)
    forklift, office = UserFactory(role=UserProfile.ROLE_FORKLIFT), UserFactory(role=UserProfile.ROLE_OFFICE)
    url = f"/api/v1/weighings/{weighing.id}/"
    for method, path, detail in (("delete", url, "Solo l'ufficio può eliminare una pesata."),
                                 ("post", f"{url}invalidate/", "Solo l'ufficio può annullare una validazione.")):
        refusal = _permission_refusal(method, path, {}, user=forklift, obj=weighing)
        assert refusal is not None, "the permission classes admit the forklift: the service would refuse it"
        assert (refusal.status, refusal.as_dict()) == (403, {"detail": detail, "code": "forbidden"})
        assert _permission_refusal(method, path, {}, user=office, obj=weighing) is None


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


# --- who reads which audit events ---------------------------------------------------------------------------------

EVENT_TYPE = re.compile(r"^[a-z_]+(\.[a-z_]+)+$")


def _strings(node, constants):
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        yield node.value
    elif isinstance(node, ast.IfExp):
        yield from _strings(node.body, constants)
        yield from _strings(node.orelse, constants)
    elif isinstance(node, (ast.Tuple, ast.List)):
        for element in node.elts:
            yield from _strings(element, constants)
    elif isinstance(node, ast.Name) and node.id in constants:
        yield constants[node.id]


def _code_event_types():
    """The event types the production code writes: the first argument of ``audit``/``record``/``_audit``, the
    ``event_type``, ``event`` and ``events`` given or defaulted, the module constants they name."""
    root = Path(audit.__file__).resolve().parents[1]
    found = set()
    for path in root.rglob("*.py"):
        if path.relative_to(root).parts[0] in ("tests", "migrations"):
            continue
        tree = ast.parse(path.read_text())
        constants = {target.id: node.value.value for node in tree.body if isinstance(node, ast.Assign)
                     and isinstance(node.value, ast.Constant) and isinstance(node.value.value, str)
                     for target in node.targets if isinstance(target, ast.Name)}
        for node in ast.walk(tree):
            given = []
            if isinstance(node, ast.Call):
                name = node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", None)
                if name in ("audit", "record", "_audit") and node.args:
                    given.append(node.args[0])
                given += [keyword.value for keyword in node.keywords if keyword.arg in ("event_type", "event", "events")]
            elif isinstance(node, ast.FunctionDef):
                positional = node.args.posonlyargs + node.args.args
                arguments = positional + node.args.kwonlyargs
                defaults = [None] * (len(positional) - len(node.args.defaults)) + node.args.defaults + node.args.kw_defaults
                given += [default for argument, default in zip(arguments, defaults, strict=True)
                          if default is not None and argument.arg in ("event_type", "event")]
            found.update(value for item in given for value in _strings(item, constants) if EVENT_TYPE.match(value))
    return found


def test_every_audit_event_type_of_the_code_is_classified():
    types = _code_event_types()
    assert {"weighing.validated", "cooperative.advance_recorded", "einvoice.generated", "booking.verification_capped",
            "finished_goods.movement_reversed", "quality.panel_updated"} <= types  # the scan reads the code
    # a family not classified is the superuser's only: classify it in services.audit.AUDIT_FAMILIES
    assert sorted(t for t in types if t.split(".")[0] not in audit.AUDIT_FAMILIES) == []


def test_the_event_types_each_role_reads(client):
    types = sorted(_code_event_types() | {"novel.created"})
    for event_type in types:
        audit.record(event_type, {}, actor=None)
    readable = {
        UserProfile.ROLE_OFFICE: [t for t in types if not t.startswith(("cooperative.", "novel."))
                                  or t in ("cooperative.contribution_recorded", "cooperative.weighing_delivery_set")],
        UserProfile.ROLE_ADMIN: [t for t in types if not t.startswith("novel.")],
        UserProfile.ROLE_SUPERUSER: types,
    }
    for role, expected in readable.items():
        client.force_login(UserFactory(role=role))
        assert client.get("/api/v1/audit-events/types/").json() == expected, role
        listed = client.get("/api/v1/audit-events/", {"event_type": "cooperative.advance_recorded"}).json()
        assert len(listed) == (0 if role == UserProfile.ROLE_OFFICE else 1), role
        assert len(client.get("/api/v1/audit-events/", {"event_type": "novel.created"}).json()) == (
            1 if role == UserProfile.ROLE_SUPERUSER else 0), role
    for role in (UserProfile.ROLE_VIEWER, UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT):
        client.force_login(UserFactory(role=role))
        assert client.get("/api/v1/audit-events/types/").status_code == 403, role
    client.logout()
    assert client.get("/api/v1/audit-events/types/").status_code in (401, 403)
    assert AuditEvent.objects.count() == len(types)  # reading writes nothing


def test_the_office_never_reads_an_event_naming_a_member_in_another_family(client):
    named = audit.record("purchase.intake_updated", {"intake_id": 1, "member_id": 3}, actor=None)
    plain = audit.record("purchase.intake_updated", {"intake_id": 2}, actor=None)
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    assert [row["id"] for row in client.get("/api/v1/audit-events/").json()] == [plain.id]
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    assert [row["id"] for row in client.get("/api/v1/audit-events/").json()] == [plain.id, named.id]


def test_who_reads_the_contributions_reads_their_events_with_the_member(client):
    contribution = audit.record("cooperative.contribution_recorded", {
        "intake_id": 1, "weighing_id": 2, "member_id": 3, "member_number": 7, "kg": "100.000", "converted": False,
    }, actor=None)
    delivery = audit.record("cooperative.weighing_delivery_set",
                            {"weighing_id": 2, "member_id": 3, "member_number": 7, "mode": "contribution"}, actor=None)
    advance = audit.record("cooperative.advance_recorded", {"member_id": 3}, actor=None)
    named = audit.record("purchase.intake_updated", {"intake_id": 1, "member_id": 3}, actor=None)
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    assert sorted(row["id"] for row in client.get("/api/v1/audit-events/").json()) == [contribution.id, delivery.id]
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    assert sorted(row["id"] for row in client.get("/api/v1/audit-events/").json()) == [
        contribution.id, delivery.id, advance.id, named.id]
    for role in (UserProfile.ROLE_VIEWER, UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT):
        client.force_login(UserFactory(role=role))
        assert client.get("/api/v1/audit-events/").status_code == 403, role


def test_the_audit_lists_keep_their_queries_with_the_rows(client):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    audit.record("weighing.validated", {"weighing_id": 1}, actor=None)

    def queries(url):
        with CaptureQueriesContext(connection) as captured:
            assert client.get(url).status_code == 200
        return len(captured)

    urls = ("/api/v1/audit-events/", "/api/v1/audit-events/types/")
    queries(urls[0])  # the first request of the session reads its configuration once
    one = {url: queries(url) for url in urls}
    for index in range(30):
        audit.record(f"weighing.edited_{chr(97 + index % 26)}", {"weighing_id": index}, actor=None)
    assert {url: queries(url) for url in one} == one
