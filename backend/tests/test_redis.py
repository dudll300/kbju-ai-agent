from unittest.mock import Mock

import pytest
from pydantic import ValidationError
from redis.exceptions import AuthenticationError, ConnectionError, ResponseError, TimeoutError

from app import check_redis
from app.config import Settings
from app.redis_connection import RedisConnection, RedisConfigurationError, RedisUnavailableError


def test_redis_reads_dotenv_with_environment_priority(monkeypatch, tmp_path):
    path = tmp_path / ".env"
    path.write_text("REDIS_URL=redis://redis:6379/0\nREDIS_SOCKET_TIMEOUT=2\n", encoding="utf-8")
    monkeypatch.delenv("REDIS_URL", raising=False)
    monkeypatch.setenv("REDIS_SOCKET_TIMEOUT", "0.5")
    settings = Settings(_env_file=path)
    assert settings.redis_url.get_secret_value() == "redis://redis:6379/0"
    assert settings.redis_socket_timeout == 0.5


def test_redis_url_preserves_credentials_and_limits_waits_without_connecting():
    url = "rediss://user:example%40%2F%3F%23@redis:6380/1"
    settings = Settings(_env_file=None, redis_url=url, redis_connect_timeout=1, redis_socket_timeout=2)
    connection = RedisConnection(settings)
    try:
        options = connection.client.connection_pool.connection_kwargs
        assert options["host"] == "redis"
        assert options["port"] == 6380
        assert options["db"] == 1
        assert options["password"] == "example@/?#"
        assert options["socket_connect_timeout"] == 1
        assert options["socket_timeout"] == 2
        assert options["retry"].get_retries() == 0
        assert "example" not in repr(settings)
    finally:
        connection.close()


@pytest.mark.parametrize("url", [
    "", "http://localhost:6379/0", "redis:///0", "redis://localhost:invalid/0",
    "redis://localhost:0/0", "redis://localhost:65536/0", "redis://localhost/-1",
    "redis://localhost/not-a-db", "redis://localhost/0/1", "redis://localhost/０",
    "redis://localhost/0?socket_timeout=0", "redis://localhost/0#fragment",
])
def test_bad_url_has_sanitized_configuration_error(url):
    with pytest.raises(RedisConfigurationError, match="REDIS_URL") as error:
        RedisConnection(Settings(_env_file=None, redis_url=url))
    assert error.value.__suppress_context__ is True


@pytest.mark.parametrize("values", [
    {"redis_connect_timeout": 0}, {"redis_connect_timeout": 31},
    {"redis_socket_timeout": -1}, {"redis_socket_timeout": 31},
])
def test_bad_timeouts_are_rejected(values):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **values)


@pytest.mark.parametrize("driver_error", [ConnectionError, TimeoutError, AuthenticationError, ResponseError])
def test_ping_failure_does_not_leak_credentials(monkeypatch, driver_error):
    connection = RedisConnection(Settings(_env_file=None))
    monkeypatch.setattr(connection.client, "ping", Mock(side_effect=driver_error("secret-url-password")))
    try:
        with pytest.raises(RedisUnavailableError, match="Redis недоступен") as error:
            connection.check()
        assert "secret-url-password" not in str(error.value)
        assert error.value.__suppress_context__ is True
    finally:
        connection.close()


@pytest.mark.parametrize("response,expected_code", [(True, 0), (False, 1)])
def test_cli_handles_ping_result_and_closes_pool(monkeypatch, capsys, response, expected_code):
    connection = RedisConnection(Settings(_env_file=None))
    monkeypatch.setattr(connection.client, "ping", Mock(return_value=response))
    closed = Mock()
    monkeypatch.setattr(connection.client.connection_pool, "disconnect", closed)
    monkeypatch.setattr(check_redis, "RedisConnection", lambda settings: connection)
    assert check_redis.main() == expected_code
    closed.assert_called_once_with()
    output = capsys.readouterr()
    assert ("PONG" in output.out) == (expected_code == 0)


def test_cli_unavailable_returns_one_and_closes_pool(monkeypatch, capsys):
    connection = RedisConnection(Settings(_env_file=None))
    monkeypatch.setattr(connection.client, "ping", Mock(side_effect=ConnectionError("secret")))
    closed = Mock()
    monkeypatch.setattr(connection.client.connection_pool, "disconnect", closed)
    monkeypatch.setattr(check_redis, "RedisConnection", lambda settings: connection)
    assert check_redis.main() == 1
    closed.assert_called_once_with()
    assert "secret" not in capsys.readouterr().err


@pytest.mark.parametrize("name,value", [("REDIS_URL", "http://secret-host/password"), ("REDIS_SOCKET_TIMEOUT", "invalid")])
def test_cli_rejects_invalid_environment_without_traceback(monkeypatch, capsys, name, value):
    monkeypatch.setenv(name, value)
    assert check_redis.main() == 1
    output = capsys.readouterr()
    assert output.out == ""
    assert "Некорректн" in output.err
    assert value not in output.err
