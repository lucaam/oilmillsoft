"""`manage.py check --deploy` with production settings (DEBUG off, TLS behind the proxy).

Only the warnings accepted for this deployment may appear (docs/go-live.md §2): the front TLS
proxy redirects HTTP to HTTPS (W008), and a LAN application neither preloads HSTS nor forces
it on the domain's subdomains (W005, W021). Any other warning or error fails: e.g. cookies
that stop being secure, a weak SECRET_KEY, DEBUG left on.
"""

import os
import re
import secrets
import subprocess
import sys

from django.conf import settings

ACCEPTED = {"security.W005", "security.W008", "security.W021"}


def _deploy_check(**overrides):
    env = {
        **os.environ,
        "DJANGO_SETTINGS_MODULE": "config.settings",
        "OILMILL_DEBUG": "false",
        "OILMILL_SECRET_KEY": secrets.token_urlsafe(50),
        "OILMILL_ALLOWED_HOSTS": "frantoio.example.it",
        "OILMILL_CSRF_TRUSTED_ORIGINS": "https://frantoio.example.it",
        "OILMILL_SECURE_COOKIES": "true",
        "OILMILL_HSTS_SECONDS": "31536000",
        "OILMILL_SECURE_PROXY_SSL_HEADER": "true",
        **overrides,
    }
    result = subprocess.run(
        [sys.executable, "manage.py", "check", "--deploy"],
        cwd=settings.BASE_DIR, env=env, capture_output=True, text=True, timeout=120,
    )
    return result, set(re.findall(r"\((security\.[WE]\d+)\)", result.stdout + result.stderr))


def test_production_settings_pass_the_deploy_check():
    result, reported = _deploy_check()
    assert result.returncode == 0, result.stderr
    assert reported <= ACCEPTED, f"new deploy warnings: {sorted(reported - ACCEPTED)}"


def test_the_deploy_check_notices_insecure_cookies():
    # the check is not blind: without secure cookies the session and CSRF warnings appear
    _result, reported = _deploy_check(OILMILL_SECURE_COOKIES="false")
    assert {"security.W012", "security.W016"} <= reported
