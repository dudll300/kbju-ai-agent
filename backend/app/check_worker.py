"""Publish a task and verify its result: python -m app.check_worker."""

import argparse
import sys

from celery.exceptions import TimeoutError
from pydantic import ValidationError
from pydantic_settings import SettingsError

from app.celery_config import create_celery
from app.redis_connection import RedisConfigurationError


def timeout_seconds(value: str) -> int:
    seconds = int(value)
    if not 1 <= seconds <= 120:
        raise argparse.ArgumentTypeError("timeout должен быть от 1 до 120 секунд")
    return seconds


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Отправить 2 + 3 в Celery и дождаться результата 5.")
    parser.add_argument("--timeout", type=timeout_seconds, default=15)
    arguments = parser.parse_args(argv)
    application = None
    try:
        application = create_celery()
        result = application.send_task("nutriai.add", args=[2, 3], expires=60)
        print(f"Задача отправлена: {result.id}", flush=True)
        value = result.get(timeout=arguments.timeout)
        if type(value) is not int or value != 5:
            print("Worker вернул неожиданный результат: ожидалось число 5.", file=sys.stderr)
            return 1
        print("Celery: 2 + 3 = 5. Результат получен из очереди.")
        return 0
    except (ValidationError, SettingsError, RedisConfigurationError):
        print("Некорректные настройки Celery. Проверьте CELERY_BROKER_URL, "
              "CELERY_RESULT_BACKEND и тайм-ауты Redis.", file=sys.stderr)
        return 1
    except TimeoutError:
        print("Не дождались результата. Проверьте worker и очередь nutriai. "
              "Задача могла остаться в очереди или продолжать выполняться.", file=sys.stderr)
        return 1
    except Exception:
        # Driver exceptions and remote task failures can contain connection secrets.
        print("Не удалось отправить задачу или получить результат. "
              "Проверьте Redis, worker и настройки Celery.", file=sys.stderr)
        return 1
    finally:
        if application is not None:
            application.close()


if __name__ == "__main__":
    raise SystemExit(main())
