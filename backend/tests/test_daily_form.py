"""Calendar timezone metadata and integer storage boundaries for daily metrics."""

from datetime import datetime
from types import SimpleNamespace
from zoneinfo import ZoneInfo
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from app.config import Settings
from app.dependencies import get_current_user, get_db
from app.main import create_app
from app.schemas import DailyRecordCreate, DailyRecordUpdate


@pytest.mark.parametrize("schema", [DailyRecordCreate, DailyRecordUpdate])
@pytest.mark.parametrize("field", ["steps", "pulse_min", "pulse_avg", "pulse_max"])
def test_integer_overflow_is_a_validation_error_instead_of_database_error(
    schema, field
):
    kwargs = {"date": "2026-11-11"} if schema is DailyRecordCreate else {}
    assert getattr(schema(**kwargs, **{field: 2147483647}), field) == 2147483647
    with pytest.raises(ValidationError):
        schema(**kwargs, **{field: 2147483648})


def test_calendar_uses_configured_server_timezone_and_still_requires_authentication():
    settings = Settings(_env_file=None, app_timezone="Pacific/Kiritimati")
    application = create_app(settings)
    with TestClient(application) as client:
        assert client.get("/daily-records").status_code == 401

    class EmptyQuery:
        def filter(self, *args):
            return self

        def order_by(self, *args):
            return self

        def all(self):
            return []

    application.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=1)
    application.dependency_overrides[get_db] = lambda: SimpleNamespace(
        query=lambda *args: EmptyQuery()
    )
    with TestClient(application) as client:
        result = client.get("/daily-records").json()
    assert result == {
        "records": [],
        "today": datetime.now(ZoneInfo("Pacific/Kiritimati")).date().isoformat(),
        "timezone": "Pacific/Kiritimati",
    }
