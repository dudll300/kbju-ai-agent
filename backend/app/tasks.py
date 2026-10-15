"""Harmless skeleton tasks; no external AI or user data involved."""

from celery import shared_task


@shared_task(name="nutriai.add")
def add(left: int, right: int) -> int:
    return left + right
