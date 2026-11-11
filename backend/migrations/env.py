"""Use the same PostgreSQL settings as the API and worker."""

from alembic import context
from sqlalchemy import create_engine
from app.config import Settings
from app.models import Base


def run():
    settings = Settings()
    if not settings.postgres_password.get_secret_value():
        raise RuntimeError("POSTGRES_PASSWORD is required for migrations")
    engine = create_engine(settings.database_url, hide_parameters=True)
    try:
        with engine.connect() as connection:
            context.configure(
                connection=connection, target_metadata=Base.metadata, compare_type=True
            )
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


run()
