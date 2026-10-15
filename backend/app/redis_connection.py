"""Redis connectivity check, independent of the API liveness probe."""

from urllib.parse import urlsplit

from redis import Redis
from redis.backoff import NoBackoff
from redis.exceptions import RedisError
from redis.retry import Retry

from app.config import Settings


class RedisConfigurationError(RuntimeError):
    pass


class RedisUnavailableError(RuntimeError):
    pass


def validate_redis_url(url: str, setting_name: str = "REDIS_URL") -> None:
    try:
        parsed = urlsplit(url)
        # URL query options override driver kwargs. Keep timeouts under our control.
        if (
            parsed.scheme not in {"redis", "rediss"}
            or not parsed.hostname
            or parsed.query
            or parsed.fragment
            or (parsed.port is not None and not 1 <= parsed.port <= 65535)
            or (parsed.path not in {"", "/"} and not parsed.path[1:].isascii())
            or (parsed.path not in {"", "/"} and not parsed.path[1:].isdigit())
        ):
            raise ValueError
    except (ValueError, TypeError):
        raise RedisConfigurationError(
            f"Некорректный {setting_name}. Используйте redis://host:port/db или "
            "rediss://host:port/db без query-параметров и фрагмента."
        ) from None


class RedisConnection:
    def __init__(self, settings: Settings):
        url = settings.redis_url.get_secret_value()
        validate_redis_url(url)
        self.client = Redis.from_url(
            url,
            socket_connect_timeout=settings.redis_connect_timeout,
            socket_timeout=settings.redis_socket_timeout,
            retry=Retry(NoBackoff(), 0),
            decode_responses=True,
        )

    def check(self) -> None:
        try:
            if self.client.ping() is not True:
                raise RedisUnavailableError("Redis не подтвердил PING.")
        except RedisError:
            raise RedisUnavailableError(
                "Redis недоступен. Проверьте запуск сервера, REDIS_URL и доступ к сети."
            ) from None

    def close(self) -> None:
        self.client.close()
