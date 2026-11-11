import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import AccountArea from './ProfileSettings';
import {
  ApiError,
  externalLogin,
  externalLoginAvailable,
  getUser,
  login,
  readSession,
  register,
  saveSession,
  tokenExpiry,
} from './auth';
import type { User } from './auth';
import Diary from './DiaryView';
import './style.css';

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000';
function message(error: unknown): string {
  return error instanceof Error
    ? error.message
    : 'Не удалось выполнить запрос. Попробуйте ещё раз.';
}

function AuthForm({
  onAuthenticated,
  notice,
}: {
  onAuthenticated: (token: string) => void;
  notice: string;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [external, setExternal] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    externalLoginAvailable(apiBaseUrl, controller.signal)
      .then(setExternal)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (mode === 'register' && password !== confirmation) {
      setError('Пароли не совпадают. Проверьте повтор пароля.');
      return;
    }
    setBusy(true);
    let created = false;
    try {
      if (mode === 'register') {
        await register(apiBaseUrl, email, password);
        created = true;
      }
      const result = await login(apiBaseUrl, email, password);
      setPassword('');
      setConfirmation('');
      onAuthenticated(result.access_token);
    } catch (failure) {
      if (created) {
        setMode('login');
        setError('Аккаунт создан. ' + message(failure));
      } else setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  async function signInExternally() {
    setError('');
    setBusy(true);
    try {
      const result = await externalLogin(apiBaseUrl);
      onAuthenticated(result.access_token);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  function switchMode() {
    setMode(mode === 'login' ? 'register' : 'login');
    setError('');
    setPassword('');
    setConfirmation('');
  }
  return (
    <main className="auth-layout">
      <section className="welcome" aria-label="О NutriAI Tracker">
        <p className="eyebrow">Питание · Активность · Самочувствие</p>
        <h1>
          Ваш рацион.
          <br />
          <span>Ваш ритм.</span>
        </h1>
        <p className="intro">
          Соберите свой день в одном месте.
          <br />
          Следите за питанием и двигайтесь к цели — шаг за шагом.
        </p>
        <div className="welcome-note">
          <span className="leaf" aria-hidden="true">
            ↗
          </span>
          <p>
            Маленькие привычки.
            <br />
            <strong>Большие перемены.</strong>
          </p>
        </div>
      </section>
      <section className="auth-card" aria-labelledby="auth-title">
        <p className="eyebrow">Начните с себя</p>
        <h2 id="auth-title">{mode === 'login' ? 'С возвращением' : 'Создать аккаунт'}</h2>
        <p className="muted">
          {mode === 'login'
            ? 'Войдите, чтобы открыть свой дневник.'
            : 'Ваш первый шаг к осознанному питанию.'}
        </p>
        {notice && !error && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        <form onSubmit={submit} aria-busy={busy}>
          <div className="field">
            <label htmlFor="email">Электронная почта</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              placeholder="you@example.com"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={busy}
            />
          </div>
          <div className="field">
            <label htmlFor="password">Пароль</label>
            <div className="password-field">
              <input
                id="password"
                name="password"
                type={visible ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={mode === 'register' ? 8 : undefined}
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={busy}
                aria-describedby={mode === 'register' ? 'password-hint' : undefined}
              />
              <button
                type="button"
                className="password-toggle"
                aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
                aria-pressed={visible}
                onClick={() => setVisible(!visible)}
                disabled={busy}
              >
                {visible ? 'Скрыть' : 'Показать'}
              </button>
            </div>
            {mode === 'register' && (
              <p id="password-hint" className="field-hint">
                От 8 до 128 символов.
              </p>
            )}
          </div>
          {mode === 'register' && (
            <div className="field">
              <label htmlFor="confirmation">Повторите пароль</label>
              <input
                id="confirmation"
                name="confirmation"
                type={visible ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                disabled={busy}
              />
            </div>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="primary full-width" disabled={busy}>
            {busy ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
          </button>
        </form>
        {external && (
          <>
            <div className="divider">
              <span>или</span>
            </div>
            <button className="secondary full-width" disabled={busy} onClick={signInExternally}>
              Войти через внешний сервис
            </button>
          </>
        )}
        <p className="switch-mode">
          {mode === 'login' ? 'Ещё нет аккаунта?' : 'Уже есть аккаунт?'}{' '}
          <button className="text-button" onClick={switchMode} disabled={busy}>
            {mode === 'login' ? 'Зарегистрироваться' : 'Войти'}
          </button>
        </p>
      </section>
    </main>
  );
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => readSession());
  const [user, setUser] = useState<User | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const endSession = useCallback((text = '') => {
    saveSession(null);
    setToken(null);
    setUser(null);
    setError('');
    setNotice(text);
  }, []);
  const expireSession = useCallback(
    () => endSession('Сессия истекла. Войдите снова.'),
    [endSession],
  );
  function acceptSession(value: string) {
    saveSession(value);
    setNotice('');
    setError('');
    setToken(value);
  }
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setUser(null);
    setError('');
    const expiry = tokenExpiry(token);
    if (expiry === null || expiry <= Date.now()) {
      endSession('Сессия истекла. Войдите снова.');
      return;
    }
    const timer = window.setTimeout(
      () => endSession('Сессия истекла. Войдите снова.'),
      Math.min(expiry - Date.now(), 2147483647),
    );
    getUser(apiBaseUrl, token, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setUser(value);
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401) {
          endSession('Сессия истекла. Войдите снова.');
          return;
        }
        setError(message(failure));
      });
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [token, attempt, endSession]);
  return (
    <div className="page">
      <header className="site-header">
        <a className="brand" href="/" aria-label="NutriAI Tracker — главная">
          <span className="brand-mark" aria-hidden="true">
            N
          </span>
          <span>
            NutriAI <span className="brand-light">Tracker</span>
          </span>
        </a>
        {token && (
          <div className="account">
            <span>{user?.email}</span>
            <button className="secondary" onClick={() => endSession('Вы вышли из аккаунта.')}>
              Выйти
            </button>
          </div>
        )}
      </header>
      {!token ? (
        <AuthForm onAuthenticated={acceptSession} notice={notice} />
      ) : !user ? (
        <main className="session-state">
          <h1>Ваш дневник</h1>
          {error ? (
            <div role="alert">
              <p>{error}</p>
              <button className="primary" onClick={() => setAttempt(attempt + 1)}>
                Попробовать снова
              </button>
            </div>
          ) : (
            <p role="status">Проверяем вход…</p>
          )}
        </main>
      ) : (
        <AccountArea key={user.id} base={apiBaseUrl} token={token} onExpired={expireSession}>
          {(summary, onBusy) => (
            <Diary
              base={apiBaseUrl}
              token={token}
              onExpired={expireSession}
              summary={summary}
              onBusy={onBusy}
            />
          )}
        </AccountArea>
      )}
      <footer>
        NutriAI Tracker <span aria-hidden="true">/</span> В своём ритме
      </footer>
    </div>
  );
}
