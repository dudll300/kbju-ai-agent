"""REST request validation; GitHub profile bounds and zero steps retained."""

from typing import Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field

MEAL_TYPE_PATTERN = "^(breakfast|lunch|dinner|snack)$"


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class UserResponse(BaseModel):
    id: int
    email: str
    model_config = ConfigDict(from_attributes=True)


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    age: Optional[int] = Field(None, ge=1, le=120)
    height_cm: Optional[float] = Field(None, ge=50, le=250)
    weight_kg: Optional[float] = Field(None, ge=20, le=300)
    lifestyle: Optional[str] = Field(
        None, pattern="^(sedentary|light|moderate|active|very_active)$"
    )


class GoalUpdate(BaseModel):
    goal_type: str = Field(
        ..., pattern="^(lose_weight|gain_muscle|maintain|cardio_health)$"
    )


class DailyRecordCreate(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    date: str
    weight_kg: Optional[float] = Field(None, gt=0)
    steps: Optional[int] = Field(None, ge=0, le=2147483647)
    pulse_avg: Optional[int] = Field(None, gt=0, le=2147483647)
    pulse_min: Optional[int] = Field(None, gt=0, le=2147483647)
    pulse_max: Optional[int] = Field(None, gt=0, le=2147483647)
    wellbeing: Optional[str] = Field(None, max_length=5000)


class DailyRecordUpdate(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    weight_kg: Optional[float] = Field(None, gt=0)
    steps: Optional[int] = Field(None, ge=0, le=2147483647)
    pulse_avg: Optional[int] = Field(None, gt=0, le=2147483647)
    pulse_min: Optional[int] = Field(None, gt=0, le=2147483647)
    pulse_max: Optional[int] = Field(None, gt=0, le=2147483647)
    wellbeing: Optional[str] = Field(None, max_length=5000)


class MealCreate(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    dish_name: str = Field(..., min_length=1, max_length=255)
    meal_type: Optional[str] = Field(None, pattern=MEAL_TYPE_PATTERN)
    weight_g: float = Field(..., gt=0, le=10000)
    calories: float = Field(0, ge=0, le=10000)
    protein: float = Field(0, ge=0, le=1000)
    fat: float = Field(0, ge=0, le=1000)
    carbs: float = Field(0, ge=0, le=1000)


class MealManualUpdate(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    dish_name: Optional[str] = Field(None, min_length=1, max_length=255)
    meal_type: Optional[str] = Field(None, pattern=MEAL_TYPE_PATTERN)
    weight_g: Optional[float] = Field(None, gt=0, le=10000)
    calories: Optional[float] = Field(None, ge=0, le=10000)
    protein: Optional[float] = Field(None, ge=0, le=1000)
    fat: Optional[float] = Field(None, ge=0, le=1000)
    carbs: Optional[float] = Field(None, ge=0, le=1000)
