import io
from unittest.mock import Mock

import pytest

from app import check_readiness, check_worker_ready
from app.redis_connection import RedisUnavailableError


def test_backend_readiness_checks_http_database_and_redis(monkeypatch):
    response = io.BytesIO(b'{"status":"ok","database":"postgresql"}')
    response.status = 200
    open_url = Mock(return_value=response)
    redis_connection = Mock()
    monkeypatch.setattr(check_readiness, "urlopen", open_url)
    monkeypatch.setattr(check_readiness, "RedisConnection", lambda settings: redis_connection)
    assert check_readiness.main() == 0
    open_url.assert_called_once_with("http://127.0.0.1:8000/health/db", timeout=8)
    redis_connection.check.assert_called_once_with()
    redis_connection.close.assert_called_once_with()


@pytest.mark.parametrize("status,body", [(503, b'{}'), (200, b'{"status":"error"}'), (200, b'not json')])
def test_backend_readiness_rejects_failed_database_response(monkeypatch, status, body):
    response = io.BytesIO(body)
    response.status = status
    monkeypatch.setattr(check_readiness, "urlopen", lambda *a, **kw: response)
    assert check_readiness.main() == 1


def test_backend_readiness_handles_http_failure_without_secrets(monkeypatch, capsys):
    monkeypatch.setattr(check_readiness, "urlopen", Mock(side_effect=OSError("secret password")))
    assert check_readiness.main() == 1
    assert "secret" not in capsys.readouterr().err


def test_backend_readiness_fails_when_redis_is_unavailable_and_closes(monkeypatch, capsys):
    response = io.BytesIO(b'{"status":"ok","database":"postgresql"}')
    response.status = 200
    redis_connection = Mock()
    redis_connection.check.side_effect = RedisUnavailableError("secret password")
    monkeypatch.setattr(check_readiness, "urlopen", lambda *a, **kw: response)
    monkeypatch.setattr(check_readiness, "RedisConnection", lambda settings: redis_connection)
    assert check_readiness.main() == 1
    redis_connection.close.assert_called_once_with()
    assert "secret" not in capsys.readouterr().err


@pytest.mark.parametrize("replies,expected", [
    ([{"nutriai@test-container": {"ok": "pong"}}], 0),
    ([], 1),
    ([{"nutriai@other-container": {"ok": "pong"}}], 1),
    ([{"nutriai@test-container": {"error": "failed"}}], 1),
])
def test_worker_readiness_requires_this_containers_reply(monkeypatch, replies, expected):
    application = Mock()
    application.control.ping.return_value = replies
    monkeypatch.setattr(check_worker_ready, "create_celery", lambda: application)
    monkeypatch.setattr(check_worker_ready.socket, "gethostname", lambda: "test-container")
    assert check_worker_ready.main() == expected
    application.control.ping.assert_called_once_with(destination=["nutriai@test-container"], timeout=3)
    application.close.assert_called_once_with()


def test_worker_readiness_handles_broker_failure_without_secrets(monkeypatch, capsys):
    application = Mock()
    application.control.ping.side_effect = OSError("secret password")
    monkeypatch.setattr(check_worker_ready, "create_celery", lambda: application)
    assert check_worker_ready.main() == 1
    application.close.assert_called_once_with()
    assert "secret" not in capsys.readouterr().err
