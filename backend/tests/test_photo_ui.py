from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
from app.config import Settings
from app.dependencies import get_current_user, get_db
from app.main import create_app


def test_analysis_config_is_private_and_does_not_expose_provider_credentials():
    settings = Settings(
        _env_file=None,
        ai_api_key="private-key",
        ai_model="private-model",
        max_upload_mb=7,
    )
    application = create_app(settings)
    with TestClient(application) as client:
        assert client.get("/ai/config").status_code == 401
    application.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=1)
    with TestClient(application) as client:
        response = client.get("/ai/config")
        assert response.json() == {
            "enabled": True,
            "max_files": 5,
            "max_bytes": 7 * 1024 * 1024,
            "formats": ["image/jpeg", "image/png", "image/webp"],
        }
        assert (
            "private-key" not in response.text and "private-model" not in response.text
        )


def test_empty_day_job_history_does_not_create_a_record():
    application = create_app(Settings(_env_file=None))

    class Empty:
        def filter(self, *args):
            return self

        def first(self):
            return None

    application.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=1)
    application.dependency_overrides[get_db] = lambda: SimpleNamespace(
        query=lambda *args: Empty()
    )
    with TestClient(application) as client:
        assert client.get("/daily-records/2020-01-01/analysis-jobs").json() == {
            "date": "2020-01-01",
            "jobs": [],
        }


def test_partial_file_is_removed_on_storage_failure(tmp_path, monkeypatch):
    from pathlib import Path
    from app.media import save_image

    original = Path.write_bytes

    def partial_then_fail(path, content):
        original(path, b"partial")
        raise OSError("private storage detail")

    monkeypatch.setattr(Path, "write_bytes", partial_then_fail)
    with pytest.raises(OSError):
        save_image(b"image", ".png", SimpleNamespace(media_root=tmp_path))
    assert list(tmp_path.iterdir()) == []
