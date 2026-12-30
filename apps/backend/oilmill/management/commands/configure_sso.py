import json
import logging
import os

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from oilmill.models import AppConfiguration, validate_http_url
from oilmill.services import audit, sso

logger = logging.getLogger("oilmill.configure_sso")

# The client secret of dev/sso/dex.yaml is public: never valid with debug off.
DEVELOPMENT_SECRETS = {"oilmill-dev-secret"}
CONFIG_VARIABLES = (
    "OILMILL_OIDC_CLIENT_ID",
    "OILMILL_OIDC_CLIENT_SECRET",
    "OILMILL_OIDC_CALLBACK_URL",
    "OILMILL_OIDC_SCOPES",
    "OILMILL_OIDC_GROUPS_CLAIM",
    "OILMILL_OIDC_ROLE_MAP",
    "OILMILL_OIDC_DEFAULT_ROLE",
    "OILMILL_OIDC_ALLOW_LOCAL_LOGIN",
    "OILMILL_OIDC_AUTO_CREATE_USERS",
    "OILMILL_OIDC_LOGIN_REDIRECT_URL",
)


def _env(name, default=""):
    return os.getenv(name, "").strip() or default


def _bool(name, default):
    value = _env(name).lower()
    if not value:
        return default
    if value in {"1", "true", "yes", "on"}:
        return True
    if value in {"0", "false", "no", "off"}:
        return False
    raise CommandError(f"{name}: expected true or false.")


class Command(BaseCommand):
    help = (
        "Write the SSO settings (AppConfiguration) from the OILMILL_OIDC_* variables; run at "
        "every backend start. Without OILMILL_OIDC_ISSUER it does nothing. With it the "
        "variables describe the whole SSO configuration (unset optional ones take their "
        "defaults), so every run gives the same result: change them in the environment, the "
        "admin page's edits last until the next start. OILMILL_OIDC_ENABLED stays the kill switch. "
        "A wrong variable is reported loudly and leaves the stored settings unchanged, but the "
        "command still exits 0: it runs in the backend's start command, which must not stop "
        "(during the campaign) for an SSO typo. --strict fails instead."
    )

    def add_arguments(self, parser):
        parser.add_argument("--strict", action="store_true", help="exit with an error on a wrong variable")

    def handle(self, *args, **options):
        if settings.OIDC_BACKCHANNEL_URL and not settings.DEBUG:
            self._report("OILMILL_OIDC_BACKCHANNEL_URL is for development only: ignored with OILMILL_DEBUG off.")
        issuer = sso.issuer_of(_env("OILMILL_OIDC_ISSUER"))
        if not issuer:
            stray = [name for name in CONFIG_VARIABLES if _env(name)]
            if stray:
                self.stderr.write(f"{', '.join(stray)} set without OILMILL_OIDC_ISSUER: SSO settings unchanged")
            else:
                self.stdout.write("OILMILL_OIDC_ISSUER not set: SSO settings unchanged")
            return
        try:
            desired = self._desired(issuer)
        except CommandError as exc:
            if options["strict"]:
                raise
            self._report(f"{exc} SSO settings NOT changed: fix the variable and restart the backend.")
            return
        with transaction.atomic():
            config = AppConfiguration.objects.select_for_update().get(pk=AppConfiguration.get_current().pk)
            changed = sorted(field for field, value in desired.items() if getattr(config, field) != value)
            if not changed:
                self.stdout.write(f"SSO settings for {issuer} unchanged")
                return
            for field in changed:
                setattr(config, field, desired[field])
            config.save(update_fields=[*changed, "updated_at"])
            # field names only: never the secret's value
            audit.record("sso.configured", {"issuer": issuer, "changed": changed}, actor=None)
        self.stdout.write(self.style.SUCCESS(f"SSO configured for {issuer}: {', '.join(changed)}"))

    def _report(self, message):
        """Loud: in the backend's log (docker compose logs backend) and on stderr."""
        logger.error("configure_sso: %s", message)
        self.stderr.write(self.style.ERROR(f"!!! SSO CONFIGURATION ERROR: {message}"))

    def _desired(self, issuer):
        client_id = _env("OILMILL_OIDC_CLIENT_ID")
        client_secret = _env("OILMILL_OIDC_CLIENT_SECRET")
        if not client_id or not client_secret:
            raise CommandError("OILMILL_OIDC_CLIENT_ID and OILMILL_OIDC_CLIENT_SECRET are required with OILMILL_OIDC_ISSUER.")
        if client_secret in DEVELOPMENT_SECRETS and not settings.DEBUG:
            raise CommandError("OILMILL_OIDC_CLIENT_SECRET is the public development secret: set the real one when OILMILL_DEBUG is off.")
        callback = _env("OILMILL_OIDC_CALLBACK_URL")
        for name, url in (("OILMILL_OIDC_ISSUER", issuer), ("OILMILL_OIDC_CALLBACK_URL", callback)):
            try:
                validate_http_url(url)
            except ValidationError:
                raise CommandError(f"{name}: expected an http(s) URL.") from None
        if not sso.plain_issuer(issuer):
            raise CommandError("OILMILL_OIDC_ISSUER: expected the issuer, without query, fragment, credentials or spaces.")
        if sso.transport_error(issuer):
            raise CommandError(f"OILMILL_OIDC_ISSUER: {sso.INSECURE_PROVIDER_MESSAGE}")
        try:
            role_map = sso.clean_role_map(json.loads(_env("OILMILL_OIDC_ROLE_MAP", "{}")))
        except ValueError as exc:  # json.JSONDecodeError is a ValueError
            raise CommandError(f"OILMILL_OIDC_ROLE_MAP: {exc}") from None
        default_role = _env("OILMILL_OIDC_DEFAULT_ROLE")
        if default_role and default_role not in sso.DEFAULT_ROLES:
            allowed = ", ".join(sorted(sso.DEFAULT_ROLES))
            raise CommandError(f"OILMILL_OIDC_DEFAULT_ROLE: one of {allowed}, or empty to refuse (never admin or superuser).")
        groups_claim = _env("OILMILL_OIDC_GROUPS_CLAIM", "groups")
        if len(groups_claim) > 64:
            raise CommandError("OILMILL_OIDC_GROUPS_CLAIM: at most 64 characters.")
        try:
            scopes = sso.clean_scopes(_env("OILMILL_OIDC_SCOPES", sso.DEFAULT_SCOPES))
            login_redirect = sso.clean_login_redirect(_env("OILMILL_OIDC_LOGIN_REDIRECT_URL", "/"))
        except ValueError as exc:
            raise CommandError(str(exc)) from None
        return {
            "oidc_enabled": True,
            "oidc_provider_url": issuer,
            "oidc_client_id": client_id,
            "oidc_client_secret": client_secret,
            "oidc_callback_url": callback,
            "oidc_scopes": scopes,
            "oidc_group_attribute": groups_claim,
            "oidc_role_map": role_map,
            "oidc_default_role": default_role,
            "oidc_allow_local_login": _bool("OILMILL_OIDC_ALLOW_LOCAL_LOGIN", True),
            "oidc_auto_create_users": _bool("OILMILL_OIDC_AUTO_CREATE_USERS", True),
            "oidc_login_redirect_url": login_redirect,
        }
