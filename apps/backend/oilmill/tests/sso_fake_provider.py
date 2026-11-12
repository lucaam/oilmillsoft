"""A fake OpenID Connect provider for the SSO tests: no network at all.

``requests.Session.send`` is replaced (``install``), so discovery, token, JWKS and userinfo
requests — those of ``requests.get`` and those of authlib's sessions — reach ``handle``. Any
other URL fails the test. The ID tokens are really signed (RS256, a test RSA key) and the
token endpoint checks what a real provider checks: client authentication, one use per code,
the redirect URI and the PKCE S256 verifier.
"""

import base64
import hashlib
import json
import secrets
import time
from urllib.parse import parse_qs, urlsplit

import requests
from joserfc import jwt
from joserfc.jwk import RSAKey

CLIENT_ID = "oilmill"
CLIENT_SECRET = "test-client-secret-0123456789abcdef"
ISSUER = "https://idp.example.test/realms/oilmill"

# key generation is slow: one pair for the whole run (the second one signs forgeries)
SIGNING_KEY = RSAKey.generate_key(2048, parameters={"kid": "test-key"})
FORGERY_KEY = RSAKey.generate_key(2048, parameters={"kid": "test-key"})


def _response(request, status, body):
    response = requests.Response()
    response.status_code = status
    response._content = body if isinstance(body, bytes) else json.dumps(body).encode()
    response.headers["Content-Type"] = "application/json"
    response.encoding = "utf-8"
    response.url = request.url
    response.request = request
    return response


class FakeProvider:
    def __init__(self, issuer=ISSUER, *, backchannel_base=None):
        self.issuer = issuer
        self.base = backchannel_base or issuer  # where the backend's own calls arrive
        self.codes = {}
        self.requests = []  # (method, url without query, body)
        self.claim_overrides = {}  # applied to the next ID tokens (None: claim removed)
        self.token_overrides = {}  # applied to the token response (None: key removed)
        self.omit_from_id_token = set()  # claims only userinfo returns
        self.userinfo_overrides = {}
        self.signing_key = SIGNING_KEY  # a forger's key to test the signature check
        self.id_token_header = {}  # e.g. {"alg": "HS256"} with an OctKey as signing_key
        self.algorithms = ["RS256"]  # id_token_signing_alg_values_supported
        self.extra_keys = []  # more JWKS entries (e.g. an "oct" key)
        self.failures = {}  # path -> exception to raise, or (status, body)
        self.last_identity = {}
        self.last_access_token = ""

    # ── the browser's side ──────────────────────────────────────────────────────────────

    def authorize(self, location, *, sub="person-1", email="mario@example.test", email_verified=True, groups=("oilmill-office",), **claims):
        """The person logs in at the provider: a code for the callback, and the state."""
        assert location.startswith(f"{self.issuer}/auth?"), location
        query = parse_qs(urlsplit(location).query)
        identity = {"sub": sub, **claims}
        if email is not None:
            identity["email"] = email
        if email_verified is not None:
            identity["email_verified"] = email_verified
        if groups is not None:
            identity["groups"] = list(groups)
        code = secrets.token_urlsafe(16)
        self.codes[code] = {
            "redirect_uri": query["redirect_uri"][0],
            "nonce": query["nonce"][0],
            "challenge": query["code_challenge"][0],
            "challenge_method": query["code_challenge_method"][0],
            "identity": identity,
        }
        return code, query["state"][0]

    # ── HTTP ─────────────────────────────────────────────────────────────────────────────

    def install(self, monkeypatch):
        provider = self

        def send(session, request, **kwargs):
            return provider.handle(request)

        monkeypatch.setattr(requests.Session, "send", send)

    def handle(self, request):
        url = request.url.split("?")[0]
        body = request.body.decode() if isinstance(request.body, bytes) else request.body
        self.requests.append((request.method, url, body))
        assert url.startswith(self.base), f"unexpected request to {request.url}"
        path = url[len(self.base):]
        failure = self.failures.get(path)
        if isinstance(failure, Exception):
            raise failure
        if failure:
            return _response(request, *failure)
        if path == "/.well-known/openid-configuration":
            return _response(request, 200, self.discovery())
        if path == "/keys":
            return _response(request, 200, {"keys": [SIGNING_KEY.as_dict(private=False), *self.extra_keys]})
        if path == "/token":
            return self._token(request, body)
        if path == "/userinfo":
            return self._userinfo(request)
        return _response(request, 404, {"error": "not_found"})

    def discovery(self):
        return {
            "issuer": self.issuer,
            "authorization_endpoint": f"{self.issuer}/auth",
            "token_endpoint": f"{self.issuer}/token",
            "jwks_uri": f"{self.issuer}/keys",
            "userinfo_endpoint": f"{self.issuer}/userinfo",
            "id_token_signing_alg_values_supported": self.algorithms,
            "code_challenge_methods_supported": ["S256"],
            "scopes_supported": ["openid", "email", "profile", "groups"],
            "claims_supported": ["iss", "sub", "aud", "email", "email_verified", "groups", "name"],
        }

    def token_requests(self):
        return [entry for entry in self.requests if entry[1].endswith("/token")]

    def _token(self, request, body):
        form = {name: values[0] for name, values in parse_qs(body or "").items()}
        expected_auth = "Basic " + base64.b64encode(f"{CLIENT_ID}:{CLIENT_SECRET}".encode()).decode()
        if request.headers.get("Authorization") != expected_auth:
            return _response(request, 401, {"error": "invalid_client"})
        grant = self.codes.pop(form.get("code"), None)
        if form.get("grant_type") != "authorization_code" or grant is None:
            return _response(request, 400, {"error": "invalid_grant"})
        verifier = form.get("code_verifier", "")
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        if grant["challenge_method"] != "S256" or challenge != grant["challenge"]:
            return _response(request, 400, {"error": "invalid_grant", "error_description": "PKCE"})
        if form.get("redirect_uri") != grant["redirect_uri"]:
            return _response(request, 400, {"error": "invalid_grant"})
        access_token = secrets.token_urlsafe(24)
        self.last_identity = grant["identity"]
        self.last_access_token = access_token
        claims = {name: value for name, value in grant["identity"].items() if name not in self.omit_from_id_token}
        token = {
            "access_token": access_token,
            "token_type": "Bearer",
            "expires_in": 300,
            "id_token": self.id_token({**claims, "nonce": grant["nonce"]}),
        }
        for name, value in self.token_overrides.items():
            if value is None:
                token.pop(name, None)
            else:
                token[name] = value
        return _response(request, 200, token)

    def _userinfo(self, request):
        if not self.last_access_token or request.headers.get("Authorization") != f"Bearer {self.last_access_token}":
            return _response(request, 401, {"error": "invalid_token"})
        return _response(request, 200, {**self.last_identity, **self.userinfo_overrides})

    def id_token(self, claims):
        now = int(time.time())
        payload = {"iss": self.issuer, "aud": CLIENT_ID, "iat": now, "exp": now + 300, **claims}
        for name, value in self.claim_overrides.items():
            if value is None:
                payload.pop(name, None)
            else:
                payload[name] = value
        header = {"alg": "RS256", "kid": self.signing_key.kid or "test-key", **self.id_token_header}
        return jwt.encode(header, payload, self.signing_key)
