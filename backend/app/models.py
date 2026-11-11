"""Nutrition entities adapted from NutriAITracker commit 04834af; PostgreSQL only."""

from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import declarative_base, relationship

Base = declarative_base()


def now_utc():
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=True)
    external_id = Column(String, unique=True, nullable=True)
    created_at = Column(DateTime, default=now_utc)

    profile = relationship("Profile", back_populates="user", uselist=False)
    daily_records = relationship("DailyRecord", back_populates="user")
    goals = relationship("Goal", back_populates="user")


class Profile(Base):
    __tablename__ = "profiles"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True)
    age = Column(Integer, nullable=True)
    height_cm = Column(Float, nullable=True)
    weight_kg = Column(Float, nullable=True)
    lifestyle = Column(String, nullable=True)
    updated_at = Column(DateTime, default=now_utc, onupdate=now_utc)

    user = relationship("User", back_populates="profile")


class Goal(Base):
    __tablename__ = "goals"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    goal_type = Column(String, nullable=False)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=now_utc)

    user = relationship("User", back_populates="goals")


class DailyRecord(Base):
    __tablename__ = "daily_records"
    __table_args__ = (
        UniqueConstraint("user_id", "date", name="uq_daily_records_user_date"),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    date = Column(DateTime, nullable=False, index=True)
    weight_kg = Column(Float, nullable=True)
    steps = Column(Integer, nullable=True)
    pulse_avg = Column(Integer, nullable=True)
    pulse_min = Column(Integer, nullable=True)
    pulse_max = Column(Integer, nullable=True)
    wellbeing = Column(Text, nullable=True)
    created_at = Column(DateTime, default=now_utc)
    updated_at = Column(DateTime, default=now_utc, onupdate=now_utc)

    user = relationship("User", back_populates="daily_records")
    meals = relationship(
        "Meal", back_populates="daily_record", cascade="all, delete-orphan"
    )


class Meal(Base):
    __tablename__ = "meals"

    id = Column(Integer, primary_key=True, index=True)
    daily_record_id = Column(Integer, ForeignKey("daily_records.id"))
    dish_name = Column(String, nullable=False)
    meal_type = Column(String, nullable=True)
    weight_g = Column(Float, default=0)
    calories = Column(Float, default=0)
    protein = Column(Float, default=0)
    fat = Column(Float, default=0)
    carbs = Column(Float, default=0)
    is_manual = Column(Boolean, default=False)
    photo_url = Column(String, nullable=True)
    ai_raw_response = Column(Text, nullable=True)
    created_at = Column(DateTime, default=now_utc)

    daily_record = relationship("DailyRecord", back_populates="meals")


class Recommendation(Base):
    __tablename__ = "recommendations"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    daily_record_id = Column(
        Integer, ForeignKey("daily_records.id"), nullable=True, index=True
    )
    date = Column(DateTime, nullable=False, index=True)
    content = Column(Text, nullable=False)
    model_name = Column(String, nullable=True)
    is_fallback = Column(Boolean, default=False)
    raw_response = Column(Text, nullable=True)
    created_at = Column(DateTime, default=now_utc)


class AnalysisJob(Base):
    __tablename__ = "analysis_jobs"
    id = Column(String(36), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    daily_record_id = Column(
        Integer, ForeignKey("daily_records.id", ondelete="CASCADE"), nullable=False
    )
    kind = Column(String(24), nullable=False)
    status = Column(String(24), nullable=False, default="pending")
    meal_type = Column(String(24), nullable=True)
    error = Column(Text, nullable=True)
    created_at = Column(DateTime, default=now_utc, nullable=False)
    finished_at = Column(DateTime, nullable=True)
    photos = relationship("Photo", back_populates="job", cascade="all, delete-orphan")


class Photo(Base):
    __tablename__ = "photos"
    id = Column(String(36), primary_key=True)
    job_id = Column(
        String(36), ForeignKey("analysis_jobs.id", ondelete="CASCADE"), nullable=False
    )
    path = Column(String(500), nullable=False, unique=True)
    job = relationship("AnalysisJob", back_populates="photos")
