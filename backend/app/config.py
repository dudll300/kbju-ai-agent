"""Backend settings shared by local runs and containers."""

from pathlib import Path

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPOSITORY_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5173"])
    postgres_host: str = Field(default="localhost", min_length=1)
    postgres_port: int = Field(default=5432, ge=1, le=65535)
    postgres_db: str = Field(default="nutriai", min_length=1)
    postgres_user: str = Field(default="nutriai", min_length=1)
    postgres_password: SecretStr = SecretStr("")
    postgres_connect_timeout: int = Field(default=3, ge=1, le=30)
    redis_url: SecretStr = SecretStr("redis://localhost:6379/0")
    redis_connect_timeout: float = Field(default=3, gt=0, le=30)
    redis_socket_timeout: float = Field(default=3, gt=0, le=30)
    celery_broker_url: SecretStr = SecretStr("redis://localhost:6379/0")
    celery_result_backend: SecretStr = SecretStr("redis://localhost:6379/1")

    @property
    def database_url(self) -> URL:
        return URL.create(
            "postgresql+psycopg",
            username=self.postgres_user,
            password=self.postgres_password.get_secret_value(),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        )

    # Domain settings shared by API and worker. Empty secrets disable the feature.
    secret_key: SecretStr = Field(default=SecretStr(""), repr=False)
    access_token_expire_minutes: int = Field(default=60, ge=1, le=10080)
    app_timezone: str = "Asia/Yekaterinburg"
    media_root: Path = Path("/tmp/nutriai-media")
    max_upload_mb: int = Field(default=10, ge=1, le=50)
    ai_api_key: SecretStr = SecretStr("")
    ai_base_url: str = "https://openrouter.ai/api/v1"
    ai_model: str = ""
    ai_timeout_seconds: float = Field(default=12, gt=0, le=120)
    ai_max_tokens: int = Field(default=3000, ge=100, le=16000)
    oidc_issuer: str = ""
    oidc_client_id: str = ""
    oidc_client_secret: SecretStr = Field(default=SecretStr(""), repr=False)
    oidc_redirect_uri: str = "http://localhost:8000/auth/external/callback"

    @field_validator("app_timezone")
    @classmethod
    def valid_timezone(cls, value):
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("APP_TIMEZONE must be an IANA timezone") from None
        return value
