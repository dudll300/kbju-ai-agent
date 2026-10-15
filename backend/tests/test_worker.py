from unittest.mock import Mock

import pytest
from celery.contrib.testing.worker import start_worker
from celery.exceptions import TimeoutError

from app import check_worker
from app.celery_config import create_celery
from app.config import Settings
from app.redis_connection import RedisConfigurationError


def test_celery_reads_urls_from_dotenv_with_environment_priority(monkeypatch, tmp_path):
    path = tmp_path / ".env"
    path.write_text("CELERY_BROKER_URL=redis://redis:6379/0\n"
                    "CELERY_RESULT_BACKEND=redis://redis:6379/1\n", encoding="utf-8")
    monkeypatch.delenv("CELERY_BROKER_URL", raising=False)
    monkeypatch.setenv("CELERY_RESULT_BACKEND", "redis://localhost:6380/2")
    settings = Settings(_env_file=path)
    application = create_celery(settings)
    try:
        assert application.conf.broker_url == "redis://redis:6379/0"
        assert application.conf.result_backend == "redis://localhost:6380/2"
        assert application.conf.task_always_eager is False
    finally:
        application.close()


@pytest.mark.parametrize("field", ["celery_broker_url", "celery_result_backend"])
def test_bad_celery_url_is_rejected_without_its_credentials(field):
    settings = Settings(_env_file=None, **{field: "http://private-user:secret@host/0"})
    with pytest.raises(RedisConfigurationError) as error:
        create_celery(settings)
    assert "secret" not in str(error.value)
    assert "secret" not in repr(settings)


def test_queue_needs_a_worker_and_returns_serialized_result():
    application = create_celery(Settings(_env_file=None))
    # This test exercises real Celery dispatch in a worker thread, not real Redis.
    application.conf.update(broker_url="memory://", result_backend="cache+memory://")
    application.loader.import_default_modules()
    try:
        result = application.send_task("nutriai.add", args=[2, 3])
        assert result.ready() is False
        with pytest.raises(TimeoutError):
            result.get(timeout=0.1, interval=0.01)
        with start_worker(application, pool="solo", concurrency=1,
                          perform_ping_check=False, shutdown_timeout=5):
            assert result.get(timeout=5, interval=0.05) == 5
            assert result.successful()
    finally:
        application.close()


@pytest.mark.parametrize("value,code", [(5, 0), (4, 1), ("5", 1), (True, 1)])
def test_cli_checks_expected_result_and_closes_app(monkeypatch, capsys, value, code):
    application = Mock()
    application.send_task.return_value.id = "example-task-id"
    application.send_task.return_value.get.return_value = value
    monkeypatch.setattr(check_worker, "create_celery", lambda: application)
    assert check_worker.main(["--timeout", "2"]) == code
    application.send_task.assert_called_once_with("nutriai.add", args=[2, 3], expires=60)
    application.send_task.return_value.get.assert_called_once_with(timeout=2)
    application.close.assert_called_once_with()
    output = capsys.readouterr()
    assert "example-task-id" in output.out
    assert ("2 + 3 = 5" in output.out) == (code == 0)


@pytest.mark.parametrize("error,location", [
    (TimeoutError("private details"), "get"),
    (RuntimeError("secret password"), "get"),
    (OSError("secret password"), "send"),
])
def test_cli_failures_return_one_without_secrets(monkeypatch, capsys, error, location):
    application = Mock()
    application.send_task.return_value.id = "example-task-id"
    if location == "get":
        application.send_task.return_value.get.side_effect = error
    else:
        application.send_task.side_effect = error
    monkeypatch.setattr(check_worker, "create_celery", lambda: application)
    assert check_worker.main([]) == 1
    application.close.assert_called_once_with()
    output = capsys.readouterr()
    assert str(error) not in output.err
    assert "2 + 3 = 5" not in output.out


def test_cli_invalid_configuration_returns_one(monkeypatch, capsys):
    monkeypatch.setenv("CELERY_BROKER_URL", "http://secret-host/password")
    assert check_worker.main([]) == 1
    assert "secret-host" not in capsys.readouterr().err


@pytest.mark.parametrize("value", ["0", "121", "nan"])
def test_cli_rejects_invalid_timeout(value):
    with pytest.raises(SystemExit) as error:
        check_worker.main(["--timeout", value])
    assert error.value.code == 2
