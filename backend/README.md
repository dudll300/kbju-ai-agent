# Сервер NutriAI Tracker

После переноса доступны пользовательские API и задания анализа.
[Контракт и настройки](../docs/backend-import.md). При локальном запуске сначала
выполните `python -m alembic upgrade head` из `backend/`; API/worker используют
одни параметры PostgreSQL и общий `MEDIA_ROOT`. В Compose миграции выполняются
автоматически до запуска API. Описания S02–S10 ниже сохраняют историю каркаса.


Python 3.12+ и FastAPI. В S02 доступны `GET /health`, Swagger UI (`/docs`),
ReDoc (`/redoc`) и схема `/openapi.json`. Ответ проверки API:

```json
{"status":"ok","service":"nutriai-api"}
```

`/health` проверяет процесс API и работает без запущенной БД.
В S04 добавлена отдельная проверка PostgreSQL: `GET /health/db` выполняет
`SELECT 1` и возвращает HTTP 200 либо 503 с понятной диагностикой.
В S05 добавлена команда проверки Redis, в S06 — отдельный Celery worker
и команда отправки тестовой задачи с проверкой результата.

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
В S07 подготовлен Dockerfile: сервер слушает `0.0.0.0:8000`.
Образы в текущей среде ещё не собирались. Подготовлен общий Compose S08:
[запуск и проверки пяти сервисов](../docs/compose.md).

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
либо из окружения процесса; параметры Redis/Celery также читаются из корневого `.env`.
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

Подключение и сохранение записи сначала проверены на временном PostgreSQL 17.11
для Windows. 15.10.2026 также прошли общий Compose и сохранение контрольной записи
после stop/up в Docker volume. Отдельный `compose.postgres.yaml` в этот прогон
не запускался. [Отчёт Docker-проверки](../docs/docker-verification.md).

## Redis — S05

Используется redis-py 6.4.0, совместимый с Celery/Kombu S06.
`REDIS_URL` задаёт адрес, учётные данные (при наличии)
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
Переменные Celery читаются worker и проверкой задачи S06; клиент PING
использует только `REDIS_URL`.

15.10.2026 настоящий PING и обращение по имени `redis` проверены в общем Compose.
Отдельный `compose.redis.yaml` в этот прогон не запускался.
[Docker-проверка](../docs/docker-verification.md), [исторический отчёт S05](../docs/s05-verification.md).

## Celery worker — S06

Worker использует ту же кодовую базу backend, но запускается отдельным процессом
от FastAPI. Для теста задачи API и PostgreSQL не нужны. Celery 5.6.3 / Kombu 5.6.2
требуют redis-py < 6.5; поэтому клиент S05 обновлён с 8.1.0 до 6.4.0.
Все зависимости зафиксированы в `requirements.txt`; переустановите их перед запуском.

`app/worker.py` — точка входа. `app/tasks.py` регистрирует `nutriai.add`, которая
складывает два числа без ИИ, файлов и записей пользователя. Очередь — `nutriai`.
`CELERY_BROKER_URL` (по умолчанию `redis://localhost:6379/0`) передаёт задания,
`CELERY_RESULT_BACKEND` (`redis://localhost:6379/1`) хранит результаты на час.
Это временные результаты технической проверки; продуктовые данные остаются в PostgreSQL.
Значения обоих URL должны быть одинаковыми у отправителя и worker.
Изменение `REDIS_URL` или `REDIS_PORT` не меняет их автоматически.

Формат URL и ограничения совпадают с PING: `redis://`/`rediss://`, без query/fragment,
реквизиты с URL-кодированием. При TLS требуется проверка сертификата сервера.
`REDIS_CONNECT_TIMEOUT` и `REDIS_SOCKET_TIMEOUT` используются и для Celery.
Worker повторяет подключение при старте до 10 раз; проверка отправки не повторяется.
Сообщения и результаты сериализуются в JSON, синхронный eager-режим отключён.

После запуска Redis по инструкции S05 откройте отдельный терминал.
Из `backend/`, Linux (целевая среда worker в S07/S08 — Linux-контейнер):

```bash
.venv/bin/python -m celery -A app.worker:celery_app worker --loglevel=INFO --concurrency=1 --queues=nutriai
```

Для локальной диагностики на Windows — pool `solo` вместо `prefork`:

```powershell
.venv/Scripts/python.exe -m celery -A app.worker:celery_app worker --loglevel=INFO --pool=solo --concurrency=1 --queues=nutriai
```

Ожидаются регистрация `nutriai.add`, подключение к Redis и `ready` в логе.
Во втором терминале, также из `backend/` (worker продолжает работать):

```powershell
.venv/Scripts/python.exe -m app.check_worker --timeout 15
```

Linux: замените путь Python на `.venv/bin/python`. Проверка публикует `2 + 3`
через `send_task`, выводит ID и ожидает число `5` из result backend. Успех —
`Celery: 2 + 3 = 5. Результат получен из очереди.`, код 0; лог worker должен
содержать тот же ID и `succeeded` с результатом 5. Код 1 означает ошибку настроек,
отправки, выполнения, неожиданный результат или истечение ожидания.
Исходные исключения с реквизитами CLI не печатает.

