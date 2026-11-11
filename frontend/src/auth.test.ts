import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import {
  ApiError,
  getUser,
  login,
  readSession,
  register,
  saveSession,
  tokenExpiry,
  externalLoginAvailable,
} from './auth.ts';
import { localDay, monthDays, moveMonth } from './calendar.ts';
afterEach(() => mock.restoreAll());
const response = {
  access_token: 'signed-token',
  token_type: 'bearer',
  user_id: 1,
  email: 'person@example.com',
};

test('вход кодирует пароль формой OAuth2, сохраняя специальные символы', async () => {
  mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    assert.equal(url, 'https://api.example/auth/login');
    assert.equal(init?.method, 'POST');
    assert.equal(
      (init!.headers as Record<string, string>)['Content-Type'],
      'application/x-www-form-urlencoded',
    );
    assert.equal((init!.body as URLSearchParams).get('password'), 'a+b &пароль!');
    assert.equal((init!.body as URLSearchParams).get('username'), 'person@example.com');
    return Response.json(response);
  });
  assert.deepEqual(
    await login('https://api.example/', ' person@example.com ', 'a+b &пароль!'),
    response,
  );
});

test('неправильные данные дают понятную ошибку без подробностей сервера', async () => {
  mock.method(globalThis, 'fetch', async () =>
    Response.json({ detail: 'internal detail' }, { status: 401 }),
  );
  await assert.rejects(
    login('https://api.example', 'p@example.com', 'wrong'),
    (error: unknown) =>
      error instanceof ApiError &&
      error.status === 401 &&
      error.message === 'Неверный email или пароль.',
  );
});

test('повторная регистрация предлагает войти, а не создаёт второй аккаунт', async () => {
  mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    assert.deepEqual(JSON.parse(init!.body as string), {
      email: 'p@example.com',
      password: 'Password123!',
    });
    return new Response(null, { status: 409 });
  });
  await assert.rejects(
    register('https://api.example', 'p@example.com', 'Password123!'),
    /уже зарегистрирован/,
  );
});

test('восстановление аккаунта отправляет bearer, без секретов в адресе', async () => {
  mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    assert.equal(url, 'https://api.example/auth/me');
    assert.equal((init!.headers as Record<string, string>).Authorization, 'Bearer signed-token');
    assert.equal(init!.cache, 'no-store');
    return Response.json({ id: 1, email: 'p@example.com' });
  });
  assert.deepEqual(await getUser('https://api.example', 'signed-token'), {
    id: 1,
    email: 'p@example.com',
  });
});

test('сбой сети позволяет повторить запрос, повреждённый ответ не становится входом', async () => {
  const failed = mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('network');
  });
  await assert.rejects(login('https://api.example', 'p@example.com', 'password'), /Нет соединения/);
  failed.mock.restore();
  mock.method(globalThis, 'fetch', async () => Response.json({ user_id: 1 }));
  await assert.rejects(
    login('https://api.example', 'p@example.com', 'password'),
    /Не удалось подтвердить/,
  );
});

test('кнопка внешнего входа доступна только при настройке сервера', async () => {
  const disabled = mock.method(globalThis, 'fetch', async () =>
    Response.json({ external_login_enabled: false }),
  );
  assert.equal(await externalLoginAvailable('https://api.example'), false);
  disabled.mock.restore();
  mock.method(globalThis, 'fetch', async () => Response.json({ external_login_enabled: true }));
  assert.equal(await externalLoginAvailable('https://api.example'), true);
});

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
    clear: () => values.clear(),
    key: (index) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
  };
}
function token(exp: number): string {
  return 'header.' + btoa(JSON.stringify({ exp })) + '.signature';
}

test('сессия восстанавливается после перезагрузки и полностью очищается при выходе', () => {
  const tab = storage(),
    valid = token(Date.now() / 1000 + 600);
  saveSession(valid, tab);
  assert.equal(readSession(tab), valid);
  saveSession(null, tab);
  assert.equal(readSession(tab), null);
});

test('просроченная или повреждённая сессия не открывает дневник', () => {
  const tab = storage();
  for (const value of [token(1), 'broken', 'a.' + btoa('{}') + '.b']) {
    saveSession(value, tab);
    assert.equal(readSession(tab), null);
    assert.equal(tab.length, 0);
  }
  assert.equal(tokenExpiry('not-a-jwt'), null);
});

test('запрет хранилища браузером не ломает вход', () => {
  const denied = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
    removeItem() {
      throw new Error('blocked');
    },
  } as unknown as Storage;
  assert.doesNotThrow(() => saveSession('token', denied));
  assert.equal(readSession(denied), null);
});

test('календарь учитывает понедельник, високосный февраль и переход года', () => {
  assert.equal(localDay(new Date(2026, 0, 1)), '2026-01-01');
  assert.equal(moveMonth('2026-01', -1), '2025-12');
  const days = monthDays('2024-02');
  assert.equal(
    days.slice(0, 3).every((day) => day === null),
    true,
  );
  assert.equal(days.filter(Boolean).length, 29);
  assert.equal(days.at(-1), '2024-02-29');
});
