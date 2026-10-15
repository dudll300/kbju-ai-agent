# Сервер NutriAI Tracker

Python 3.12+ и FastAPI. В S02 доступны `GET /health`, Swagger UI (`/docs`),
ReDoc (`/redoc`) и схема `/openapi.json`. Ответ проверки API:

```json
{"status":"ok","service":"nutriai-api"}
```

`/health` проверяет процесс API и работает без запущенной БД.
В S04 добавлена отдельная проверка PostgreSQL: `GET /health/db` выполняет
`SELECT 1` и возвращает HTTP 200 либо 503 с понятной диагностикой.
В S05 добавлена команда проверки Redis; worker относится к S06.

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

Параметры PostgreSQL читаются из `.env.example` после копирования в `.env`
либо из окружения процесса; параметры Redis читаются в S05, Celery подключается в S06.
API и worker будут использовать общую серверную кодовую базу и запускаться раздельно.
Примеры `localhost` предназначены для процессов на хосте; S08 передаст контейнерам
имена сервисов `postgres` и `redis`. `VITE_API_BASE_URL` — публичный адрес API
для браузера, сервер его не читает.

## PostgreSQL — S04

Используются SQLAlchemy и psycopg 3. Параметры `POSTGRES_HOST`, `POSTGRES_PORT`,
`POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_CONNECT_TIMEOUT`
читаются из окружения. Пароль не задан по умолчанию в коде: без него `/health/db`
возвращает 503 и подсказку указать `POSTGRES_PASSWORD`, а `/health` работает.
URL собирается через SQLAlchemy URL, поэтому специальные символы в пароле
не нужно вручную кодировать. Ошибки драйвера с реквизитами наружу не передаются.

Для отдельного PostgreSQL подготовлен корневой `compose.postgres.yaml`:
образ `postgres:17.11`, проверка готовности и именованный том `postgres_data`.
Это только БД; полный запуск пяти сервисов относится к S08.
Замените примерный пароль в своём `.env`. Из корня репозитория:

```powershell
docker compose -f compose.postgres.yaml up -d --wait
docker compose -f compose.postgres.yaml ps
```

После установки обновлённых зависимостей, из `backend/`:

```powershell
.venv/Scripts/python.exe -m app.check_database
```

Успех: `PostgreSQL доступен: SELECT 1 = 1.`, код завершения 0.
При ошибке конфигурации или соединения выводится диагностическое сообщение,
код завершения 1. Для проверки через API запустите Uvicorn и выполните
`Invoke-RestMethod http://localhost:8000/health/db`.
В обоих случаях проверяется реальный запрос, без создания таблиц приложения.
Схема предметной области и миграции Alembic в S04 не создаются.

Обычная остановка БД из корня репозитория:

```powershell
docker compose -f compose.postgres.yaml stop postgres
```

Повторный `up -d --wait` использует прежний том. Сохраните имя проекта Compose
и том `postgres_data`, когда S08 объединит сервисы. На хосте backend обращается
к `localhost` и опубликованному `POSTGRES_PORT`; внутри сети Compose S08 должен
передать backend `POSTGRES_HOST=postgres`, `POSTGRES_PORT=5432` независимо
от опубликованного порта хоста.

Команды Docker подготовлены, но в текущей среде не выполнялись: Docker CLI
и WSL не установлены. Реальное подключение и сохранение записи проверены
на временном PostgreSQL 17.11 для Windows. Проверка именно Docker volume
остаётся для S08; это не заявлено как уже пройденная проверка контейнера.

## Redis — S05

Используется redis-py 8.1.0. `REDIS_URL` задаёт адрес, учётные данные (при наличии)
и номер БД: `redis://localhost:6379/0`; TLS — `rediss://...`.
Специальные символы в имени/пароле кодируются как URL-компоненты, например `@` — `%40`.
URL скрыт в представлении настроек и не включается в диагностические сообщения.
Query-параметры и фрагменты URL не поддерживаются; тайм-ауты задаются отдельно:
`REDIS_CONNECT_TIMEOUT` и `REDIS_SOCKET_TIMEOUT`, в секундах, больше 0 и до 30,
по умолчанию 3. Проверка выполняет одну попытку без автоматических повторов.

Из корня репозитория при установленном Docker с Linux-контейнерами:

```powershell
docker compose -f compose.redis.yaml up -d --wait
docker compose -f compose.redis.yaml exec redis redis-cli ping
```

Ожидается `PONG`. В файле закреплён официальный образ `redis:8.2.10-bookworm`,
сервис называется `redis`, настроен healthcheck с PING. AOF и том `redis_data`
подготовлены для очереди; политика `noeviction` запрещает вытеснение её ключей.
Порт опубликован только на loopback хоста. `REDIS_PORT` меняет опубликованный
порт (по умолчанию 6379); при его изменении обновите порт в своём `REDIS_URL`.

После установки зависимостей, из `backend/`:

```powershell
.venv/Scripts/python.exe -m app.check_redis
```

Успех: `Redis доступен: PING = PONG.`, код 0. При ошибке настроек, соединения,
аутентификации или PING — сообщение в stderr и код 1 без исходной ошибки драйвера.
Команда закрывает собственный пул соединений. Она не создаёт ключей и не отправляет
фоновых задач. API `/health` продолжает работать без запущенного Redis.

Остановка из корня: `docker compose -f compose.redis.yaml stop redis`.
Повторный `up -d --wait` использует прежний том. Полный Compose относится к S08:
backend/worker должны получить `REDIS_URL=redis://redis:6379/0`,
`CELERY_BROKER_URL=redis://redis:6379/0`, `CELERY_RESULT_BACKEND=redis://redis:6379/1`.
В контейнерах используется внутренний порт 6379 независимо от `REDIS_PORT` хоста.
Переменные Celery пока являются шаблоном для S06 и не читаются клиентом проверки.

Docker и WSL в текущей среде отсутствуют: команды запуска подготовлены,
успешный PING настоящего Redis и сеть Compose пока не проверены.
[Фактические результаты S05](../docs/s05-verification.md).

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

Интеграционные тесты PostgreSQL запускаются только при
`NUTRIAI_TEST_DATABASE=1` и имени отдельной тестовой БД, заканчивающемся на `_test`.
Параметры `POSTGRES_*` для этих тестов передаются через окружение процесса,
без чтения `.env`. Затем из `backend/`:

```powershell
.venv/Scripts/python.exe -m pytest -q -m integration
```

Без этого явного включения обычный `pytest` пропускает две проверки PostgreSQL.
[Фактические результаты S04](../docs/s04-verification.md).

Для проверки настоящего Redis задайте `NUTRIAI_TEST_REDIS=1` и `REDIS_URL`
в окружении процесса (интеграционный тест не читает `.env`), затем из `backend/`:

```powershell
.venv/Scripts/python.exe -m pytest -q -m integration tests/test_redis_integration.py
```

Тест выполняет только PING и закрывает соединения. Без явного включения он
пропускается. Обычные тесты Redis подменяют ответы драйвера и не подтверждают
доступность сервера или Docker.
