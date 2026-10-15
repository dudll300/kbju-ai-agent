"""Run with python -m app.check_redis from backend/."""

import sys

from pydantic import ValidationError
from pydantic_settings import SettingsError

from app.config import Settings
from app.redis_connection import RedisConnection, RedisConfigurationError, RedisUnavailableError


def main() -> int:
    connection = None
    try:
        connection = RedisConnection(Settings())
        connection.check()
        print("Redis доступен: PING = PONG.")
        return 0
    except (ValidationError, SettingsError):
        print("Некорректные настройки backend. Проверьте переменные окружения и .env.", file=sys.stderr)
        return 1
    except (RedisConfigurationError, RedisUnavailableError) as error:
        print(str(error), file=sys.stderr)
        return 1
    finally:
        if connection is not None:
            connection.close()


if __name__ == "__main__":
    raise SystemExit(main())
