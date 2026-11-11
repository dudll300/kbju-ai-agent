# Общий запуск — S08

15.10.2026 выполнены реальная сборка, запуск пяти сервисов, проверки связей
и сохранения записи после stop/up: [отчёт Docker-проверки](docker-verification.md).
Проверка другим участником ещё не проведена.
Нужен Docker Engine/Desktop с Linux-контейнерами и Compose v2.24+.

## Настройки и запуск

Из корня репозитория (PowerShell):

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

В существующем `.env` сохраните свои значения. Замените примерный
`POSTGRES_PASSWORD`; файл не коммитьте. Пароли с `$`, `#` и пробелами заключайте
в одинарные кавычки: это синтаксис dotenv, кавычки в пароль не входят.
Если задано окружение процесса, оно приоритетнее `.env`.

```powershell
docker compose config --quiet
docker compose up --build
```

Compose автоматически читает корневой `compose.yaml` и `.env`. Полный вывод
`docker compose config` может содержать реквизиты; для проверки используйте `--quiet`.
Для запуска в фоне с ожиданием healthchecks:

```powershell
docker compose up --build -d --wait --wait-timeout 180
docker compose ps
```

Все пять сервисов должны стать healthy. Для диагностики:
`docker compose logs --tail 100 backend worker postgres redis frontend`.
Не запускайте одновременно отдельные конфигурации S04/S05 и полный Compose.
При переходе сначала остановите прежние контейнеры через соответствующий `stop`;
затем полный `up` пересоздаст сервисы с общей сетью.

## Сервисы и адреса

| Сервис | Назначение / готовность | Порт на хосте по умолчанию |
|---|---|---|
| frontend | Nginx отдаёт собранную React-страницу; HTTP `/index.html` | 127.0.0.1:5173 → 8080 |
| backend | Uvicorn; `/health/db` проверяет SQL, отдельный PING проверяет Redis | 127.0.0.1:8000 → 8000 |
| postgres | PostgreSQL 17.11; `pg_isready` | Не публикуется |
| redis | Redis 8.2.10; `redis-cli ping` | Не публикуется |
| worker | Celery `nutriai@%h`; адресный control ping этого worker | Не публикуется |

Все сервисы подключены к проектной bridge-сети `app`. Backend ждёт healthy
PostgreSQL и Redis, worker ждёт Redis и backend после миграций, frontend — backend. Healthcheck backend
проверяет работающий HTTP API, реальный `SELECT 1` через `/health/db` и PING Redis;
`/health` остаётся простой проверкой процесса. Проверка worker не принимает ответ
другого контейнера и не отправляет тестовую задачу каждые несколько секунд.

API и worker используют один серверный образ `nutriai-backend:local` с общим
контекстом `backend/`; worker меняет команду запуска. `stop_grace_period: 30s`
даёт Celery время для остановки. Healthcheck не означает автоматический restart
сервиса; при ошибке смотрите логи и причину. Стартовые зависимости не заменяют
проверку восстановления после обрыва соединений.

`POSTGRES_HOST=postgres`, внутренний порт 5432, Redis/Celery URL —
`redis://redis:6379/0` (брокер) и `redis://redis:6379/1` (результаты).
Compose задаёт их явно, поэтому localhost-значения S04–S06 из `.env` не ломают
внутренние подключения. `POSTGRES_DB/USER/PASSWORD` и тайм-ауты читаются из `.env`.
Worker получает те же параметры PostgreSQL/Redis/ИИ, что и API. Оба сервиса
подключают `media_data` в `/app/media`. API выполняет `alembic upgrade head`
перед Uvicorn; worker начинает работу после готовности API.

Браузер обращается к API по публичному `VITE_API_BASE_URL`, по умолчанию
`http://localhost:8000`. В нём нельзя использовать имя `backend`.
Этот адрес подставляется во время сборки frontend. `BACKEND_PORT` и
`FRONTEND_PORT` меняют опубликованные порты; при их изменении согласуйте
`VITE_API_BASE_URL` и `CORS_ORIGINS`, затем пересоберите frontend.
Например: порты 18000/15173, URL `http://localhost:18000`,
`CORS_ORIGINS=["http://localhost:15173"]`. `POSTGRES_PORT/REDIS_PORT` нужны только
отдельным файлам S04/S05; общий Compose эти порты на хост не открывает.

## Проверки после запуска

```powershell
Invoke-RestMethod http://localhost:8000/health
Invoke-RestMethod http://localhost:8000/health/db
docker compose exec backend python -m app.check_redis
docker compose exec backend python -m app.check_worker
```

Ожидаются `status=ok`, PostgreSQL `status=ok`, `PING = PONG` и результат
`2 + 3 = 5` с кодом 0. По выведенному ID найдите `succeeded` в логах worker.
Адресная проверка готовности: `docker compose exec worker python -m app.check_worker_ready`.
Откройте <http://localhost:5173>: страница должна показать успешную связь с API.
HTTP/CORS из настоящего браузера надо проверить отдельно от container healthcheck.
При других портах используйте соответствующие адреса.

## Тома и остановка

`postgres_data` сохраняет `/var/lib/postgresql/data`, `redis_data` — `/data` с AOF,
`media_data` — приватные фотографии в `/app/media`.
Имена томов S04/S05 сохранены, итоговые Docker-имена зависят от имени проекта.
Чтобы использовать прежние данные, сохраняйте каталог/имя проекта, прежние
реквизиты БД и сами тома. Изменение `POSTGRES_PASSWORD` в `.env` не меняет пароль
в уже созданной БД. Не удаляйте том ради исправления настроек.

```powershell
docker compose stop
docker compose up -d --wait --wait-timeout 180
```

Для foreground-запуска `Ctrl+C` останавливает сервисы. `docker compose down`
удалит контейнеры и сеть, сохранив именованные тома; `down -v` не используйте
для обычной остановки.

При проверке сохранения данных создайте отдельную тестовую БД/контрольную запись,
зафиксируйте значение, выполните обычный `stop`/`up`, затем прочитайте прежнюю запись
и удалите только тестовые данные. Агент выполнил эту проверку в свежем клоне;
другому участнику нужно подтвердить её на своём компьютере. Наличие volume
в YAML само по себе не доказывает сохранение данных.

[Фактические результаты S08](s08-verification.md).

Для повторения проверки используйте [сценарий S09](stack-check.md): отдельный проект,
полный прогон, stop/up и контрольная запись. Первый реальный прогон агентом прошёл;
результаты отделены от ещё не выполненной проверки другим участником.
