# Сервер NutriAI Tracker

Python 3.12+ и FastAPI. В S02 доступны `GET /health`, Swagger UI (`/docs`),
ReDoc (`/redoc`) и схема `/openapi.json`. Ответ проверки API:

```json
{"status":"ok","service":"nutriai-api"}
```

`/health` проверяет процесс API. PostgreSQL и Redis не нужны для его запуска;
подключения и их readiness добавляются в S04–S06/S08.

## Установка и запуск

Из корня репозитория, PowerShell (Windows):

```powershell
py -3.12 -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
```

Если `.env` ещё нет, создайте его из `.env.example`, сохраняя существующие настройки:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
Set-Location backend
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Проверка из второго терминала: `Invoke-RestMethod http://localhost:8000/health`.
Документация: <http://localhost:8000/docs>. Остановка: `Ctrl+C` в терминале сервера.

Linux/macOS: используйте `python3.12 -m venv backend/.venv`,
`backend/.venv/bin/python -m pip install -r backend/requirements.txt`, затем из
`backend/` — `.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`.
Эти команды для Linux/macOS описаны, но в текущей Windows-среде не выполнялись.
В контейнере S07/S08 сервер должен слушать `0.0.0.0`; контейнеризация пока не готова.

## Настройки и код

`app/config.py` читает `.env` из корня репозитория независимо от текущего каталога.
Переменные окружения процесса имеют приоритет над `.env`.
`CORS_ORIGINS` — JSON-массив адресов браузерного клиента, по умолчанию
`["http://localhost:5173"]`. Некорректный JSON/тип приводит к ошибке конфигурации
при запуске. Настройки других сервисов из общего `.env` игнорируются на этом этапе.

`app/main.py` создаёт приложение и включает CORS для GET-запросов с разрешённых
адресов. CORS не служит авторизацией; cookies и вход пользователя пока не реализованы.
`tests/` проверяет API, документацию, CORS и конфигурацию.

Параметры PostgreSQL, Redis и Celery подготовлены в `.env.example` для S04–S06.
API и worker будут использовать общую серверную кодовую базу и запускаться раздельно.
Примеры `localhost` предназначены для процессов на хосте; S08 передаст контейнерам
имена сервисов `postgres` и `redis`. `VITE_API_BASE_URL` — публичный адрес API
для браузера, сервер его не читает.

## Проверки

Из корня репозитория установите тестовые зависимости:

```powershell
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements-dev.txt
Set-Location backend
.venv/Scripts/python.exe -m pytest -q
.venv/Scripts/python.exe -m pip check
```

`requirements.txt` фиксирует runtime-зависимости; `requirements-dev.txt` подключает
его и фиксирует зависимости тестов. Starlette TestClient использует поддерживаемый
`httpx2`. Проверено на Python 3.12.10, Windows; [фактические результаты S02](../docs/s02-verification.md).
