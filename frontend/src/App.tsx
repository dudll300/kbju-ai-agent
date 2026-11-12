import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import AccountArea from './ProfileSettings';
import {
  ApiError,
  externalLogin,
  externalLoginAvailable,
  getHistory,
  getUser,
  login,
  readSession,
  register,
  saveSession,
  tokenExpiry,
} from './auth';
import type { DailyRecord, User } from './auth';
import { localDay, monthDays, moveMonth } from './calendar';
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

function Dashboard({
  token,
  onExpired,
  summary,
}: {
  token: string;
  onExpired: () => void;
  summary: ReactNode;
}) {
  const [records, setRecords] = useState<DailyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const today = localDay();
  const [selected, setSelected] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getHistory(apiBaseUrl, token, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setRecords(data);
          setLoading(false);
        }
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401) {
          onExpired();
          return;
        }
        setError(message(failure));
        setLoading(false);
      });
    return () => controller.abort();
  }, [token, attempt, onExpired]);
  const record = records.find((item) => item.date === selected);
  const monthLabel = new Date(`${month}-01T12:00:00`).toLocaleDateString('ru-RU', {
    month: 'long',
    year: 'numeric',
  });
  return (
    <main className="dashboard">
      <div className="dashboard-heading">
        <div>
          <p className="eyebrow">День за днём</p>
          <h1>Ваш дневник</h1>
        </div>
        <button
          className="secondary"
          onClick={() => {
            setMonth(today.slice(0, 7));
            setSelected(today);
          }}
        >
          Сегодня
        </button>
      </div>
      {summary}
      {loading ? (
        <p className="status-card" role="status">
          Загружаем ваш дневник…
        </p>
      ) : error ? (
        <div className="status-card" role="alert">
          <p>{error}</p>
          <button className="secondary" onClick={() => setAttempt(attempt + 1)}>
            Попробовать снова
          </button>
        </div>
      ) : (
        <div className="diary-layout">
          <section className="calendar-card" aria-label="Календарь дневника">
            <div className="calendar-heading">
              <h2>{monthLabel}</h2>
              <div>
                <button
                  className="icon-button"
                  aria-label="Предыдущий месяц"
                  onClick={() => setMonth(moveMonth(month, -1))}
                >
                  ‹
                </button>
                <button
                  className="icon-button"
                  aria-label="Следующий месяц"
                  disabled={month >= today.slice(0, 7)}
                  onClick={() => setMonth(moveMonth(month, 1))}
                >
                  ›
                </button>
              </div>
            </div>
            <div className="calendar-week" aria-hidden="true">
              {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>
            <div className="calendar-grid">
              {monthDays(month).map((day, index) =>
                day ? (
                  <button
                    key={day}
                    className={`calendar-day${selected === day ? ' selected' : ''}${day === today ? ' today' : ''}${records.some((item) => item.date === day) ? ' recorded' : ''}`}
                    disabled={day > today}
                    onClick={() => setSelected(day)}
                    aria-pressed={selected === day}
                    aria-label={`${new Date(`${day}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}${records.some((item) => item.date === day) ? ', есть запись' : ''}`}
                    aria-current={day === today ? 'date' : undefined}
                  >
                    {Number(day.slice(-2))}
                    <span className="record-dot" aria-hidden="true" />
                  </button>
                ) : (
                  <span key={`empty-${index}`} />
                ),
              )}
            </div>
            <p className="calendar-caption">
              <span aria-hidden="true" />
              Дни с записями отмечены точкой
            </p>
          </section>
          <section className="day-card" aria-labelledby="selected-day">
            <p className="eyebrow">{selected === today ? 'Сегодня' : 'Выбранный день'}</p>
            <h2 id="selected-day">
              {new Date(`${selected}T12:00:00`).toLocaleDateString('ru-RU', {
                day: 'numeric',
                month: 'long',
              })}
            </h2>
            {record ? (
              <>
                <div className="calorie-total">
                  <strong>{Math.round(record.statistics.consumed.calories)}</strong>
                  <span>ккал за день</span>
                </div>
                <dl className="day-values">
                  <div>
                    <dt>Шаги</dt>
                    <dd>{record.steps ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Вес</dt>
                    <dd>{record.weight_kg !== null ? `${record.weight_kg} кг` : '—'}</dd>
                  </div>
                  <div>
                    <dt>Средний пульс</dt>
                    <dd>{record.pulse_avg ?? '—'}</dd>
                  </div>
                </dl>
                <h3>Приёмы пищи</h3>
                {record.meals.length ? (
                  <ul className="meal-list">
                    {record.meals.map((meal) => (
                      <li key={meal.id}>
                        <span>{meal.dish_name}</span>
                        <span>{Math.round(meal.calories)} ккал</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">Приёмов пищи пока нет.</p>
                )}
                {record.wellbeing && <p className="wellbeing">{record.wellbeing}</p>}
              </>
            ) : (
              <div className="empty-day">
                <span aria-hidden="true">◌</span>
                <p>В этот день записей пока нет.</p>
                <p className="muted">Выберите отмеченную дату, чтобы посмотреть свой день.</p>
              </div>
            )}
          </section>
        </div>
      )}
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
          {(summary) => <Dashboard token={token} onExpired={expireSession} summary={summary} />}
        </AccountArea>
      )}
      <footer>
        NutriAI Tracker <span aria-hidden="true">/</span> В своём ритме
      </footer>
    </div>
  );
}
