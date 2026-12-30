"""OpenID Connect single sign-on: authorization code with PKCE, on authlib.

- ``state`` (one per session, fresh, consumed once), ``nonce`` and the PKCE verifier are checked before
  and after the token request; the ID token's signature (JWKS, asymmetric only), ``iss``, ``aud``,
  ``exp``/``iat`` and ``nonce`` are verified; userinfo only fills missing claims of the same ``sub``.
- A person is (issuer, sub) only (``SSOIdentity``): an unverified email is ignored, a verified one that
  matches an account needs that account's password to link (``confirm_link``), and nothing about the
  account is revealed before it.
- The role comes from the groups claim at every login (the most privileged match); a superuser only
  through a group mapped to it, the last active superuser never demoted, a disabled account never
  reactivated. An SSO session ends SSO_SESSION_HOURS after the login.
- Every refusal is an ``SSOError`` whose code reaches the client; the audit (``sso.login``,
  ``sso.link``, ``sso.refused``) has ids, issuer and outcome only. With debug off the provider must be
  https unless ``OIDC_ALLOW_INSECURE_ISSUER``; ``OIDC_BACKCHANNEL_URL`` (development only) replaces the
  issuer's base URL in the backend's own calls.
"""

import hashlib
import ipaddress
import logging
import os
import re
import secrets
import time
from dataclasses import dataclass
from datetime import timedelta
from urllib.parse import urlsplit

import requests
from authlib.integrations.base_client.errors import MismatchingStateError, OAuthError
from authlib.integrations.django_client import OAuth
from django.conf import settings
from django.contrib.auth import get_user_model, login
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from joserfc.errors import JoseError

from ..models import AppConfiguration, SSOIdentity, UserProfile, validate_http_url
from ..notification_prefs import default_preferences_for
from ..permissions import ADMIN, ADMINS, FORKLIFT, OFFICE, SUPERUSER, TABLET, VIEWER
from ..throttling import clear_login_failures, client_ip, count_attempt, reserve_login_attempt
from . import audit
from .accounts import people

logger = logging.getLogger(__name__)
User = get_user_model()

