"""Opt-in checks against a dedicated PostgreSQL database, never SQLite."""

import os

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.database import Database, DatabaseUnavailableError
from app.main import create_app


pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(
        os.environ.get("NUTRIAI_TEST_DATABASE") != "1",
        reason="Set NUTRIAI_TEST_DATABASE=1 and POSTGRES_* for a dedicated test database",
    ),
]


@pytest.fixture
def settings():
    configured = Settings(_env_file=None)
    if not configured.postgres_db.endswith("_test"):
        pytest.fail("Use a dedicated PostgreSQL database with a name ending in _test")
    return configured


def test_real_postgresql_connection_and_api(settings):
    database = Database(settings)
    try:
        database.check()
    finally:
        database.close()

    with TestClient(create_app(settings)) as client:
        assert client.get("/health/db").json() == {"status": "ok", "database": "postgresql"}
        assert client.get("/health/db").status_code == 200
        assert client.get("/health").status_code == 200


def test_real_postgresql_rejects_wrong_password_without_leaking_it(settings):
    wrong_password = settings.postgres_password.get_secret_value() + "-wrong"
    bad_settings = Settings(
        _env_file=None,
        postgres_host=settings.postgres_host,
        postgres_port=settings.postgres_port,
        postgres_db=settings.postgres_db,
        postgres_user=settings.postgres_user,
        postgres_password=wrong_password,
    )
    database = Database(bad_settings)
    try:
        with pytest.raises(DatabaseUnavailableError) as error:
            database.check()
        assert wrong_password not in str(error.value)
    finally:
        database.close()

    with TestClient(create_app(bad_settings)) as client:
        response = client.get("/health/db")
        assert response.status_code == 503
        assert wrong_password not in response.text
        assert client.get("/health").status_code == 200
