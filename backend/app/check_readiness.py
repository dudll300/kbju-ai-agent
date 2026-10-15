"""Backend container readiness: serving HTTP, PostgreSQL and Redis reachable."""

import json
import sys
from urllib.request import urlopen

from app.config import Settings
from app.redis_connection import RedisConnection


def main() -> int:
    connection = None
    try:
        # /health/db performs SELECT 1 through the running API, not a second engine.
        with urlopen("http://127.0.0.1:8000/health/db", timeout=8) as response:
            if response.status != 200 or json.load(response) != {"status": "ok", "database": "postgresql"}:
                raise RuntimeError("Backend database check failed")
        connection = RedisConnection(Settings())
        connection.check()
        print("Backend готов: HTTP, PostgreSQL и Redis доступны.")
        return 0
    except Exception:
        print("Backend не готов. Проверьте API, PostgreSQL и Redis.", file=sys.stderr)
        return 1
    finally:
        if connection is not None:
            connection.close()


if __name__ == "__main__":
    raise SystemExit(main())
