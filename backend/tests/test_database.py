import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError

from app.config import Settings
from app.database import Database, DatabaseConfigurationError, DatabaseUnavailableError
from app.main import create_app


def test_connection_url_preserves_special_characters_and_hides_password():
    password = "example:@/?#% password"
    settings = Settings(_env_file=None, postgres_password=password)

    restored = make_url(settings.database_url.render_as_string(hide_password=False))

    assert restored.password == password
    assert restored.drivername == "postgresql+psycopg"
    assert password not in str(settings.database_url)
    assert password not in repr(settings)


def test_postgres_settings_read_dotenv_and_process_environment(monkeypatch, tmp_path):
    path = tmp_path / ".env"
    path.write_text(
        "POSTGRES_HOST=postgres\nPOSTGRES_PORT=5432\nPOSTGRES_DB=nutriai_test\n"
        "POSTGRES_USER=test_user\nPOSTGRES_PASSWORD=example_password\n",
        encoding="utf-8",
    )
    monkeypatch.setenv("POSTGRES_PORT", "55432")
    for name in ["POSTGRES_HOST", "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD"]:
        monkeypatch.delenv(name, raising=False)

    settings = Settings(_env_file=path)

    assert settings.postgres_host == "postgres"
    assert settings.postgres_port == 55432
    assert settings.postgres_db == "nutriai_test"
    assert settings.postgres_user == "test_user"
    assert settings.postgres_password.get_secret_value() == "example_password"


@pytest.mark.parametrize(
    "values",
    [
        {"postgres_port": 0}, {"postgres_port": 65536},
        {"postgres_connect_timeout": 0}, {"postgres_connect_timeout": 31},
        {"postgres_host": ""}, {"postgres_db": ""}, {"postgres_user": ""},
    ],
)
def test_invalid_database_configuration_is_rejected(values):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **values)


def test_missing_password_has_clear_error_and_does_not_prevent_liveness():
    settings = Settings(_env_file=None, postgres_password="")
    database = Database(settings)

    with pytest.raises(DatabaseConfigurationError, match="POSTGRES_PASSWORD"):
        database.check()
    database.close()

    with TestClient(create_app(settings)) as client:
        assert client.get("/health").status_code == 200
        response = client.get("/health/db")
        assert response.status_code == 503
        assert response.json()["status"] == "error"
        assert "POSTGRES_PASSWORD" in response.json()["detail"]


def test_database_failure_does_not_expose_driver_exception(monkeypatch):
    password = "example-password-must-not-appear"
    database = Database(Settings(_env_file=None, postgres_password=password))

    def fail_connection():
        raise OperationalError("SELECT 1", {}, RuntimeError(f"driver secret: {password}"))

    monkeypatch.setattr(database.engine, "connect", fail_connection)
    try:
        with pytest.raises(DatabaseUnavailableError) as error:
            database.check()
        assert "PostgreSQL недоступен" in str(error.value)
        assert password not in str(error.value)
        assert error.value.__suppress_context__ is True
    finally:
        database.close()


def test_database_health_success_response_and_engine_cleanup(monkeypatch):
    application = create_app(Settings(_env_file=None, postgres_password=""))
    monkeypatch.setattr(application.state.database, "check", lambda: None)
    closed = []
    monkeypatch.setattr(application.state.database, "close", lambda: closed.append(True))

    with TestClient(application) as client:
        response = client.get("/health/db")
        assert response.status_code == 200
        assert response.json() == {"status": "ok", "database": "postgresql"}
        responses = client.get("/openapi.json").json()["paths"]["/health/db"]["get"]["responses"]
        assert "503" in responses
    assert closed == [True]


def test_database_failure_returns_503_without_breaking_health(monkeypatch):
    application = create_app(Settings(_env_file=None, postgres_password=""))

    def unavailable():
        raise DatabaseUnavailableError("PostgreSQL недоступен.")

    monkeypatch.setattr(application.state.database, "check", unavailable)
    with TestClient(application) as client:
        response = client.get("/health/db")
        assert response.status_code == 503
        assert response.json() == {
            "status": "error", "database": "postgresql", "detail": "PostgreSQL недоступен."
        }
        assert client.get("/health").json() == {"status": "ok", "service": "nutriai-api"}
