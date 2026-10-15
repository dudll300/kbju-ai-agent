# Проверка S08 — 15.10.2026

Этот отчёт фиксирует подготовку до установки Docker. Позднейший реальный
прогон: [Docker-проверка 15.10.2026](docker-verification.md).

Источник: [GitLab #8](https://gitlab.com/pnipu4/kbju-ai-agent/-/work_items/8).
Ветка `task/s08-docker-compose` от актуальной `main` (`cb4d4ea`), исходное дерево чистое.
Карточка сверена через API и браузер, переведена Todo → In Progress.
Оценка 5 SP и прочие метки сохранены, исполнитель не назначался без поручения.
Пользователь прямо указал: подготовить Compose сейчас, запуск проверить позже.
Docker/Podman отсутствуют; `wsl --status` подтвердил, что WSL не установлен.

## Подготовлено

- Корневой `compose.yaml` для frontend, backend, PostgreSQL, Redis и worker.
  Общая сеть `app`, порты frontend/API на loopback, БД и брокер без публикации.
  Сохранены volume-ключи `postgres_data` и `redis_data` из S04/S05.
- Один серверный build/image для API и worker. Worker меняет команду, получает
  только Redis/Celery-параметры, имя — `nutriai@%h`. Адреса внутри сети заданы
  именами сервисов; локальные localhost-значения `.env` не переопределяют их.
- Backend ждёт healthy PostgreSQL/Redis; frontend — backend; worker — Redis.
  Добавлены healthchecks frontend, backend и worker. Backend проверяет реальный
  HTTP `/health/db` (SELECT 1) и Redis PING. Worker принимает pong только от своего
  имени, не заменяет проверку отправки задачи. Остановка worker — grace period 30 с.
- `.env.example` дополнен опубликованными портами. Compose явно передаёт
  необходимые настройки; корневой `.env` не монтируется и не копируется в образы.
  Публичный адрес API передаётся frontend build arg, CORS — backend окружением.
- [Инструкция](compose.md): build/up, readiness, HTTP/браузер, PING,
  результат тестовой задачи и безопасная остановка с сохранением томов.

## Выполнено

Для проверки без Engine временно загружен официальный standalone Compose v5.6.0
из [релиза Docker Compose](https://github.com/docker/compose/releases/tag/v5.6.0).
SHA256 сверён с опубликованной суммой. Системная установка не выполнялась;
CLI и временные файлы проверки располагались вне Git-репозитория приложения.

С `.env.example` выполнены эквиваленты:

```powershell
docker compose --env-file .env.example -f compose.yaml config --quiet
docker compose --env-file .env.example -f compose.yaml config --services
docker compose --env-file .env.example -f compose.yaml config --format json
```

Все команды успешны. В разрешённой модели проверены ровно пять сервисов,
сеть/healthchecks, healthy-зависимости, одинаковые build/image API и worker,
внутренние адреса, отсутствие публикации БД/Redis и постоянные тома.

Дополнительный временный env с портами 18000/15173 и соответствующими URL/CORS
успешно разобран. Проверены build arg, опубликованные порты, сохранение внутренних
5432/6379 и хостов postgres/redis вопреки локальным адресам в env. Искусственный
пароль с `$`, `:`, `/`, `#` и пробелом одинаково подставлен в PostgreSQL/backend;
рендер `config` экранирует `$` как `$$`. Это проверка модели, не аутентификации.
При пустом env без `POSTGRES_PASSWORD` валидация ожидаемо завершилась ошибкой.

Из `backend/`: `python -m pytest -q` — **80 passed, 4 skipped**;
`python -m pip check` — `No broken requirements found.` Новые тесты проверяют
готовность backend при правильном/ошибочном HTTP-ответе и недоступном Redis,
адресный pong своего/чужого worker, безопасные ошибки и освобождение ресурсов.
HTTP/Redis/control ping в этих unit-тестах подменяются. Пропущены только четыре
интеграционные проверки PostgreSQL/Redis/Celery без внешних сервисов.

`git diff --check` выполнен с учётом CRLF корневого README.

## Отложено пользователем

Не выполнены build образов, `up`, container readiness, HTTP/CORS из браузера
с контейнерным API, реальные PostgreSQL/Redis, отдельный worker и результат задачи,
сохранение записи после stop/up. Статическая проверка Compose не подтверждает
ни один из этих запусков. Проверки S04–S07, зависящие от Docker, остаются открытыми.

Подготовленная конфигурация отправляется для интеграции по поручению пользователя.
S08 остаётся открытой в Review до реальных проверок; коллега результат не проверял.

Источники:
[порядок запуска](https://docs.docker.com/compose/how-tos/startup-order/),
[переменные Compose](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/),
[описание сервисов](https://docs.docker.com/reference/compose-file/services/).
