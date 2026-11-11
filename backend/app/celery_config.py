"""Shared Celery configuration for the worker and the smoke-check producer."""

import ssl

from celery import Celery

from app.config import Settings
from app.redis_connection import validate_redis_url


def create_celery(settings: Settings | None = None) -> Celery:
    settings = settings if settings is not None else Settings()
    broker = settings.celery_broker_url.get_secret_value()
    backend = settings.celery_result_backend.get_secret_value()
    validate_redis_url(broker, "CELERY_BROKER_URL")
    validate_redis_url(backend, "CELERY_RESULT_BACKEND")

    application = Celery(
        "nutriai",
        broker=broker,
        backend=backend,
        include=["app.tasks", "app.analysis_tasks"],
    )
    application.conf.update(
        task_default_queue="nutriai",
        task_serializer="json",
        result_serializer="json",
        accept_content=["json"],
        result_accept_content=["json"],
        task_always_eager=False,
        task_ignore_result=False,
        result_expires=3600,
        task_publish_retry=False,
        broker_connection_retry_on_startup=True,
        broker_connection_max_retries=10,
        broker_connection_timeout=settings.redis_connect_timeout,
        broker_transport_options={
            "socket_connect_timeout": settings.redis_connect_timeout,
            "socket_timeout": settings.redis_socket_timeout,
            "max_retries": 0,
        },
        redis_socket_connect_timeout=settings.redis_connect_timeout,
        redis_socket_timeout=settings.redis_socket_timeout,
        redis_retry_on_timeout=False,
        result_backend_transport_options={"retry_policy": {"max_retries": 0}},
        worker_prefetch_multiplier=1,
        timezone="UTC",
        enable_utc=True,
    )
    if broker.startswith("rediss://"):
        application.conf.broker_use_ssl = {"ssl_cert_reqs": ssl.CERT_REQUIRED}
    if backend.startswith("rediss://"):
        application.conf.redis_backend_use_ssl = {"ssl_cert_reqs": ssl.CERT_REQUIRED}
    return application
