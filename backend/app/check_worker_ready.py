"""Probe only this container's worker, whose Compose name is nutriai@%h."""

import socket
import sys

from app.celery_config import create_celery


def main() -> int:
    application = None
    try:
        application = create_celery()
        name = f"nutriai@{socket.gethostname()}"
        replies = application.control.ping(destination=[name], timeout=3)
        if not any(reply.get(name, {}).get("ok") == "pong" for reply in replies):
            print("Worker этого контейнера не ответил на ping.", file=sys.stderr)
            return 1
        print("Worker готов: pong.")
        return 0
    except Exception:
        print("Worker не готов. Проверьте Redis и процесс Celery.", file=sys.stderr)
        return 1
    finally:
        if application is not None:
            application.close()


if __name__ == "__main__":
    raise SystemExit(main())
