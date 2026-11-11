"""FastAPI application entry point: app.main:app."""

from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.config import Settings
from app.database import Database, DatabaseConfigurationError, DatabaseUnavailableError


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: Literal["nutriai-api"] = "nutriai-api"


class DatabaseHealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    database: Literal["postgresql"] = "postgresql"


class DatabaseHealthError(BaseModel):
    status: Literal["error"] = "error"
    database: Literal["postgresql"] = "postgresql"
    detail: str


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings if settings is not None else Settings()
    database = Database(settings)

    @asynccontextmanager
    async def lifespan(_application: FastAPI):
        try:
            yield
        finally:
            database.close()

    application = FastAPI(
        title="NutriAI Tracker API", version="0.1.0", lifespan=lifespan
    )
    application.state.database = database
    application.state.settings = settings
    from app.api import router
    from app.oidc import router as oidc_router

    application.include_router(router)
    application.include_router(oidc_router)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @application.get("/health", response_model=HealthResponse, tags=["health"])
    async def health() -> HealthResponse:
        """Check the API process; database and broker readiness are separate."""
        return HealthResponse()

    @application.get(
        "/health/db",
        response_model=DatabaseHealthResponse,
        responses={503: {"model": DatabaseHealthError}},
        tags=["health"],
    )
    def database_health():
        """Run SELECT 1 against PostgreSQL; return 503 when unavailable."""
        try:
            database.check()
        except (DatabaseConfigurationError, DatabaseUnavailableError) as error:
            response = DatabaseHealthError(detail=str(error))
            return JSONResponse(status_code=503, content=response.model_dump())
        return DatabaseHealthResponse()

    return application


app = create_app()
