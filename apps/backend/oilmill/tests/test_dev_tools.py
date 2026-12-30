"""The development tools (the oilmill_dev app: debug endpoints, ``manage.py seed_e2e``) are
loaded only by the development and E2E stacks, never by production settings.

Each case starts a fresh interpreter with ``config.settings`` and the environment of a stack:
INSTALLED_APPS is decided once, at import time.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from django.apps import apps

BACKEND_DIR = Path(__file__).resolve().parents[2]

PROBE = """
import json

import django

django.setup()
from django.apps import apps
from django.core.management import get_commands
from django.urls import Resolver404, resolve

try:
    resolve("/api/v1/debug/seed-test-data/")
    routed = True
except Resolver404:
    routed = False
print(json.dumps({
    "installed": apps.is_installed("oilmill_dev"),
    "seed_e2e": "seed_e2e" in get_commands(),
    "routed": routed,
}))
"""


def _start(**env):
    environment = {key: value for key, value in os.environ.items() if not key.startswith(("OILMILL_", "DJANGO_"))}
    environment.update({
        "DJANGO_SETTINGS_MODULE": "config.settings",
        "OILMILL_DATABASE_URL": "postgresql://oilmill:oilmill@localhost:5432/oilmill",  # never connected
        "PYTHONDONTWRITEBYTECODE": "1",
        **env,
    })
    return subprocess.run(  # noqa: S603 (the tests' interpreter on the test's code)
        [sys.executable, "-c", PROBE], cwd=BACKEND_DIR, env=environment, capture_output=True, text=True, timeout=120,
    )


def _loaded(**env):
    result = _start(**env)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


PRODUCTION = {"OILMILL_DEBUG": "false", "OILMILL_SECRET_KEY": "a-strong-production-key-for-the-probe-0123456789"}
DEVELOPMENT = {"OILMILL_DEBUG": "true", "OILMILL_SECRET_KEY": "dev-secret-key"}


def test_production_settings_do_not_load_the_development_tools():
    # docker-compose.prod.yml sets OILMILL_ENABLE_DEBUG_ENDPOINTS=false; unset is the same
    for flag in ({}, {"OILMILL_ENABLE_DEBUG_ENDPOINTS": "false"}):
        assert _loaded(**PRODUCTION, **flag) == {"installed": False, "seed_e2e": False, "routed": False}


def test_production_settings_refuse_the_debug_flag():
    result = _start(**PRODUCTION, OILMILL_ENABLE_DEBUG_ENDPOINTS="true")
    assert result.returncode != 0
    assert "OILMILL_ENABLE_DEBUG_ENDPOINTS needs OILMILL_DEBUG" in result.stderr


def test_development_and_e2e_stacks_load_the_development_tools():
    # docker-compose.yml and dev/e2e/compose.yml: debug on, flag on
    assert _loaded(**DEVELOPMENT, OILMILL_ENABLE_DEBUG_ENDPOINTS="true") == {
        "installed": True, "seed_e2e": True, "routed": True,
    }


def test_a_development_service_without_the_flag_does_not_load_them():
    # e.g. the development worker and the simulators' account service
    assert _loaded(**DEVELOPMENT) == {"installed": False, "seed_e2e": False, "routed": False}


def test_the_test_settings_install_them_to_test_them():
    assert apps.is_installed("oilmill_dev")


@pytest.mark.parametrize("excluded", ["oilmill_dev/", "oilmill/tests/"])
def test_the_backend_image_leaves_out_the_development_tools_and_the_tests(excluded):
    lines = (BACKEND_DIR / ".dockerignore").read_text().splitlines()
    assert excluded in [line.strip() for line in lines]


DEBUG_URLS = ("/api/v1/debug/reset-production-clean/", "/api/v1/debug/seed-test-data/", "/api/v1/debug/booking-code/")


@pytest.mark.django_db
def test_the_debug_endpoints_are_for_the_superuser_and_say_why_they_refuse(client, settings):
    from oilmill.models import Customer, UserProfile
    from oilmill.tests.factories import CustomerFactory, UserFactory

    CustomerFactory()
    settings.ENABLE_DEBUG_ENDPOINTS = True
    client.force_login(UserFactory(role=UserProfile.ROLE_ADMIN))
    for url in DEBUG_URLS:
        refused = client.post(url)
        assert (refused.status_code, refused.json()["code"]) == (403, "permission_denied"), url
    client.logout()
    assert {client.post(url).json()["code"] for url in DEBUG_URLS} == {"not_authenticated"}
    settings.ENABLE_DEBUG_ENDPOINTS = False  # switched off they do not exist, for anybody
    assert {client.post(url).status_code for url in DEBUG_URLS} == {404}
    assert Customer.objects.count() == 1
