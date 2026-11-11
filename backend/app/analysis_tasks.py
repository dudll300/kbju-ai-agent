"""Durable, idempotent background AI jobs. Redis carries only the job ID."""

import hashlib
import json
from celery import shared_task
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from app.config import Settings
from app.models import AnalysisJob, DailyRecord, User, Meal, Recommendation, now_utc
from app.nutrition import (
    calculate_daily_norm,
    totals_for_record,
    balance_for,
    get_active_goal,
    build_recommendation_context,
)
from app import ai


def process_job(job_id, settings=None):
    settings = settings or Settings()
    engine = create_engine(
        settings.database_url, pool_pre_ping=True, hide_parameters=True
    )
    # Session-level advisory lock survives transaction commits and is released on
    # connection loss: duplicate deliveries cannot insert the same results twice.
    lock_id = int.from_bytes(hashlib.sha256(job_id.encode()).digest()[:8], signed=True)
    try:
        with engine.connect() as lock:
            if not lock.execute(
                text("SELECT pg_try_advisory_lock(:key)"), {"key": lock_id}
            ).scalar():
                return
            lock.commit()
            try:
                _process_locked(job_id, settings, engine)
            finally:
                lock.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": lock_id})
                lock.commit()
    finally:
        engine.dispose()


def _process_locked(job_id, settings, engine):
    with Session(engine, expire_on_commit=False) as db:
        job = db.get(AnalysisJob, job_id)
        if job is None or job.status in ("succeeded", "failed"):
            return
        job.status = "running"
        db.commit()
        try:
            snapshot = now_utc()
            record = db.get(DailyRecord, job.daily_record_id)
            user = db.get(User, job.user_id)
            totals = totals_for_record(record)
            goal = get_active_goal(db, user.id)
            norm = calculate_daily_norm(user.profile, goal, record)
            context = build_recommendation_context(
                record.date.date(),
                record,
                totals,
                norm,
                balance_for(norm, totals),
                user.profile,
                goal,
            )
            # Advice retains the input timestamp: concurrent edits make it stale.
            paths = [settings.media_root / photo.path for photo in job.photos]
            kind = job.kind
            db.commit()
            fallback = False
            if kind == "photos":
                items, raw = ai.analyze_photos(paths, context, settings)
            else:
                try:
                    result = ai.generate_recommendations(context, settings)
                except ai.AIServiceError:
                    result = ai._fallback_recommendation(context)
                    fallback = True
            # Parent lock coordinates deletes with save; re-read after remote call.
            record = (
                db.query(DailyRecord)
                .filter(DailyRecord.id == job.daily_record_id)
                .with_for_update()
                .first()
            )
            db.expire_all()
            job = db.get(AnalysisJob, job_id)
            if record is None or job is None:
                db.rollback()
                return
            if kind == "photos":
                for item in items:
                    db.add(
                        Meal(
                            daily_record_id=record.id,
                            dish_name=item["dish"],
                            meal_type=job.meal_type,
                            weight_g=item["weight_g"],
                            calories=item["calories"],
                            protein=item["protein"],
                            fat=item["fat"],
                            carbs=item["carbs"],
                            is_manual=False,
                            photo_url="/photos/" + job.photos[0].id,
                            ai_raw_response=raw,
                        )
                    )
                record.updated_at = now_utc()
            else:
                db.add(
                    Recommendation(
                        user_id=job.user_id,
                        daily_record_id=record.id,
                        date=record.date,
                        content=json.dumps(result["content"], ensure_ascii=False),
                        is_fallback=fallback,
                        model_name=result.get("model_name"),
                        raw_response=result.get("raw_response"),
                        created_at=snapshot,
                    )
                )
            job.status = "succeeded"
            job.error = None
            job.finished_at = now_utc()
            db.commit()
        except Exception:
            db.rollback()
            job = db.get(AnalysisJob, job_id)
            if job is not None:
                job.status = "failed"
                job.error = (
                    "Анализ не выполнен. Повторите запрос или внесите блюдо вручную."
                )
                job.finished_at = now_utc()
                db.commit()


@shared_task(name="nutriai.analyze", acks_late=True, reject_on_worker_lost=True)
def analyze(job_id):
    process_job(job_id)
