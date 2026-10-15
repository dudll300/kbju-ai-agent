"""PostgreSQL connection and a read-only readiness check."""

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import SQLAlchemyError

from app.config import Settings


class DatabaseConfigurationError(RuntimeError):
    pass


class DatabaseUnavailableError(RuntimeError):
    pass


class Database:
    def __init__(self, settings: Settings):
        # Constructing an engine does not connect to the database.
        self.engine: Engine | None = None
        if settings.postgres_password.get_secret_value():
            self.engine = create_engine(
                settings.database_url,
                pool_pre_ping=True,
                pool_timeout=settings.postgres_connect_timeout,
                connect_args={
                    "connect_timeout": settings.postgres_connect_timeout,
                    "options": "-c statement_timeout=5000",
                },
                hide_parameters=True,
            )

    def check(self) -> None:
        if self.engine is None:
            raise DatabaseConfigurationError(
                "Не задан POSTGRES_PASSWORD. Укажите пароль в окружении backend."
            )
        try:
            with self.engine.connect() as connection:
                value = connection.execute(text("SELECT 1")).scalar_one()
        except SQLAlchemyError:
            # Driver exceptions can include connection credentials and URLs.
            raise DatabaseUnavailableError(
                "PostgreSQL недоступен. Проверьте адрес, порт, реквизиты и готовность сервера."
            ) from None
        if value != 1:
            raise DatabaseUnavailableError("PostgreSQL вернул неожиданный результат проверки.")

    def close(self) -> None:
        if self.engine is not None:
            self.engine.dispose()
