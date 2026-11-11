"""Boundary rules, provider output and authentication regression checks."""

import json
from types import SimpleNamespace
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from app import ai
from app.config import Settings
from app.schemas import ProfileUpdate, DailyRecordCreate, MealManualUpdate
from app.nutrition import calculate_daily_norm
from app.security import create_access_token, decode_access_token


@pytest.mark.parametrize(
    "field,value",
    [
        ("age", 0),
        ("age", 121),
        ("age", 21.5),
        ("height_cm", 49.9),
        ("height_cm", 250.1),
        ("weight_kg", 19.9),
        ("weight_kg", 300.1),
    ],
)
def test_profile_rejects_out_of_github_bounds(field, value):
    with pytest.raises(ValidationError):
        ProfileUpdate(**{field: value})


def test_zero_steps_allowed_negative_steps_rejected():
    assert DailyRecordCreate(date="2026-01-01", steps=0).steps == 0
    with pytest.raises(ValidationError):
        DailyRecordCreate(date="2026-01-01", steps=-1)


@pytest.mark.parametrize("value", [float("nan"), float("inf"), float("-inf")])
def test_nonfinite_manual_values_rejected(value):
    with pytest.raises(ValidationError):
        MealManualUpdate(calories=value)


def test_activity_and_goal_change_norm_without_negative_macros():
    profile = SimpleNamespace(age=25, height_cm=180, weight_kg=80, lifestyle="moderate")
    sedentary = calculate_daily_norm(profile, None, SimpleNamespace(steps=0))
    active = calculate_daily_norm(profile, None, SimpleNamespace(steps=10000))
    lose = calculate_daily_norm(
        profile, SimpleNamespace(goal_type="lose_weight"), SimpleNamespace(steps=0)
    )
    assert lose["calories"] < sedentary["calories"] < active["calories"]
    assert sedentary["estimated"] is True
    assert (
        calculate_daily_norm(
            SimpleNamespace(age=120, height_cm=50, weight_kg=20, lifestyle="sedentary"),
            None,
        )["carbs"]
        >= 0
    )


def test_access_token_is_bound_to_signing_key_and_purpose():
    settings = Settings(_env_file=None, secret_key="a" * 40)
    token = create_access_token(SimpleNamespace(id=7), settings)
    assert decode_access_token(token, settings) == 7
    with pytest.raises(HTTPException) as error:
        decode_access_token(token, Settings(_env_file=None, secret_key="b" * 40))
    assert error.value.status_code == 401


@pytest.mark.parametrize(
    "bad",
    [
        {},
        {"dishes": []},
        {
            "dish": "Rice",
            "weight_g": 200,
            "calories": float("inf"),
            "protein": 1,
            "fat": 2,
            "carbs": 3,
        },
        {
            "dish": "Rice",
            "weight_g": 200,
            "calories": -1,
            "protein": 1,
            "fat": 2,
            "carbs": 3,
        },
    ],
)
def test_bad_ai_values_do_not_become_zero_calorie_meals(monkeypatch, bad):
    monkeypatch.setattr(ai, "complete", lambda *args: (bad, json.dumps(bad)))
    with pytest.raises(ai.AIServiceError):
        ai.analyze_photos([], {}, Settings(_env_file=None))
