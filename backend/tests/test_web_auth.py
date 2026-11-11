"""Session validation and the browser OIDC handoff; no live provider required."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse
import jwt
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from app import oidc
from app.config import Settings
from app.dependencies import get_db
from app.main import create_app
from app.security import create_access_token


@pytest.fixture
def web_client():
    settings = Settings(
        _env_file=None,
        secret_key="test-signing-key-" + "x" * 32,
        oidc_issuer="https://identity.example",
        oidc_client_id="nutriai",
    )
    app = create_app(settings)
    user = SimpleNamespace(id=7, email="person@example.com")
    app.dependency_overrides[get_db] = lambda: SimpleNamespace(get=lambda *args: user)
    with TestClient(app) as client:
        yield client, settings, user


def test_session_identity_requires_a_valid_unexpired_bearer(web_client):
    client, settings, user = web_client
    assert client.get("/auth/me").status_code == 401
    assert (
        client.get("/auth/me", headers={"Authorization": "Bearer broken"}).status_code
        == 401
    )
    token = create_access_token(user, settings)
    result = client.get("/auth/me", headers={"Authorization": "Bearer " + token})
    assert result.json() == {"id": 7, "email": "person@example.com"}
    now = datetime.now(timezone.utc)
    expired = jwt.encode(
        {
            "sub": "7",
            "iat": now - timedelta(hours=2),
            "exp": now - timedelta(hours=1),
            "purpose": "access",
            "iss": "nutriai",
            "aud": "nutriai-api",
        },
        settings.secret_key.get_secret_value(),
        algorithm="HS256",
    )
    assert (
        client.get(
            "/auth/me", headers={"Authorization": "Bearer " + expired}
        ).status_code
        == 401
    )


def test_public_auth_config_does_not_expose_provider_secrets(web_client):
    client, settings, user = web_client
    assert client.get("/auth/config").json() == {"external_login_enabled": True}
    client.app.state.settings = settings.model_copy(update={"oidc_client_id": ""})
    assert client.get("/auth/config").json() == {"external_login_enabled": False}


def start_popup(client, monkeypatch):
    monkeypatch.setattr(
        oidc,
        "discovery",
        lambda settings: {
            "authorization_endpoint": "https://identity.example/authorize"
        },
    )
    response = client.get(
        "/auth/external",
        params={"client_origin": "http://localhost:5173"},
        follow_redirects=False,
    )
    return parse_qs(urlparse(response.headers["location"]).query)["state"][0]


def test_external_handoff_rejects_an_untrusted_origin(web_client):
    client, settings, user = web_client
    assert (
        client.get(
            "/auth/external",
            params={"client_origin": "https://evil.example"},
            follow_redirects=False,
        ).status_code
        == 400
    )


def test_popup_delivers_token_only_to_the_bound_frontend_not_in_redirect(
    web_client, monkeypatch
):
    client, settings, user = web_client
    state = start_popup(client, monkeypatch)
    monkeypatch.setattr(
        oidc,
        "finish_login",
        lambda *args: {
            "access_token": "test-token",
            "token_type": "bearer",
            "user_id": 7,
            "email": "person@example.com",
        },
    )
    response = client.get(
        "/auth/external/callback", params={"state": state, "code": "single-use"}
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert "http://localhost:5173" in response.text
    assert "postMessage" in response.text
    assert "test-token" in response.text
    assert "location" not in response.headers
    assert response.headers["cache-control"] == "no-store"
    assert "script-src 'nonce-" in response.headers["content-security-policy"]
    assert not client.cookies.get(oidc.COOKIE)


def test_popup_cancellation_and_email_conflict_return_no_token(web_client, monkeypatch):
    client, settings, user = web_client
    state = start_popup(client, monkeypatch)
    response = client.get(
        "/auth/external/callback", params={"state": state, "error": "access_denied"}
    )
    assert "nutriai:oidc" in response.text and '"error"' in response.text
    assert "access_token" not in response.text
    state = start_popup(client, monkeypatch)

    def conflict(*args):
        raise HTTPException(409, "private detail")

    monkeypatch.setattr(oidc, "finish_login", conflict)
    response = client.get(
        "/auth/external/callback", params={"state": state, "code": "single-use"}
    )
    assert "private detail" not in response.text
    assert "access_token" not in response.text


def test_popup_json_cannot_break_out_of_the_script():
    response = oidc.popup_response(
        "http://localhost:5173", {"error": "</script><script>bad()</script>"}
    )
    assert response.body.count(b"</script>") == 1
    assert b"\\u003c/script>" in response.body