CLIENT_NAME = "oilmill"
CALLBACK_PATH = "/api/v1/auth/oidc/callback/"
DISCOVERY_SUFFIX = "/.well-known/openid-configuration"
DEFAULT_SCOPES = "openid email profile groups"
STATE_TTL_SECONDS = 600  # an unfinished login (authlib's default is one hour)
METADATA_CACHE_SECONDS = 300
CLOCK_LEEWAY_SECONDS = 60
PENDING_LINK_SESSION_KEY = "sso_pending_link"
PENDING_LINK_TTL_SECONDS = 600
MAX_LINK_ATTEMPTS = 5
# ID token signatures: asymmetric only (never "none", never an HMAC keyed by the client secret)
ASYMMETRIC_ALGORITHMS = ("RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "ES512", "EdDSA")
ROLE_PRIORITY = (SUPERUSER, ADMIN, OFFICE, TABLET, FORKLIFT, VIEWER)
DEFAULT_ROLES = frozenset(value for value, _ in AppConfiguration.OIDC_DEFAULT_ROLE_CHOICES if value)
USERNAME_INVALID_CHARS = re.compile(r"[^\w.@+-]")

MESSAGES = {
    "not_configured": "SSO non configurato: chiedi all'amministratore.",
    "provider_unreachable": "Il provider SSO non risponde: riprova tra poco.",
    "provider_error": "Il provider SSO non ha completato l'accesso: riprova.",
    "state_invalid": "Richiesta di accesso scaduta o non valida: riprova.",
    "token_invalid": "Il provider SSO ha inviato un token non valido: accesso negato.",
    "account_disabled": "Account disattivato: chiedi all'amministratore.",
    "no_role": "Il tuo account SSO non ha un ruolo in OilMill: chiedi all'amministratore.",
    "insecure_provider": "Il provider SSO deve usare https: chiedi all'amministratore.",
    "email_in_use": "Un account di OilMill usa già questa email e non può essere collegato da qui: chiedi all'amministratore.",
    "not_provisioned": "Il tuo account SSO non è abilitato in OilMill: chiedi all'amministratore.",
    "link_expired": "Il collegamento è scaduto: accedi di nuovo con l'SSO.",
    "wrong_password": "Password non corretta.",
    "too_many_attempts": "Troppi tentativi: riprova più tardi.",
}


class SSOError(Exception):
    """A refused SSO step. ``code`` (a key of MESSAGES) is all the client gets; ``user`` is
    the account involved when known (the audit target)."""

    def __init__(self, code, *, user=None, status=400):
        super().__init__(code)
        self.code = code
        self.user = user
        self.status = status

    @property
    def message(self):
        return MESSAGES.get(self.code, MESSAGES["provider_error"])


@dataclass
class LoginOutcome:
    user: object = None
    pending_link: bool = False


# ── kill switch and configuration ───────────────────────────────────────────────────────


def sso_available() -> bool:
    """SSO can be used only when enabled for the installation (OILMILL_OIDC_ENABLED)."""
    return bool(settings.OIDC_ENABLED)


def sso_active(config=None) -> bool:
    config = config or AppConfiguration.get_current()
    return sso_available() and bool(config.oidc_enabled)


def issuer_of(url) -> str:
    """The issuer from the configured URL (a discovery document URL is accepted too)."""
    value = (url or "").strip()
    if value.endswith(DISCOVERY_SUFFIX):
        value = value[: -len(DISCOVERY_SUFFIX)]
    return value.rstrip("/")


def scopes_of(config) -> str:
    scopes = (config.oidc_scopes or DEFAULT_SCOPES).split()
    if "openid" not in scopes:
        scopes.insert(0, "openid")  # without it there is no ID token (and no nonce check)
    return " ".join(dict.fromkeys(scopes))


def callback_url(request, config) -> str:
    return config.oidc_callback_url or request.build_absolute_uri(CALLBACK_PATH)


def managed_by_environment() -> bool:
    """The SSO settings come from OILMILL_OIDC_* (``manage.py configure_sso`` at start):
    edits in the admin page last until the next restart."""
    return bool(os.getenv("OILMILL_OIDC_ISSUER", "").strip())


def clean_role_map(value) -> dict:
    """``{"office": ["oilmill-office"], ...}``: known roles, non-empty group names (a single
    name may be a string). ValueError with the reason otherwise."""
    if value in (None, ""):
        return {}
    if not isinstance(value, dict):
        raise ValueError("La mappa dei ruoli deve essere un oggetto JSON {ruolo: [gruppi]}.")
    roles = {choice for choice, _ in UserProfile.ROLE_CHOICES}
    cleaned = {}
    for role, groups in value.items():
        if role not in roles:
            raise ValueError(f"Ruolo sconosciuto nella mappa dei ruoli: {str(role)[:32]}.")
        if isinstance(groups, str):
            groups = [groups]
        if not isinstance(groups, list) or not all(isinstance(group, str) and group.strip() for group in groups):
            raise ValueError(f"I gruppi del ruolo {role} devono essere un elenco di nomi.")
        cleaned[role] = [group.strip() for group in groups]
    return cleaned


def clean_scopes(value) -> str:
    scopes = (value or "").split()
    if "openid" not in scopes:
        raise ValueError("Gli scope devono comprendere openid.")
    return " ".join(dict.fromkeys(scopes))


def clean_login_redirect(value) -> str:
    """The page after an SSO login: a path of this application, never another site."""
    value = (value or "/").strip()
    if not value.startswith("/") or value.startswith("//") or "\\" in value:
        raise ValueError("Indica un percorso dell'applicazione, ad esempio /.")
    return value


INSECURE_PROVIDER_MESSAGE = (
    "With debug off the SSO provider must use https (loopback excepted): over plain http anyone "
    "on the network can swap its keys or tokens. OILMILL_OIDC_ALLOW_INSECURE_ISSUER=true accepts "
    "it on a trusted LAN (dev/sso/README.md)."
)


def _is_loopback(host) -> bool:
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def transport_error(url):
    """None when ``url`` may carry SSO traffic: https, a loopback http address, debug on, or
    the explicit opt-in (OILMILL_OIDC_ALLOW_INSECURE_ISSUER). Otherwise the reason (English,
    for logs and command output)."""
    if not url or settings.DEBUG or settings.OIDC_ALLOW_INSECURE_ISSUER:
        return None
    parts = urlsplit(url)
    if parts.scheme == "https" or (parts.scheme == "http" and _is_loopback(parts.hostname or "")):
        return None
    return INSECURE_PROVIDER_MESSAGE


def _backchannel_base() -> str:
    """The development back-channel; refused (ignored, loudly) with debug off."""
    base = settings.OIDC_BACKCHANNEL_URL
    if base and not settings.DEBUG:
        logger.error("OILMILL_OIDC_BACKCHANNEL_URL is for development only: ignored with debug off")
        return ""
    return base


def _require_configured(config):
    issuer = issuer_of(config.oidc_provider_url)
    if not (issuer and config.oidc_client_id and config.oidc_client_secret):
        raise SSOError("not_configured")
    if transport_error(issuer):
        logger.error("SSO refused: %s", INSECURE_PROVIDER_MESSAGE)
        raise SSOError("insecure_provider")


def _timeout() -> float:
    return float(settings.OIDC_HTTP_TIMEOUT_SECONDS)


def _rewrite(url, issuer, base):
    """``url`` on the back-channel base when it is under the issuer (development only)."""
    if not base or not url:
        return url
    if url == issuer or url.startswith(issuer + "/"):
        return base + url[len(issuer):]
    return url


def _cache_key(kind, issuer, base):
    return f"sso:{kind}:" + hashlib.sha256(f"{issuer}|{base}".encode()).hexdigest()


def plain_issuer(issuer) -> bool:
    """An issuer as OIDC Discovery §3 has it: an http(s) URL with a host, optionally a port and a
    path, and nothing else (no query, fragment, credentials, space or control character). The
    discovery request goes to the issuer, so it can never name another resource."""
    if not issuer or any(char in "?# " for char in issuer) or not issuer.isprintable():
        return False
    try:
        validate_http_url(issuer)
    except ValidationError:
        return False
    return True


def provider_metadata(issuer, *, use_backchannel=True, refresh=False) -> dict:
    """The provider's discovery document, checked and with the back-channel applied.

    The issuer must be a plain one (``plain_issuer``) and the request is never redirected.
    The advertised issuer must be the configured one (OIDC Discovery §4.3): a document
    served for another issuer is refused, and so are plain http endpoints with debug off
    (``transport_error``). Cached for a few minutes."""
    if not plain_issuer(issuer):
        logger.warning("SSO refused: the issuer %r has a query, a fragment, credentials or a control character", issuer)
        raise SSOError("not_configured")
    if transport_error(issuer):
        logger.error("SSO refused: %s", INSECURE_PROVIDER_MESSAGE)
        raise SSOError("insecure_provider")
    base = _backchannel_base() if use_backchannel else ""
    key = _cache_key("metadata", issuer, base)
    if not refresh:
        cached = cache.get(key)
        if cached:
            return cached
    try:
        response = requests.get(
            _rewrite(issuer + DISCOVERY_SUFFIX, issuer, base), timeout=_timeout(), headers={"Accept": "application/json"},
            allow_redirects=False,
        )
        response.raise_for_status()
        if response.is_redirect:
            # the document is served at another address, so the issuer is not the configured one
            logger.warning("SSO discovery for %r redirects to %r: not followed, configure the provider's issuer",
                           issuer, response.headers.get("Location", "")[:200])
            raise SSOError("not_configured")
        document = response.json()
    # first: requests' JSONDecodeError is both a ValueError and a RequestException
    except ValueError as exc:
        logger.warning("SSO discovery for %r is not JSON", issuer)
        raise SSOError("provider_error") from exc
    except requests.RequestException as exc:
        logger.warning("SSO discovery failed for %r (%s)", issuer, exc.__class__.__name__)
        raise SSOError("provider_unreachable") from exc
    if not isinstance(document, dict):
        raise SSOError("provider_error")
    advertised = document.get("issuer")
    if not isinstance(advertised, str) or advertised.rstrip("/") != issuer:
        logger.warning("SSO discovery: the provider names issuer %r, %r is configured", advertised, issuer)
        raise SSOError("not_configured")
    if not all(isinstance(document.get(name), str) and document.get(name) for name in ("authorization_endpoint", "token_endpoint", "jwks_uri")):
        logger.warning("SSO discovery for %r lacks an endpoint", issuer)
        raise SSOError("provider_error")
    advertised_algorithms = document.get("id_token_signing_alg_values_supported")
    algorithms = [name for name in (advertised_algorithms if isinstance(advertised_algorithms, list) else []) if name in ASYMMETRIC_ALGORITHMS]
    userinfo = document.get("userinfo_endpoint")
    metadata = {
        "issuer": advertised,
        "authorization_endpoint": document["authorization_endpoint"],  # the browser goes there
        "token_endpoint": _rewrite(document["token_endpoint"], issuer, base),
        "jwks_uri": _rewrite(document["jwks_uri"], issuer, base),
        "userinfo_endpoint": _rewrite(userinfo, issuer, base) if isinstance(userinfo, str) else "",
        "id_token_signing_alg_values_supported": algorithms or ["RS256"],
        "scopes_supported": _strings(document.get("scopes_supported")),
        "claims_supported": _strings(document.get("claims_supported")),
    }
    # an https issuer may still advertise http endpoints: the keys and tokens travel there
    for name in ("authorization_endpoint", "token_endpoint", "jwks_uri", "userinfo_endpoint"):
        if transport_error(metadata[name]):
            logger.error("SSO refused: %s (%s of %r)", INSECURE_PROVIDER_MESSAGE, name, issuer)
            raise SSOError("insecure_provider")
    cache.set(key, metadata, METADATA_CACHE_SECONDS)
    return metadata


def _strings(value):
    return [item for item in value if isinstance(item, str)] if isinstance(value, list) else []


def _client(config, metadata, *, jwks=None):
    """A fresh authlib client for the current configuration (it is edited at runtime)."""
    server_metadata = {
        "issuer": metadata["issuer"],
        "jwks_uri": metadata["jwks_uri"],
        "id_token_signing_alg_values_supported": metadata["id_token_signing_alg_values_supported"],
    }
    if metadata.get("userinfo_endpoint"):
        server_metadata["userinfo_endpoint"] = metadata["userinfo_endpoint"]
    if jwks:
        server_metadata["jwks"] = jwks
    client = OAuth().register(
        CLIENT_NAME,
        client_id=config.oidc_client_id,
        client_secret=config.oidc_client_secret,
        authorize_url=metadata["authorization_endpoint"],
        access_token_url=metadata["token_endpoint"],
        client_kwargs={"scope": scopes_of(config), "code_challenge_method": "S256", "default_timeout": _timeout()},
        **server_metadata,
    )
    client.framework.expires_in = STATE_TTL_SECONDS
    return client


# ── login ───────────────────────────────────────────────────────────────────────────────


def start_login(request, config) -> str:
    """The provider's authorization URL; state, nonce and PKCE verifier go to the session."""
    _require_configured(config)
    client = _client(config, provider_metadata(issuer_of(config.oidc_provider_url)))
    redirect_uri = callback_url(request, config)
    authorization = client.create_authorization_url(redirect_uri)
    client.save_authorize_data(request, redirect_uri=redirect_uri, **authorization)
    return authorization["url"]


def _state_is_fresh(request, state) -> bool:
    """The state was issued to this session less than STATE_TTL_SECONDS ago. authlib 1.9.5
    keeps ``{"data", "exp"}`` under ``_state_<client>_<state>`` in the session but never
    compares ``exp`` without a cache (``FrameworkIntegration.get_state_data``)."""
    stored = request.session.get(f"_state_{CLIENT_NAME}_{state}") if state else None
    return isinstance(stored, dict) and float(stored.get("exp") or 0) > time.time()


def _claims_options(metadata, config):
    # fresh dicts every time: authlib pops the "validate" hooks out of them
    return {
        "iss": {"essential": True, "value": metadata["issuer"]},
        "aud": {"essential": True, "value": config.oidc_client_id},
        "sub": {"essential": True},
        "exp": {"essential": True},
        "iat": {"essential": True},
        "nonce": {"essential": True},
    }


def complete_login(request, config) -> LoginOutcome:
    """The callback: a verified identity logged in, or a pending link (``confirm_link``)."""
    _require_configured(config)
    issuer = issuer_of(config.oidc_provider_url)
    metadata = provider_metadata(issuer)
    jwks_key = _cache_key("jwks", issuer, _backchannel_base())
    client = _client(config, metadata, jwks=cache.get(jwks_key))
    state = request.GET.get("state")
    if request.GET.get("error"):
        # cancelled or refused at the provider: the state is spent all the same
        client.framework.clear_state_data(request.session, state)
        logger.info("SSO: the provider answered %r", str(request.GET.get("error"))[:64])
        raise SSOError("provider_error")
    if not _state_is_fresh(request, state):
        client.framework.clear_state_data(request.session, state)
        raise SSOError("state_invalid")
    try:
        token = client.authorize_access_token(
            request, claims_options=_claims_options(metadata, config), leeway=CLOCK_LEEWAY_SECONDS
        )
    except MismatchingStateError as exc:
        raise SSOError("state_invalid") from exc
    # the warnings name the error code or class, never a token or a claim
    except OAuthError as exc:
        logger.warning("SSO token request refused (%r)", exc.error)  # nosemgrep: python.lang.security.audit.logging.logger-credential-leak.python-logger-credential-disclosure
        raise SSOError("provider_error") from exc
    except requests.RequestException as exc:
        logger.warning("SSO token or JWKS request failed (%s)", exc.__class__.__name__)  # nosemgrep: python.lang.security.audit.logging.logger-credential-leak.python-logger-credential-disclosure
        raise SSOError("provider_unreachable") from exc
    except JoseError as exc:
        logger.warning("SSO ID token refused (%s)", exc.__class__.__name__)  # nosemgrep: python.lang.security.audit.logging.logger-credential-leak.python-logger-credential-disclosure
        raise SSOError("token_invalid") from exc
    except (ValueError, KeyError, TypeError) as exc:
        logger.warning("SSO token response unusable (%s)", exc.__class__.__name__)  # nosemgrep: python.lang.security.audit.logging.logger-credential-leak.python-logger-credential-disclosure
        raise SSOError("provider_error") from exc
    userinfo = token.get("userinfo")
    if not userinfo:
        # no id_token in the response: authlib then skips every check, we refuse
        raise SSOError("token_invalid")
    jwks = client.server_metadata.get("jwks")
    if jwks:
        cache.set(jwks_key, jwks, METADATA_CACHE_SECONDS)
    claims = dict(userinfo)
    _merge_userinfo(client, token, claims, config)
    return _resolve(request, config, claims)


def _merge_userinfo(client, token, claims, config):
    """Fill the claims the ID token lacks (email, groups) from userinfo, same ``sub`` only."""
    if "email" in claims and (config.oidc_group_attribute or "groups") in claims:
        return
    if not client.server_metadata.get("userinfo_endpoint"):
        return
    try:
        info = client.userinfo(token=token)
    except (requests.HTTPError, OAuthError, ValueError) as exc:
        logger.warning("SSO userinfo refused or unusable (%s)", exc.__class__.__name__)
        raise SSOError("provider_error") from exc
    except requests.RequestException as exc:
        logger.warning("SSO userinfo request failed (%s)", exc.__class__.__name__)
        raise SSOError("provider_unreachable") from exc
    if info.get("sub") != claims.get("sub"):
        raise SSOError("token_invalid")  # OIDC Core §5.3.2
    for name, value in info.items():
        claims.setdefault(name, value)


# ── identity, roles, accounts ───────────────────────────────────────────────────────────


def groups_from_claims(claims, attribute) -> list:
    value = claims.get(attribute or "groups")
    if isinstance(value, str):
        value = [value]  # one group as a plain string
    if not isinstance(value, (list, tuple)):
        return []
    return [group.strip() for group in value if isinstance(group, str) and group.strip()]


def role_for_groups(groups, config):
    """The most privileged role with a mapped group (case-insensitive, exact names), else
    the configured default role (never admin or superuser), else None: refused."""
    wanted = {group.strip().casefold() for group in groups if isinstance(group, str)}
    role_map = config.oidc_role_map if isinstance(config.oidc_role_map, dict) else {}
    for role in ROLE_PRIORITY:
        names = role_map.get(role) or []
        if isinstance(names, str):
            names = [names]
        if any(isinstance(name, str) and name.strip().casefold() in wanted for name in names):
            return role
    return config.oidc_default_role if config.oidc_default_role in DEFAULT_ROLES else None


def _email(claims) -> str:
    value = claims.get("email")
    return value.strip() if isinstance(value, str) else ""


def _email_verified(claims) -> bool:
    value = claims.get("email_verified")
    return value is True or (isinstance(value, str) and value.strip().lower() == "true")


def _link_candidates(email, issuer):
    """Accounts with this email that a password can prove and that have no identity at this
    issuer yet. Disabled ones included: whether one is disabled is told only after its
    password (``confirm_link``), never to whoever merely claims the email."""
    accounts = people().filter(email__iexact=email).exclude(sso_identities__issuer=issuer)
    return [user for user in accounts if user.password and user.has_usable_password()]


def _resolve(request, config, claims) -> LoginOutcome:
    issuer, subject = claims["iss"], claims["sub"]
    groups = groups_from_claims(claims, config.oidc_group_attribute)

    identity = SSOIdentity.objects.select_related("user").filter(issuer=issuer, subject=subject).first()
    if identity is not None:
        # the provider has just authenticated the linked person: they may learn their own state
        user = identity.user
        if not user.is_active:
            raise SSOError("account_disabled", user=user)
        role = role_for_groups(groups, config)
        if role is None:
            raise SSOError("no_role", user=user)
        _finish_login(request, user, identity, role)
        return LoginOutcome(user=user)

    # An unverified email is ignored, whoever has it: never matched, linked or stored. The
    # answer is then the same whether an account has that address or not (no enumeration).
    email = _email(claims) if _email_verified(claims) else ""
    if email and people().filter(email__iexact=email).exists():
        # an existing account: never taken over by the email alone
        if not _link_candidates(email, issuer):
            raise SSOError("email_in_use")
        if role_for_groups(groups, config) is None:
            raise SSOError("no_role")
        request.session[PENDING_LINK_SESSION_KEY] = {
            "link_id": secrets.token_urlsafe(16),  # keys the attempt counter (cache)
            "issuer": issuer,
            "subject": subject,
            "email": email.lower(),
            "groups": groups,
            "expires_at": time.time() + PENDING_LINK_TTL_SECONDS,
        }
        return LoginOutcome(pending_link=True)

    if not config.oidc_auto_create_users:
        raise SSOError("not_provisioned")
    role = role_for_groups(groups, config)
    if role is None:
        raise SSOError("no_role")
    user, identity, created = _create_account(claims, issuer, subject, email, role)
    if not user.is_active:  # an identity created meanwhile for a disabled account
        raise SSOError("account_disabled", user=user)
    _finish_login(request, user, identity, role, created=created)
    return LoginOutcome(user=user)


def _username_base(claims, email):
    for candidate in (claims.get("preferred_username"), email.split("@")[0] if email else "", "sso"):
        value = USERNAME_INVALID_CHARS.sub("", candidate.strip() if isinstance(candidate, str) else "")[:140]
        if value:
            return value
    return "sso"


def _free_username(base):
    candidate, suffix = base, 2
    while User.objects.filter(username__iexact=candidate).exists():
        candidate, suffix = f"{base}-{suffix}", suffix + 1
    return candidate


def _names(claims):
    first = claims.get("given_name") if isinstance(claims.get("given_name"), str) else ""
    last = claims.get("family_name") if isinstance(claims.get("family_name"), str) else ""
    if not first.strip() and not last.strip() and isinstance(claims.get("name"), str):
        first, _, last = claims["name"].strip().partition(" ")
    return first.strip()[:150], last.strip()[:150]


def _create_account(claims, issuer, subject, email, role):
    """A new account without a usable password, and its identity, in one transaction."""
    base = _username_base(claims, email)
    first_name, last_name = _names(claims)
    for _ in range(5):
        try:
            with transaction.atomic():
                user = User(username=_free_username(base), email=email, first_name=first_name, last_name=last_name)
                user.set_unusable_password()
                user.save()  # the post_save signal creates the profile
                UserProfile.objects.filter(user=user).update(notification_preferences=default_preferences_for(role))
                identity = SSOIdentity.objects.create(user=user, issuer=issuer, subject=subject)
            return user, identity, True
        except IntegrityError:
            existing = SSOIdentity.objects.select_related("user").filter(issuer=issuer, subject=subject).first()
            if existing is not None:  # the same person's other callback won the race
                return existing.user, existing, False
            # the username was taken meanwhile: pick the next one
    raise SSOError("provider_error")


def _is_superuser_account(user, profile):
    return profile.role == SUPERUSER or user.is_superuser


def _is_last_active_superuser(user):
    others = (
        UserProfile.objects.select_for_update(of=("self",))
        .filter(Q(role=SUPERUSER) | Q(user__is_superuser=True), user__is_active=True)
        .exclude(user=user)
    )
    return not list(others.values_list("pk", flat=True)[:1])


def _apply_role(user, profile, role):
    """The groups' role on the account (and Django's staff/superuser flags with it)."""
    if _is_superuser_account(user, profile) and role != SUPERUSER and _is_last_active_superuser(user):
        logger.warning("SSO: the last active superuser keeps the role (groups say %s)", role)
        role = SUPERUSER
    if profile.role != role:
        profile.role = role
        profile.save(update_fields=["role", "updated_at"])
    is_superuser, is_staff = role == SUPERUSER, role in ADMINS
    if user.is_superuser != is_superuser or user.is_staff != is_staff:
        user.is_superuser, user.is_staff = is_superuser, is_staff
        user.save(update_fields=["is_superuser", "is_staff"])
    return role


def _finish_login(request, user, identity, role, *, created=False, linked=False):
    with transaction.atomic():
        UserProfile.objects.get_or_create(user=user, defaults={"role": VIEWER})
        profile = UserProfile.objects.select_for_update().get(user=user)
        previous_role = profile.role
        applied = _apply_role(user, profile, role)
        SSOIdentity.objects.filter(pk=identity.pk).update(last_login_at=timezone.now())
        payload = {
            "issuer": identity.issuer,
            "identity_id": identity.pk,
            "role": applied,
            "previous_role": previous_role,
            "user_created": created,
            "linked": linked,
            "outcome": "ok",
        }
        if applied != role:
            payload["role_kept"] = "last_superuser"
        audit.record("sso.login", payload, actor=user, target=user)
    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    # An absolute end (a datetime: a number of seconds would slide with every request, the
    # sessions being saved at each one): after it the provider is asked again, so a person
    # disabled there loses access within SSO_SESSION_HOURS even with the tablet in use.
    request.session.set_expiry(timezone.now() + timedelta(hours=float(settings.SSO_SESSION_HOURS)))


# ── linking an existing account ─────────────────────────────────────────────────────────


def pending_link(request):
    data = request.session.get(PENDING_LINK_SESSION_KEY)
    if not isinstance(data, dict) or not data.get("link_id"):
        return None
    if float(data.get("expires_at") or 0) < time.time():
        request.session.pop(PENDING_LINK_SESSION_KEY, None)
        return None
    return data


def _link_attempts_key(data):
    return "sso:link-attempts:" + hashlib.sha256(str(data["link_id"]).encode()).hexdigest()


def cancel_link(request):
    request.session.pop(PENDING_LINK_SESSION_KEY, None)


def confirm_link(request, password, config):
    """Link the pending identity to the account whose password this is, and log it in.

    The candidates are the accounts with the identity's (verified) email: the person proves
    one with its password, under the login's brute-force limits. Attempts are counted in the
    cache with an atomic increment, reserved before the password is checked, so parallel
    requests cannot share one count; the link is dropped at the MAX_LINK_ATTEMPTS-th wrong
    password. A disabled account is named as such only after its password."""
    data = pending_link(request)
    if data is None:
        raise SSOError("link_expired")
    attempt = count_attempt(_link_attempts_key(data), PENDING_LINK_TTL_SECONDS)
    if attempt > MAX_LINK_ATTEMPTS:
        cancel_link(request)
        raise SSOError("too_many_attempts", status=429)
    issuer = data["issuer"]
    candidates = _link_candidates(data["email"], issuer)
    if not candidates:
        cancel_link(request)
        raise SSOError("email_in_use")
    ip = client_ip(request)
    for user in candidates:
        if not reserve_login_attempt(user.username, ip):
            raise SSOError("too_many_attempts", status=429)
    matches = [user for user in candidates if user.check_password(password or "")]
    if len(matches) != 1:
        if attempt >= MAX_LINK_ATTEMPTS:
            cancel_link(request)
            raise SSOError("too_many_attempts", status=429)
        raise SSOError("wrong_password" if not matches else "email_in_use")
    user = matches[0]
    clear_login_failures(user.username, ip)
    if not user.is_active:  # its password is proved: the person may now learn it
        cancel_link(request)
        raise SSOError("account_disabled", user=user)
    role = role_for_groups(data.get("groups") or [], config)
    if role is None:
        cancel_link(request)
        raise SSOError("no_role", user=user)
    try:
        with transaction.atomic():
            identity = SSOIdentity.objects.create(user=user, issuer=issuer, subject=data["subject"])
    except IntegrityError:
        cancel_link(request)  # linked meanwhile, from another tab
        raise SSOError("link_expired") from None
    cancel_link(request)
    audit.record("sso.link", {"issuer": issuer, "identity_id": identity.pk, "outcome": "ok"}, actor=user, target=user)
    _finish_login(request, user, identity, role, linked=True)
    return user


def record_refusal(request, error, config):
    """``sso.refused`` in the audit: the issuer and the reason, never who claimed what."""
    audit.record(
        "sso.refused",
        {"issuer": issuer_of(config.oidc_provider_url), "reason": error.code, "outcome": "refused"},
        actor=request.user,
        target=error.user,
    )
    logger.info("SSO refused: %s", error.code)


# ── administration ──────────────────────────────────────────────────────────────────────


def discover(provider_url, request, config) -> dict:
    """The admin page's discovery: what the provider supports, and the settings to save."""
    issuer = issuer_of(provider_url if isinstance(provider_url, str) else "")
    # the back-channel serves the configured issuer only (development)
    metadata = provider_metadata(issuer, use_backchannel=issuer == issuer_of(config.oidc_provider_url), refresh=True)
    claims = metadata["claims_supported"]
    group_claim = "groups" if "groups" in claims or not claims else ("roles" if "roles" in claims else config.oidc_group_attribute or "groups")
    wanted = ["openid", "email", "profile", group_claim]
    supported = metadata["scopes_supported"]
    scopes = [scope for scope in wanted if not supported or scope in supported or scope == "openid"]
    return {
        "issuer": metadata["issuer"],
        "authorization_endpoint": metadata["authorization_endpoint"],
        "scopes_supported": supported,
        "claims_supported": claims,
        "suggested": {
            "oidc_provider_url": metadata["issuer"],
            "oidc_callback_url": config.oidc_callback_url or request.build_absolute_uri(CALLBACK_PATH),
            "oidc_group_attribute": group_claim,
            "oidc_scopes": " ".join(scopes),
        },
    }
