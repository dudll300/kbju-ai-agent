FROM python:3.12.15-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app/backend
COPY requirements.txt ./requirements.txt
RUN python -m pip install --no-cache-dir --only-binary=:all: -r requirements.txt \
    && groupadd --gid 10001 nutriai \
    && useradd --uid 10001 --gid nutriai --no-create-home --home-dir /tmp nutriai

COPY app/ ./app/
COPY alembic.ini ./
COPY migrations/ ./migrations/
RUN mkdir -p /app/media && chown nutriai:nutriai /app/media
USER nutriai
EXPOSE 8000

CMD ["python", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
