import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from pydantic_settings import SettingsError

from app.config import REPOSITORY_ROOT, Settings
from app.main import create_app


def test_environment_overrides_dotenv_and_configures_cors(monkeypatch, tmp_path):
    env_file = tmp_path / ".env"
    env_file.write_text('CORS_ORIGINS=["https://file.example"]\n', encoding="utf-8")
    monkeypatch.setenv("CORS_ORIGINS", '["https://env.example"]')

    settings = Settings(_env_file=env_file)
    assert settings.cors_origins == ["https://env.example"]
    with TestClient(create_app(settings)) as client:
        response = client.get("/health", headers={"Origin": "https://env.example"})
        assert response.headers["access-control-allow-origin"] == "https://env.example"
        response = client.get("/health", headers={"Origin": "https://file.example"})
        assert "access-control-allow-origin" not in response.headers


def test_dotenv_reads_json_and_ignores_other_service_settings(monkeypatch, tmp_path):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    env_file = tmp_path / ".env"
    env_file.write_text(
        'CORS_ORIGINS=["https://client.example"]\nPOSTGRES_DB=nutriai\n',
        encoding="utf-8",
    )

    assert Settings(_env_file=env_file).cors_origins == ["https://client.example"]


def test_example_environment_can_be_loaded(monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)

    settings = Settings(_env_file=REPOSITORY_ROOT / ".env.example")

    assert settings.cors_origins == ["http://localhost:5173"]


@pytest.mark.parametrize("value", ["not-json", '"https://client.example"', "[1]"])
def test_invalid_cors_setting_fails_instead_of_silently_using_defaults(monkeypatch, value):
    monkeypatch.setenv("CORS_ORIGINS", value)

    with pytest.raises((SettingsError, ValidationError)):
        Settings(_env_file=None)
