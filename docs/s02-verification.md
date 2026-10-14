# Проверка S02 — 14.10.2026

Источник: [GitLab #2](https://gitlab.com/pnipu4/kbju-ai-agent/-/issues/2),
карточка прочитана через API и веб-интерфейс. Дополнительно к локальному плану
в карточке явно требуются автоматическая документация и чтение окружения.
Ветка — `task/s02-fastapi-health` на обновлённой `origin/main` после S01 / MR !1
(merge-коммит `90bc559`).
Карточка S02 переведена из Todo в In Progress через веб-интерфейс.
После проверок ветка отправлена в GitLab, создан
[MR !2](https://gitlab.com/pnipu4/kbju-ai-agent/-/merge_requests/2), карточка
переведена из In Progress в Review. Проверка коллегой не заявляется.

## Реализовано

FastAPI с `GET /health`, типизированным ответом
`{"status":"ok","service":"nutriai-api"}`, OpenAPI и документацией `/docs`/`/redoc`.
CORS читает список разрешённых адресов из окружения или корневого `.env`;
переменные процесса приоритетнее. Поля остальных сервисов не мешают чтению
общего файла. Версии зависимостей зафиксированы полностью, тестовые зависимости
вынесены отдельно от runtime. Команды подготовки, запуска и остановки —
в [README backend](../backend/README.md).

## Выполненные проверки

Среда: Windows, Python 3.12.10, отдельное `backend/.venv`.
Из каталога `backend/`:

```powershell
.venv/Scripts/python.exe -m pytest -q
.venv/Scripts/python.exe -m pip check
```

Результат: **14 passed**, без предупреждений. `pip check`:
`No broken requirements found.` Проверены JSON и HTTP 200 `/health`, Swagger UI,
ReDoc, схема ответа OpenAPI, разрешённый и посторонний origin, preflight,
приоритет окружения над `.env`, чтение общего `.env.example`, отказ при
некорректных типе/JSON `CORS_ORIGINS`.

Установка `pip install -r requirements-dev.txt` выполнена успешно. Runtime-файл
проверен через `pip install --dry-run --ignore-installed -r requirements.txt`:
зависимости разрешаются без конфликта и без незакреплённых дополнительных пакетов.

Дополнительно запущен реальный процесс:

```powershell
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Запросы HTTP к `/health`, `/docs`, `/redoc`, `/openapi.json` получили **200**;
JSON `/health` совпал с ожидаемым. Запрос с `Origin: http://localhost:5173`
получил соответствующий `Access-Control-Allow-Origin`. Процесс остановлен,
временный лог удалён, порт освобождён.

## Ограничения

PostgreSQL, Redis, worker и Compose относятся к следующим задачам и здесь
не запускались. Docker CLI не обнаружен. Проверка другим участником не проводилась.
Доставка ветки, MR и слияние фиксируются по фактическому состоянию GitLab.
