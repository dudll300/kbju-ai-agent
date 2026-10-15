# Проверка Docker — 15.10.2026

Повторная проверка S04–S10 после установки пользователем Docker.
Исходный коммит: `5b554d9bd1849efd6078a4b6e2f53cea33ed76d2` из `main`.
Отчёт подготовлен в `task/s09-docker-validation`; код и Compose не менялись.
Карточки #4–#10 сверены с GitLab. S09 на время прогона переведена в In Progress.

## Окружение и источник

Windows, Docker Desktop 4.95.0, Engine 29.8.2, Compose v5.6.0,
Linux amd64; сценарий запускается Python 3.12.10 на хосте.
Выполнен новый `git clone https://gitlab.com/pnipu4/kbju-ai-agent.git`
в отдельный каталог `docker-validation`. Исходники чистые: `tracked_changes=false`.
Локальный `.env` создан из примера со случайным паролем, в Git не добавлялся.

Автоматический прогон в свежем клоне:

```powershell
python scripts/check_stack.py --env-file .env
```

Если после установки Docker текущий терминал ещё не видит `docker`, откройте
новый PowerShell. В этой сессии каталог установленного Docker CLI добавлен
только в PATH процесса; системные настройки не менялись.

## Фактические результаты

Сценарий завершился с кодом **0**, все **21 этап прошли**. Проект
`nutriai-s09-855a669e100f`, порты frontend/API — 15173/18000.
Время автоматического прогона: 21:59:45–22:04:36 по Екатеринбургу (UTC+5).
[Исходный JSON-отчёт без реквизитов](evidence/s09-docker-2026-10-15.json).

| Проверка | Результат |
|---|---|
| `config --quiet`, `up --build -d --wait --wait-timeout 180` | Успех; frontend, backend, postgres, redis, worker — healthy. |
| `/health` | HTTP 200, `status=ok`, `service=nutriai-api`. |
| `/health/db`, `app.check_database` | HTTP 200 и настоящий `SELECT 1 = 1`. |
| CORS и собранный frontend | Разрешён фактический origin, HTML/JS доступны, в bundle правильный URL API. |
| `app.check_redis` | Настоящий `PING = PONG` через имя `redis` в сети Compose. |
| `app.check_worker` | Отдельный worker получил задание через Redis, результат `2 + 3 = 5`. |
| `stop` → `up -d --wait` | Прежняя контрольная запись прочитана из PostgreSQL, все проверки связей повторно прошли. |
| Очистка прогона | Удалена только собственная уникальная контрольная схема; volumes сохранены. |

Браузерная проверка выполнена агентом дополнительно: на `localhost:15173`
React показал «Сервер доступен», «Страница успешно получила ответ API» и JSON
`{"status":"ok","service":"nutriai-api"}`. Это проверка настоящей страницы,
дополняющая HTTP-проверки сценария.

Существующие интеграционные тесты выполнены во временном backend-контейнере
того же проекта, с read-only подключёнными тестами и отдельной БД
`nutriai_s09_855a_test`. Тестовые зависимости установлены во временный venv
с доступом к runtime-пакетам; серверный образ и рабочие контейнеры не менялись.
Включены `NUTRIAI_TEST_DATABASE=1`, `NUTRIAI_TEST_REDIS=1`, `NUTRIAI_TEST_CELERY=1`:
`pytest -q -m integration -p no:cacheprovider` — **4 passed, 80 deselected**.
Проверены реальное подключение/API, отказ с неверным паролем без его раскрытия,
Redis и результат Celery. Пустая тестовая БД осталась в тестовом томе.

Дополнительно остановлен только PostgreSQL тестового проекта: `/health/db`
вернул **503** с контролируемой диагностикой, `/health` — **200**.
После `up -d --wait` все пять сервисов снова healthy. API и worker использовали
один image ID; локальные `.env`, `.venv`, тесты и `.git` отсутствуют в серверном образе.

## Запуск по README

Изолированный S09-проект остановлен через `stop`, его контейнеры и тома сохранены.
В том же свежем клоне выполнены обычные команды README без специальных портов:

```powershell
docker compose config --quiet
docker compose up --build -d --wait --wait-timeout 180
docker compose ps
docker compose exec -T backend python -m app.check_database
docker compose exec -T backend python -m app.check_redis
docker compose exec -T backend python -m app.check_worker
docker compose exec -T backend python -m pip check
docker compose exec -T frontend nginx -t
docker compose logs --tail 18 worker
```

Проект `docker-validation`: пять healthy-сервисов, frontend/API — 5173/8000.
БД/Redis/Celery прошли, `pip check` без ошибок, `nginx -t` успешен.
Процессы backend/frontend работают с UID 10001/101.
Задача `18f266a2-0a66-45dd-8a52-1cba7490ab7d` вернула 5; в логе worker
подтверждены `received` и `succeeded` с тем же ID.
`/health`, `/health/db`, `/docs`, `/redoc`, `/openapi.json` вернули HTTP 200.
В браузере на `localhost:5173` повторно получен успешный JSON API.
Проверены именованные тома PostgreSQL и Redis с ожидаемыми путями данных.

Обычный проект оставлен запущенным для пользователя. Для его остановки выполните
`docker compose stop` из каталога `docker-validation`; не запускайте вторую копию
на тех же портах. `down -v` не выполнялась. Foreground/`Ctrl+C` отдельно не проверялись.

## Что остаётся

Выполнен запуск агентом в новой копии на этом компьютере. Это **не проверка другим
участником** и не запуск на его компьютере. Поля `browser_check` и `fresh_clone_check`
в исходном автоматическом отчёте оставлены `pending` по контракту скрипта;
дополнительные фактические проверки описаны выше, JSON не переписан задним числом.
`another_participant_check` также pending и ещё не подтверждён.

S04–S10 остаются открытыми в Review до проверки коллегой; S09/S10 прямо требуют
её в критериях. Дефектов в выполненных сценариях не обнаружено, отдельных карточек
без воспроизводимого дефекта не создавалось. Авторизация, профиль, фото, ИИ и КБЖУ
этими проверками не реализованы и не проверены.
