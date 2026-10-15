# Проверка S07 — 15.10.2026

Этот отчёт фиксирует подготовку до установки Docker. Позднейший реальный
прогон: [Docker-проверка 15.10.2026](docker-verification.md).

Источник: [GitLab #7](https://gitlab.com/pnipu4/kbju-ai-agent/-/work_items/7).
Ветка `task/s07-dockerfiles` от актуальной `main` (`f6c0d92`), дерево было чистым.
Карточка сверена через API и веб-интерфейс, переведена Todo → In Progress.
В отличие от S04–S06, карточка S07 прямо требует успешную сборку образов:
без Docker этот критерий остаётся непроверенным, задача не закрывается.
Оценка 3 SP, остальные метки и milestone сохранены; исполнитель не назначался.

## Подготовлено

- `backend/Dockerfile`: Python 3.12.15 slim Bookworm, runtime lock и `app/`,
  установка binary wheels, UID 10001; по умолчанию Uvicorn на `0.0.0.0:8000`.
  Тот же образ запускает Celery заменой команды, без второго Dockerfile.
- `frontend/Dockerfile`: Node 24.22.0 / `npm ci` / TypeScript+Vite на стадии сборки;
  в runtime только `dist` и Nginx 1.30.6 Alpine. Пользователь nginx, порт 8080,
  временные файлы в `/tmp`. Nginx — процесс контейнера frontend, не шестой сервис.
- `VITE_API_BASE_URL` — публичный build arg, по умолчанию localhost:8000;
  `.env` не нужен для сборки и не переносится в неё. Адрес API меняется пересборкой.
- Отдельные контексты `backend/` и `frontend/` с `.dockerignore` по списку допуска:
  исходники и нужные конфигурации/lock. Кэши, локальные зависимости, тесты,
  `.env*`, ключи и служебные файлы исключены. COPY выбирает конкретные пути.
- README компонентов содержит команды build/run, замену команды на Celery,
  ожидаемые ответы, порты/сеть, остановку и явные ограничения проверки.

## Выполнено

Среда: Windows, Python 3.12.10, Node 24.21.0. Docker/Podman/Buildah отсутствуют,
WSL не установлен. В Dockerfile закреплены версии из официальных каталогов образов;
Docker Registry подтвердил наличие всех трёх тегов для Linux amd64.

Из `frontend/`:

- `npm ci`: установлен lock, 0 уязвимостей по выполненному npm audit.
- `npm run build`: TypeScript и production-сборка Vite прошли.
- `npm test`: **7 passed**.
- Дополнительная сборка с `VITE_API_BASE_URL=http://127.0.0.1:18000`:
  значение найдено в JS bundle. Окружение процесса восстановлено; затем выполнена
  обычная сборка с исходными настройками.

Из `backend/`:

- `python -m pytest -q`: **69 passed, 4 skipped**. Пропуски — две проверки PostgreSQL,
  одна Redis, одна Celery без внешних сервисов.
- `python -m pip check`: `No broken requirements found.`
- `pip install --dry-run --ignore-installed --only-binary=:all:` с целевой
  платформой manylinux x86_64 и ABI CPython 3.12 успешно разрешил runtime lock
  и нашёл Linux wheels, включая psycopg, pydantic-core, SQLAlchemy и wcwidth.
  Команда выполнялась Windows pip: это выбор wheels, не установка в Linux-образе.

Вручную сверены COPY/WORKDIR/CMD, пути сборки Vite, runtime-порты, `.dockerignore`
и отсутствие секретов в добавленных файлах. Формальные тесты, дублирующие текст
Dockerfile, не добавлялись. `git diff --check` выполнен с учётом CRLF README.

Технические источники:
[Docker build context](https://docs.docker.com/build/concepts/context/),
[Dockerfile reference](https://docs.docker.com/reference/dockerfile/),
[Vite static deployment](https://vite.dev/guide/static-deploy.html),
[Nginx static serving](https://nginx.org/en/docs/beginners_guide.html),
[каталог официальных образов](https://github.com/docker-library/official-images/tree/master/library).

## Не проверено

Не выполнены `docker build`, установка зависимостей именно внутри образов,
`nginx -t`, запуск контейнеров/права непривилегированных пользователей,
проверки HTTP из контейнеров и запуск Celery из общего серверного образа.
Локальная сборка Vite, тесты и проверка Registry не подменяют эти критерии.

Подготовленную часть пользователь поручил отправить и влить. S07 остаётся
открытой в Review до фактической проверки сборки/запуска (можно выполнить вместе
с интеграцией S08). Проверка другим участником не проводилась.
