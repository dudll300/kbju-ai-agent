"""Run with python -m app.check_database from backend/."""

import sys

from pydantic import ValidationError
from pydantic_settings import SettingsError

from app.config import Settings
from app.database import Database, DatabaseConfigurationError, DatabaseUnavailableError


def main() -> int:
    try:
        settings = Settings()
    except (ValidationError, SettingsError):
        print("Некорректные настройки backend. Проверьте переменные окружения и .env.", file=sys.stderr)
        return 1

    database = Database(settings)
    try:
        database.check()
        print("PostgreSQL доступен: SELECT 1 = 1.")
        return 0
    except (DatabaseConfigurationError, DatabaseUnavailableError) as error:
        print(str(error), file=sys.stderr)
        return 1
    finally:
        database.close()


if __name__ == "__main__":
    raise SystemExit(main())
