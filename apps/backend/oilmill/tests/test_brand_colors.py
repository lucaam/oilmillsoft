"""The brand colours of the settings (``AppConfiguration.brand_color_*``, migration 0134): empty (the UI's
default palette) or ``#rrggbb``, saved in lower case; ``brand_colors``, the colours set by their short
name, in the public GET of /app-settings/ and in the staff's serializer. Written by the administrators
like the other operational settings, audited by field name."""

import json

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from rest_framework.test import APIClient

from oilmill.models import AppConfiguration, AuditEvent
from oilmill.tests.factories import UserFactory
from oilmill.tests.stock_helpers import ROLES, R, login, patch

URL = "/api/v1/app-settings/"
FIELDS = ("brand_color_primary", "brand_color_secondary", "brand_color_background", "brand_color_highlight",
          "brand_color_text")
INVALID = "Colore non valido: usa il formato #rrggbb."
# the anonymous payload, whole: nothing else of the settings reaches the login page and the TV
PUBLIC_KEYS = {"mill_name", "mill_logo_url", "brand_colors", "oidc_enabled", "public_queue_carousel_enabled",
               "public_queue_max_cards_per_page", "public_queue_carousel_seconds"}


def _events():
    return list(AuditEvent.objects.filter(event_type="settings.changed").order_by("id"))


def _stored():
    config = AppConfiguration.get_current()
    return {field: getattr(config, field) for field in FIELDS}


@pytest.mark.django_db
def test_no_colour_is_set_by_default(client):
    assert _stored() == dict.fromkeys(FIELDS, "")
    assert AppConfiguration.get_current().brand_colors() == {}
    assert client.get(URL).json()["brand_colors"] == {}
    login(client, R.ROLE_ADMIN)
    data = client.get(URL).json()
    assert {field: data[field] for field in FIELDS} == dict.fromkeys(FIELDS, "")
    assert data["brand_colors"] == {}


@pytest.mark.django_db
def test_a_colour_is_saved_in_lower_case(client):
    login(client, R.ROLE_ADMIN)
    answer = patch(client, URL, {"brand_color_primary": "#A95A18", "brand_color_text": "#1F2933"})
    assert answer.status_code == 200, answer.content
    data = answer.json()
    assert (data["brand_color_primary"], data["brand_color_text"], data["brand_color_secondary"]) == ("#a95a18", "#1f2933", "")
    assert data["brand_colors"] == {"primary": "#a95a18", "text": "#1f2933"}
    assert _stored() == {**dict.fromkeys(FIELDS, ""), "brand_color_primary": "#a95a18", "brand_color_text": "#1f2933"}


@pytest.mark.django_db
def test_a_colour_is_saved_in_lower_case_from_the_multipart_form_too():
    api = APIClient()
    api.force_authenticate(UserFactory(role=R.ROLE_ADMIN))
    answer = api.patch(URL, {"brand_color_highlight": "#ABCDEF", "brand_color_background": ""}, format="multipart")
    assert answer.status_code == 200, answer.content
    assert answer.json()["brand_colors"] == {"highlight": "#abcdef"}
    assert AppConfiguration.get_current().brand_color_highlight == "#abcdef"


@pytest.mark.django_db
@pytest.mark.parametrize("value", ["a95a18", "#a95a1", "#gggggg", "red", "#a95a18ff", "#a95a18;", 123, None])
def test_a_colour_not_in_the_rrggbb_format_is_refused_with_a_field_error(client, value):
    config = AppConfiguration.get_current()
    config.brand_color_primary = "#112233"
    config.save()
    login(client, R.ROLE_ADMIN)
    answer = patch(client, URL, {"brand_color_primary": value})
    assert answer.status_code == 400
    errors = answer.json()
    assert set(errors) == {"brand_color_primary"}
    if value is not None:  # null: DRF's own "may not be null", still on the field
        assert errors["brand_color_primary"] == [INVALID]
    assert _stored()["brand_color_primary"] == "#112233" and _events() == []


@pytest.mark.django_db
def test_every_colour_is_checked_and_one_wrong_colour_saves_none(client):
    login(client, R.ROLE_ADMIN)
    for field in FIELDS:
        answer = patch(client, URL, {field: "red"})
        assert answer.status_code == 400 and answer.json() == {field: [INVALID]}, field
    answer = patch(client, URL, {"brand_color_primary": "#a95a18", "brand_color_secondary": "#12345"})
    assert answer.status_code == 400 and answer.json() == {"brand_color_secondary": [INVALID]}
    assert _stored() == dict.fromkeys(FIELDS, "") and _events() == []


@pytest.mark.django_db
def test_brand_colors_is_read_only(client):
    login(client, R.ROLE_ADMIN)
    answer = patch(client, URL, {"brand_colors": {"primary": "#ffffff"}})
    assert answer.status_code == 200 and answer.json()["brand_colors"] == {}
    assert _stored() == dict.fromkeys(FIELDS, "") and _events() == []


