import os

import pytest

from app.config import Settings
from app.redis_connection import RedisConnection


@pytest.mark.integration
@pytest.mark.skipif(
    os.environ.get("NUTRIAI_TEST_REDIS") != "1",
    reason="Set NUTRIAI_TEST_REDIS=1 and REDIS_URL for a real Redis server",
)
def test_real_redis_ping():
    connection = RedisConnection(Settings(_env_file=None))
    try:
        connection.check()
    finally:
        connection.close()
