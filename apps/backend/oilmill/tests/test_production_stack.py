"""The production settings as docker-compose.prod.yml loads them (config.settings, debug off), each
case in a fresh interpreter: the settings read the environment once, at import.
"""

import json
import os
import secrets
import subprocess
import sys
import textwrap

from django.conf import settings

# the host list of .env.example: the public name only (the internal names are always accepted)
TEMPLATE_HOSTS = "frantoio.example.it"


def _run(snippet, **env_overrides):
    env = {
        **os.environ,
        "DJANGO_SETTINGS_MODULE": "config.settings",
        "OILMILL_DEBUG": "false",
        "OILMILL_SECRET_KEY": secrets.token_urlsafe(50),
        "OILMILL_ALLOWED_HOSTS": TEMPLATE_HOSTS,
        **env_overrides,
    }
    code = "import django\ndjango.setup()\n" + textwrap.dedent(snippet)
    result = subprocess.run(
        [sys.executable, "-c", code], cwd=settings.BASE_DIR, env=env, capture_output=True, text=True, timeout=120,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout.strip().splitlines()[-1])


def test_the_container_healthcheck_passes_whatever_the_allowed_hosts():
    # docker-compose.prod.yml calls http://127.0.0.1:8010/healthz from inside the container: with
    # only the public name in OILMILL_ALLOWED_HOSTS Django answered 400 (DisallowedHost) and web,
    # the scale reader and the forklift daemon, which wait for a healthy backend, never started.
    statuses = _run("""
        import json
        from django.test import Client
        client = Client()
        print(json.dumps({host: client.get("/healthz", HTTP_HOST=host).status_code
                          for host in ("127.0.0.1:8010", "localhost:8010", "backend:8010",
                                       "frantoio.example.it", "intruso.example.org")}))
    """)
    assert statuses == {
        "127.0.0.1:8010": 200, "localhost:8010": 200,
        "backend:8010": 200,  # the devices' address inside compose
        "frantoio.example.it": 200,
        "intruso.example.org": 400,  # any other name is still refused
    }


def test_the_internal_hosts_are_added_once_and_a_wildcard_is_left_alone():
    hosts = _run("""
        import json
        from django.conf import settings
        print(json.dumps(settings.ALLOWED_HOSTS))
    """, OILMILL_ALLOWED_HOSTS="frantoio.example.it,backend")
    assert hosts == ["frantoio.example.it", "backend", "localhost", "127.0.0.1", "[::1]"]
    assert _run("""
        import json
        from django.conf import settings
        print(json.dumps(settings.ALLOWED_HOSTS))
    """, OILMILL_ALLOWED_HOSTS="*") == ["*"]