@pytest.mark.django_db
def test_clearing_a_colour_drops_it_from_brand_colors(client):
    login(client, R.ROLE_ADMIN)
    assert patch(client, URL, {"brand_color_primary": "#a95a18", "brand_color_secondary": "#2f4f2f"}).status_code == 200
    answer = patch(client, URL, {"brand_color_primary": ""})
    assert answer.status_code == 200, answer.content
    assert answer.json()["brand_color_primary"] == ""
    assert answer.json()["brand_colors"] == {"secondary": "#2f4f2f"}
    client.logout()
    assert client.get(URL).json()["brand_colors"] == {"secondary": "#2f4f2f"}


@pytest.mark.django_db
def test_the_public_get_carries_brand_colors_and_no_brand_color_field(client):
    config = AppConfiguration.get_current()
    for field, value in zip(FIELDS, ("#a95a18", "#2f4f2f", "#fdf8ee", "#e0b84c", "#1f2933"), strict=True):
        setattr(config, field, value)
    config.save()
    every = {"primary": "#a95a18", "secondary": "#2f4f2f", "background": "#fdf8ee", "highlight": "#e0b84c",
             "text": "#1f2933"}

    public = client.get(URL)
    assert public.status_code == 200
    assert set(public.json()) == PUBLIC_KEYS
    assert public.json()["brand_colors"] == every
    for role in (R.ROLE_TABLET, R.ROLE_FORKLIFT, R.ROLE_VIEWER):  # the public payload (the operators' mill parameters aside)
        login(client, role)
        data = client.get(URL).json()
        assert data["brand_colors"] == every, role
        assert not set(FIELDS) & set(data) and set(data) - PUBLIC_KEYS <= {"oil_density_kg_per_l", "expected_yield_percent",
                                                                           "partita_join_mode"}
    for role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN, R.ROLE_OFFICE):  # the serializer: the fields and the same key
        login(client, role)
        data = client.get(URL).json()
        assert data["brand_colors"] == every, role
        assert {field: data[field] for field in FIELDS} == dict(zip(FIELDS, every.values(), strict=True))


@pytest.mark.django_db
@pytest.mark.parametrize("role", [*ROLES, None])
def test_the_colours_are_written_by_the_administrators_only(client, role):
    login(client, role)
    answer = patch(client, URL, {"brand_color_primary": "#a95a18"})
    if role in (R.ROLE_SUPERUSER, R.ROLE_ADMIN):
        assert answer.status_code == 200, answer.content
        assert _stored()["brand_color_primary"] == "#a95a18"
    else:
        # anonymous too: the session authentication names no scheme, so DRF answers 403, not 401
        assert answer.status_code == 403, role
        assert _stored()["brand_color_primary"] == "" and _events() == []


@pytest.mark.django_db
def test_a_colour_change_is_audited_by_field_name(client):
    login(client, R.ROLE_ADMIN)
    config = AppConfiguration.get_current()
    answer = patch(client, URL, {"brand_color_primary": "#A95A18", "brand_color_highlight": "#e0b84c",
                                 "brand_color_text": ""})
    assert answer.status_code == 200, answer.content
    (event,) = _events()
    assert event.payload == {"fields": ["brand_color_highlight", "brand_color_primary"]}  # the text unchanged: not listed
    assert event.actor == client.user and (event.target_type, event.target_id) == ("appconfiguration", str(config.pk))
    assert "#a95a18" not in json.dumps([event.payload, event.before, event.after]).lower()  # names only, like the rest
    # the same colour in upper case is no change once saved in lower case
    assert patch(client, URL, {"brand_color_primary": "#A95A18"}).status_code == 200
    assert len(_events()) == 1
    assert patch(client, URL, {"brand_color_primary": ""}).status_code == 200
    assert _events()[-1].payload == {"fields": ["brand_color_primary"]} and len(_events()) == 2


def _columns(table):
    with connection.cursor() as cursor:
        return {column.name for column in connection.introspection.get_table_description(cursor, table)}


@pytest.mark.django_db(transaction=True)
def test_0134_goes_back_to_0133_and_gives_the_existing_row_empty_colours():
    executor = MigrationExecutor(connection)
    leaf = executor.loader.graph.leaf_nodes("oilmill")
    try:
        executor.migrate([("oilmill", "0133_hfd_reseed_codes_references")])
        assert not set(FIELDS) & _columns("oilmill_appconfiguration")
        old = executor.loader.project_state([("oilmill", "0133_hfd_reseed_codes_references")]).apps
        row = old.get_model("oilmill", "AppConfiguration").objects.create(mill_name="Frantoio storico")

        executor = MigrationExecutor(connection)
        executor.migrate([("oilmill", "0134_app_brand_colors")])
        assert set(FIELDS) <= _columns("oilmill_appconfiguration")
        new = executor.loader.project_state([("oilmill", "0134_app_brand_colors")]).apps
        migrated = new.get_model("oilmill", "AppConfiguration").objects.get(pk=row.pk)
        assert {field: getattr(migrated, field) for field in FIELDS} == dict.fromkeys(FIELDS, "")
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(leaf)  # the rest of the suite runs on the latest schema
