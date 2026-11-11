"""Pure nutrition helpers and response formatting shared by API and worker."""

from datetime import date as date_type, datetime, time
from typing import Optional
from fastapi import HTTPException
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from app.models import DailyRecord, Meal, Goal
from app.config import Settings
from zoneinfo import ZoneInfo


def today_local():
    return datetime.now(ZoneInfo(Settings().app_timezone)).date()


def local_midnight(value):
    return datetime.combine(value, time.min)


ACTIVITY_FACTORS = {
    "sedentary": 1.2,
    "light": 1.375,
    "moderate": 1.55,
    "active": 1.725,
    "very_active": 1.9,
}
MEAL_TYPES = {"breakfast", "lunch", "dinner", "snack"}


def get_active_goal(db: Session, user_id: int) -> Optional[Goal]:
    return (
        db.query(Goal)
        .filter(Goal.user_id == user_id, Goal.is_active == True)  # noqa: E712
        .first()
    )


def parse_date(value: str) -> date_type:
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(
            status_code=400, detail="Неверный формат даты. Используйте YYYY-MM-DD"
        )


def ensure_not_future(value: date_type) -> None:
    if value > today_local():
        raise HTTPException(
            status_code=400, detail="Нельзя вносить данные за будущую дату"
        )


def get_record(
    db: Session, user_id: int, entry_date: date_type
) -> Optional[DailyRecord]:
    return (
        db.query(DailyRecord)
        .filter(
            DailyRecord.user_id == user_id,
            DailyRecord.date == local_midnight(entry_date),
        )
        .first()
    )


def get_or_create_record(
    db: Session, user_id: int, entry_date: date_type
) -> DailyRecord:
    record = get_record(db, user_id, entry_date)
    if record is not None:
        return record

    record = DailyRecord(user_id=user_id, date=local_midnight(entry_date))
    db.add(record)
    try:
        db.commit()
    except IntegrityError:
        # Параллельный запрос успел создать запись — используем её.
        db.rollback()
        record = get_record(db, user_id, entry_date)
        if record is None:
            raise
    else:
        db.refresh(record)
    return record


def totals_for_record(record: Optional[DailyRecord]) -> dict:
    meals = record.meals if record else []
    return {
        "calories": round(sum(m.calories or 0 for m in meals), 1),
        "protein": round(sum(m.protein or 0 for m in meals), 1),
        "fat": round(sum(m.fat or 0 for m in meals), 1),
        "carbs": round(sum(m.carbs or 0 for m in meals), 1),
    }


def balance_for(norm: Optional[dict], totals: dict) -> Optional[dict]:
    if norm is None:
        return None
    return {
        key: round(norm[key] - totals[key], 1)
        for key in ("calories", "protein", "fat", "carbs")
    }


def meal_to_dict(meal: Meal) -> dict:
    return {
        "id": meal.id,
        "dish_name": meal.dish_name,
        "meal_type": meal.meal_type,
        "weight_g": meal.weight_g,
        "calories": meal.calories,
        "protein": meal.protein,
        "fat": meal.fat,
        "carbs": meal.carbs,
        "is_manual": meal.is_manual,
        "photo_url": meal.photo_url,
    }


def build_recommendation_context(
    entry_date, record, totals, norm, balance, profile, goal
) -> dict:
    return {
        "date": entry_date.isoformat(),
        "goal": goal.goal_type if goal else None,
        "profile": {
            "age": profile.age if profile else None,
            "height_cm": profile.height_cm if profile else None,
            "weight_kg": profile.weight_kg if profile else None,
            "lifestyle": profile.lifestyle if profile else None,
        },
        "norm": norm,
        "consumed": totals,
        "balance": balance,
        "steps": record.steps if record else None,
        "pulse": {
            "avg": record.pulse_avg if record else None,
            "min": record.pulse_min if record else None,
            "max": record.pulse_max if record else None,
        },
        "wellbeing": record.wellbeing if record else None,
        "meals": [
            {
                "dish_name": meal.dish_name,
                "meal_type": meal.meal_type,
                "weight_g": meal.weight_g,
                "calories": meal.calories,
                "protein": meal.protein,
                "fat": meal.fat,
                "carbs": meal.carbs,
            }
            for meal in (record.meals if record else [])
        ][:50],
    }


def calculate_daily_norm(profile, goal, record=None):
    """Estimated baseline, not a medical prescription.

    Sex is not required by the project: use the midpoint of the two sex-specific
    Mifflin corrections (-78). Daily steps, when supplied, select activity level;
    otherwise use the user's lifestyle. Keep this explicit in the API response.
    """
    if not profile or any(
        getattr(profile, key) is None
        for key in ("age", "height_cm", "weight_kg", "lifestyle")
    ):
        return None
    activity = ACTIVITY_FACTORS.get(profile.lifestyle, 1.2)
    if record is not None and record.steps is not None:
        steps = record.steps
        activity = (
            1.2
            if steps < 5000
            else 1.375
            if steps < 7500
            else 1.55
            if steps < 10000
            else 1.725
            if steps < 12500
            else 1.9
        )
    calories = (
        10 * profile.weight_kg + 6.25 * profile.height_cm - 5 * profile.age - 78
    ) * activity
    if goal and goal.goal_type == "lose_weight":
        calories *= 0.8
    elif goal and goal.goal_type == "gain_muscle":
        calories *= 1.15
    calories = max(calories, 0)
    protein = min(profile.weight_kg * 2, calories * 0.4 / 4)
    fat = calories * 0.25 / 9
    carbs = max(0, (calories - protein * 4 - fat * 9) / 4)
    return {
        **{
            key: round(value, 1)
            for key, value in dict(
                calories=calories, protein=protein, fat=fat, carbs=carbs
            ).items()
        },
        "estimated": True,
        "method": "mifflin_midpoint_steps_v1",
    }
