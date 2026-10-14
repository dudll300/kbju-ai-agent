import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


@pytest.fixture
def client():
    settings = Settings(_env_file=None, cors_origins=["http://localhost:5173"])
    with TestClient(create_app(settings)) as test_client:
        yield test_client


def test_health_returns_api_status_without_external_services(client):
    response = client.get("/health")

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/json"
    assert response.json() == {"status": "ok", "service": "nutriai-api"}


@pytest.mark.parametrize("path", ["/docs", "/redoc"])
def test_documentation_is_available(client, path):
    response = client.get(path)

    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]


def test_openapi_describes_health_response(client):
    response = client.get("/openapi.json")

    assert response.status_code == 200
    schema = response.json()
    assert schema["info"]["title"] == "NutriAI Tracker API"
    assert "200" in schema["paths"]["/health"]["get"]["responses"]
    assert "HealthResponse" in schema["components"]["schemas"]


def test_cors_allows_configured_frontend_origin(client):
    response = client.get("/health", headers={"Origin": "http://localhost:5173"})

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "Origin" in response.headers["vary"]


def test_cors_does_not_allow_unconfigured_origin(client):
    response = client.get("/health", headers={"Origin": "https://other.example"})

    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize(
    ("origin", "expected_status"),
    [("http://localhost:5173", 200), ("https://other.example", 400)],
)
def test_cors_preflight(client, origin, expected_status):
    response = client.options(
        "/health",
        headers={"Origin": origin, "Access-Control-Request-Method": "GET"},
    )

    assert response.status_code == expected_status
    if expected_status == 200:
        assert response.headers["access-control-allow-origin"] == origin
    else:
        assert "access-control-allow-origin" not in response.headers