`--timeout` задаёт ожидание результата от 1 до 120 секунд, по умолчанию 15;
сетевые операции дополнительно ограничены Redis-тайм-аутами. Задание ожидает начала
в очереди не более 60 секунд. Истечение ожидания CLI не отменяет уже отправленную
задачу. Остановка worker — `Ctrl+C`; обычная остановка Redis — `stop redis`, без
удаления томов. Не используйте `--purge` для обычного перезапуска worker.

Общий Compose/сборка образов относятся к S07/S08. В контейнерах оба процесса должны
получить адреса `redis://redis:6379/0` и `redis://redis:6379/1`, независимо от
порта Redis на хосте. Нативные команды worker на Windows отдельно не проверялись.
В Docker проверены отдельный процесс worker, Redis и результат 5, в том числе
после stop/up. [Docker-проверка](../docs/docker-verification.md),
[исторический отчёт S06](../docs/s06-verification.md).

## Серверный образ — S07

Из корня репозитория, при установленном Docker с Linux-контейнерами:

```powershell
docker build --tag nutriai-backend:s07 ./backend
docker run --rm --name nutriai-api-s07 --publish 127.0.0.1:8000:8000 nutriai-backend:s07
```

Из второго терминала: `Invoke-RestMethod http://localhost:8000/health`.
API запускается без PostgreSQL/Redis, `/health/db` без настройки БД вернёт 503.
Для настроенного окружения добавьте `--env-file .env` перед именем образа.
Адреса внешних сервисов должны быть доступны из контейнера; `localhost` в нём
указывает на сам контейнер. В общей сети S08 используются `postgres` и `redis`.

Образ на `python:3.12.15-slim-bookworm` устанавливает только runtime-зависимости
из закреплённого `requirements.txt` (binary wheels, без компилятора и dev-пакетов).
После установки API/worker работают пользователем `nutriai` с UID 10001.
Контекст — `backend/`: `.dockerignore` допускает только `app/` и runtime lock,
исключает кэши, `.env*`, ключи и служебные файлы. Локальные `.venv`, тесты и
корневой `.env` не копируются в образ. Настройки передаются при запуске.

Тот же образ запускает Celery заменой команды. Пример для сети `nutriai`, в которой
уже работает Redis с именем `redis` (создание общей сети/сервисов — S08):

```powershell
docker run --rm --name nutriai-worker-s07 --network nutriai --env CELERY_BROKER_URL=redis://redis:6379/0 --env CELERY_RESULT_BACKEND=redis://redis:6379/1 nutriai-backend:s07 python -m celery -A app.worker:celery_app worker --loglevel=INFO --concurrency=1 --queues=nutriai
```

Проверка задания из второго контейнера с теми же адресами:

```powershell
docker run --rm --network nutriai --env CELERY_BROKER_URL=redis://redis:6379/0 --env CELERY_RESULT_BACKEND=redis://redis:6379/1 nutriai-backend:s07 python -m app.check_worker
```

Остановка — `Ctrl+C` или `docker stop nutriai-api-s07 nutriai-worker-s07`
(укажите только запущенные контейнеры). `EXPOSE 8000` не публикует порт сам:
он нужен API, worker сетевой порт не слушает. Dockerfile не задаёт API-healthcheck,
который мешал бы worker; проверки сервисов задаются отдельно в S08.

15.10.2026 сборка и запуск образа в общем Compose, UID 10001, `/health` и Celery
через Redis проверены. S07 остаётся в Review до проверки коллегой.
[Docker-проверка](../docs/docker-verification.md), [исторический отчёт S07](../docs/s07-verification.md).

Общий `compose.yaml` использует этот образ для API и worker, настраивает внутренние
адреса и ожидание healthy PostgreSQL/Redis. `python -m app.check_readiness`
проверяет HTTP `/health/db` и Redis, `python -m app.check_worker_ready` — адресный
control ping worker с именем `nutriai@<hostname>` из Compose. Обе команды возвращают
0/1 и скрывают исходные ошибки с реквизитами. Они дополняют отправку тестовой задачи,
а её результат не заменяют. Полная инструкция — [общий запуск](../docs/compose.md).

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

Обычный тест worker использует транспорт `memory://` и backend `cache+memory://`:
задача без worker не выдаёт результат, затем настоящий Celery worker в отдельном
потоке с pool `solo` обрабатывает её. Это проверка диспетчеризации Celery, не Redis
и не отдельного процесса. Подмены транспорта находятся только в тесте.

Для интеграционной проверки сначала запустите настоящий Redis и отдельный worker,
передайте `CELERY_BROKER_URL` и `CELERY_RESULT_BACKEND` через окружение процесса,
затем из `backend/`:

```powershell
$env:NUTRIAI_TEST_CELERY = "1"
.venv/Scripts/python.exe -m pytest -q tests/test_worker_integration.py
```

Тест не читает `.env`, отправляет только задачу сложения и проверяет число 5.
Без `NUTRIAI_TEST_CELERY=1` он пропускается. Полный обычный набор без внешних
сервисов теперь пропускает четыре интеграционные проверки: две PostgreSQL,
одну Redis и одну Celery.
