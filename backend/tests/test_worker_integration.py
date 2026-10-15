import os

import pytest

from app.celery_config import create_celery
from app.config import Settings


@pytest.mark.integration
@pytest.mark.skipif(
    os.environ.get("NUTRIAI_TEST_CELERY") != "1",
    reason="Set NUTRIAI_TEST_CELERY=1 and start a real Redis and Celery worker",
)
def test_real_redis_worker_returns_result():
    application = create_celery(Settings(_env_file=None))
    try:
        assert application.conf.task_always_eager is False
        result = application.send_task("nutriai.add", args=[2, 3], expires=60)
        assert result.get(timeout=15) == 5
    finally:
        application.close()
