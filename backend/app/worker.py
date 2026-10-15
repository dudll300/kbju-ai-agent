"""Celery entry point: python -m celery -A app.worker:celery_app worker."""

from app.celery_config import create_celery


celery_app = create_celery()
