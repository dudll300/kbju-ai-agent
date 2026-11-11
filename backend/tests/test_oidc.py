"""Real signed ID tokens, PKCE/state and validation failures (no live account)."""

import json
import time
import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException
from fastapi.testclient import TestClient
from app import oidc
from app.config import Settings
from app.main import create_app


@pytest.fixture
def oidc_settings():
    return Settings(
        _env_file=None,
        secret_key="x" * 40,
        oidc_issuer="https://identity.example",
        oidc_client_id="nutriai",
    )


def test_start_binds_state_to_httponly_cookie_and_uses_pkce(monkeypatch, oidc_settings):
    monkeypatch.setattr(
        oidc,
        "discovery",
        lambda s: {"authorization_endpoint": "https://identity.example/authorize"},
    )
    with TestClient(create_app(oidc_settings)) as client:
        response = client.get("/auth/external", follow_redirects=False)
        assert response.status_code == 302
        assert "code_challenge_method=S256" in response.headers["location"]
        assert "nonce=" in response.headers["location"]
        assert "HttpOnly" in response.headers["set-cookie"]
        assert "verifier" not in response.headers["location"]


@pytest.mark.parametrize(
    "invalid", ["signature", "nonce", "issuer", "audience", "email", "expired"]
)
def test_untrusted_id_tokens_are_rejected(monkeypatch, oidc_settings, invalid):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
    jwk["kid"] = "test-key"
    now = int(time.time())
    claims = {
        "sub": "user-1",
        "iss": oidc_settings.oidc_issuer,
        "aud": "nutriai",
        "iat": now,
        "exp": now + 120,
        "nonce": "expected",
        "email": "user@example.com",
        "email_verified": True,
    }
    if invalid == "nonce":
        claims["nonce"] = "wrong"
    if invalid == "issuer":
        claims["iss"] = "https://attacker.example"
    if invalid == "audience":
        claims["aud"] = "other-app"
    if invalid == "email":
        claims["email_verified"] = False
    if invalid == "expired":
        claims["exp"] = now - 100
    token = jwt.encode(
        claims,
        other if invalid == "signature" else key,
        algorithm="RS256",
        headers={"kid": "test-key"},
    )

    class Client:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def post(self, *args, **kwargs):
            return httpx.Response(
                200,
                json={"id_token": token},
                request=httpx.Request("POST", "https://identity.example/token"),
            )

        def get(self, *args, **kwargs):
            return httpx.Response(
                200,
                json={"keys": [jwk]},
                request=httpx.Request("GET", "https://identity.example/keys"),
            )

    monkeypatch.setattr(oidc.httpx, "Client", Client)
    with pytest.raises(HTTPException) as error:
        oidc.verified_claims(
            "code",
            {"nonce": "expected", "verifier": "pkce"},
            {
                "token_endpoint": "https://identity.example/token",
                "jwks_uri": "https://identity.example/keys",
            },
            oidc_settings,
        )
    assert error.value.status_code == 401


def test_real_signed_id_token_with_verified_email_is_accepted(
    monkeypatch, oidc_settings
):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
    jwk["kid"] = "key"
    now = int(time.time())
    token = jwt.encode(
        {
            "sub": "person",
            "iss": oidc_settings.oidc_issuer,
            "aud": "nutriai",
            "iat": now,
            "exp": now + 120,
            "nonce": "nonce",
            "email": "person@example.com",
            "email_verified": True,
        },
        key,
        algorithm="RS256",
        headers={"kid": "key"},
    )
    calls = []

    class Client:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def post(self, *args, **kwargs):
            calls.append(kwargs["data"])
            return httpx.Response(
                200,
                json={"id_token": token},
                request=httpx.Request("POST", "https://identity.example/token"),
            )

        def get(self, *args, **kwargs):
            return httpx.Response(
                200,
                json={"keys": [jwk]},
                request=httpx.Request("GET", "https://identity.example/keys"),
            )

    monkeypatch.setattr(oidc.httpx, "Client", Client)
    result = oidc.verified_claims(
        "one-use-code",
        {"nonce": "nonce", "verifier": "pkce-verifier"},
        {
            "token_endpoint": "https://identity.example/token",
            "jwks_uri": "https://identity.example/keys",
        },
        oidc_settings,
    )
    assert result["sub"] == "person"
    assert calls[0]["code_verifier"] == "pkce-verifier"
