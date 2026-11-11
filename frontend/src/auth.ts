/** Auth transport and per-tab session storage. The server remains the authority. */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
export type User = { id: number; email: string };
export type TokenResponse = {
  access_token: string;
  token_type: 'bearer';
  user_id: number;
  email: string;
};
export type DailyRecord = {
  id: number;
  date: string;
  weight_kg: number | null;
  steps: number | null;
  pulse_avg: number | null;
  wellbeing: string | null;
  meals: { id: number; dish_name: string; calories: number }[];
  statistics: { consumed: { calories: number; protein: number; fat: number; carbs: number } };
};
const storageKey = 'nutriai.access-token';

export async function requestJson(
  base: string,
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const timeout = AbortSignal.timeout(12000);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(`${base.replace(/\/+$/, '')}${path}`, {
      cache: 'no-store',
      ...init,
      signal,
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError(
      timeout.aborted
        ? 'Сервер не ответил вовремя. Попробуйте ещё раз.'
        : 'Нет соединения с сервером. Попробуйте ещё раз.',
      0,
    );
  }
  if (!response.ok) {
    const message =
      response.status === 401
        ? 'Неверный email или пароль.'
        : response.status === 409
          ? 'Этот email уже зарегистрирован. Войдите в свой аккаунт.'
          : response.status === 422
            ? 'Проверьте заполненные поля.'
            : 'Сервис временно недоступен. Попробуйте позже.';
    throw new ApiError(message, response.status);
  }
  return response.json().catch(() => {
    throw new ApiError('Не удалось прочитать ответ сервера. Попробуйте ещё раз.', response.status);
  });
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
export function parseTokenResponse(data: unknown): TokenResponse {
  if (
    !object(data) ||
    typeof data.access_token !== 'string' ||
    !data.access_token ||
    data.token_type !== 'bearer' ||
    typeof data.email !== 'string' ||
    typeof data.user_id !== 'number'
  ) {
    throw new ApiError('Не удалось подтвердить вход. Попробуйте ещё раз.', 0);
  }
  return data as TokenResponse;
}
export async function login(base: string, email: string, password: string): Promise<TokenResponse> {
  return parseTokenResponse(
    await requestJson(base, '/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username: email.trim(), password }),
    }),
  );
}
export async function register(base: string, email: string, password: string): Promise<void> {
  await requestJson(base, '/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
  });
}
export async function getUser(base: string, token: string, signal?: AbortSignal): Promise<User> {
  const data = await requestJson(base, '/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (!object(data) || typeof data.id !== 'number' || typeof data.email !== 'string') {
    throw new ApiError('Не удалось загрузить аккаунт. Попробуйте ещё раз.', 0);
  }
  return { id: data.id, email: data.email };
}
export async function getHistory(
  base: string,
  token: string,
  signal?: AbortSignal,
): Promise<DailyRecord[]> {
  const data = await requestJson(base, '/daily-records', {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (!object(data) || !Array.isArray(data.records))
    throw new ApiError('Не удалось загрузить дневник.', 0);
  return data.records as DailyRecord[];
}
export async function externalLoginAvailable(base: string, signal?: AbortSignal): Promise<boolean> {
  const data = await requestJson(base, '/auth/config', { signal });
  return object(data) && data.external_login_enabled === true;
}

export function tokenExpiry(token: string): number | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const data: unknown = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return object(data) && typeof data.exp === 'number' && Number.isFinite(data.exp)
      ? data.exp * 1000
      : null;
  } catch {
    return null;
  }
}
export function readSession(storage?: Storage | null): string | null {
  try {
    storage = storage === undefined ? window.sessionStorage : storage;
    const token = storage?.getItem(storageKey);
    if (!token) return null;
    const expires = tokenExpiry(token);
    if (expires === null || expires <= Date.now()) {
      storage?.removeItem(storageKey);
      return null;
    }
    return token;
  } catch {
    return null;
  }
}
export function saveSession(token: string | null, storage?: Storage | null): void {
  try {
    storage = storage === undefined ? window.sessionStorage : storage;
    if (token) storage?.setItem(storageKey, token);
    else storage?.removeItem(storageKey);
  } catch {
    /* A browser that blocks storage can still use the in-memory session. */
  }
}

/** Resolve only messages from the exact popup and exact API origin. */
export function externalLogin(base: string): Promise<TokenResponse> {
  return new Promise((resolve, reject) => {
    const api = new URL(base, window.location.href);
    const popup = window.open(
      `${api.href.replace(/\/+$/, '')}/auth/external?client_origin=${encodeURIComponent(window.location.origin)}`,
      `nutriai-login-${Date.now()}`,
      'popup,width=520,height=700',
    );
    if (!popup) {
      reject(new Error('Разрешите всплывающее окно для входа.'));
      return;
    }
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      clearInterval(closed);
      clearTimeout(timeout);
      if (!popup.closed) popup.close();
    };
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin !== api.origin ||
        event.source !== popup ||
        !object(event.data) ||
        event.data.type !== 'nutriai:oidc'
      )
        return;
      cleanup();
      try {
        if (event.data.error)
          throw new Error(
            typeof event.data.error === 'string' ? event.data.error : 'Не удалось выполнить вход.',
          );
        resolve(parseTokenResponse(event.data.result));
      } catch (error) {
        reject(error);
      }
    };
    window.addEventListener('message', onMessage);
    // Message events may arrive just after window.close(); allow the queued event to run.
    let closedAt = 0;
    const closed = window.setInterval(() => {
      if (!popup.closed) return;
      closedAt ||= Date.now();
      if (Date.now() - closedAt > 500) {
        cleanup();
        reject(new Error('Окно входа закрыто. Можно попробовать снова.'));
      }
    }, 250);
    const timeout = window.setTimeout(
      () => {
        cleanup();
        reject(new Error('Время для входа истекло. Попробуйте ещё раз.'));
      },
      5 * 60 * 1000,
    );
  });
}
