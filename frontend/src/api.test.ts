import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { checkHealth } from './api.ts';

afterEach(() => mock.restoreAll());

test('использует заданный адрес API и возвращает проверенный ответ', async () => {
  mock.method(globalThis, 'fetch', async (input: unknown) => {
    assert.equal(input, 'https://api.example/v1/health');
    return Response.json({ status: 'ok', service: 'nutriai-api' });
  });

  assert.deepEqual(await checkHealth('https://api.example/v1/'), {
    status: 'ok', service: 'nutriai-api',
  });
});

test('сообщает HTTP-код при ошибке сервера', async () => {
  mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));

  await assert.rejects(checkHealth('http://localhost:8000'), /HTTP 503/);
});

test('показывает понятную ошибку при недоступном API', async () => {
  mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch'); });

  await assert.rejects(checkHealth('http://localhost:8000'), /Не удалось подключиться/);
});

test('отклоняет некорректный JSON', async () => {
  mock.method(globalThis, 'fetch', async () => new Response('<html>not JSON</html>'));

  await assert.rejects(checkHealth('http://localhost:8000'), /некорректный JSON/);
});

test('не объявляет успешным ответ с неверным статусом или структурой', async () => {
  for (const data of [null, {}, { status: 'error', service: 'nutriai-api' }, { status: 'ok', service: 'other' }]) {
    const fetchMock = mock.method(globalThis, 'fetch', async () => Response.json(data));
    await assert.rejects(checkHealth('http://localhost:8000'), /неожиданный ответ/);
    fetchMock.mock.restore();
  }
});

test('ограничивает время ожидания зависшего запроса', async () => {
  mock.method(globalThis, 'fetch', (_input: unknown, init?: RequestInit) => new Promise((_resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Request was not aborted')), 1000);
    init!.signal!.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(init!.signal!.reason);
    }, { once: true });
  }));

  await assert.rejects(checkHealth('http://localhost:8000', { timeoutMs: 10 }), /Время ожидания/);
});

test('сохраняет отмену запроса при уходе со страницы', async () => {
  const controller = new AbortController();
  mock.method(globalThis, 'fetch', (_input: unknown, init?: RequestInit) => new Promise((_resolve, reject) => {
    init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true });
  }));

  const request = checkHealth('http://localhost:8000', { signal: controller.signal });
  controller.abort();

  await assert.rejects(request, { name: 'AbortError' });
});
