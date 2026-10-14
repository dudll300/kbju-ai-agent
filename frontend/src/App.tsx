import { useEffect, useState } from 'react';
import { checkHealth } from './api';
import type { HealthResponse } from './api';
import './style.css';

type Connection =
  | { state: 'loading' }
  | { state: 'ready'; response: HealthResponse }
  | { state: 'error'; message: string };

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000';

export default function App() {
  const [connection, setConnection] = useState<Connection>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    checkHealth(apiBaseUrl, { signal: controller.signal }).then(
      (response) => {
        if (!controller.signal.aborted) setConnection({ state: 'ready', response });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setConnection({
            state: 'error',
            message: error instanceof Error ? error.message : 'Не удалось проверить соединение.',
          });
        }
      },
    );
    return () => controller.abort();
  }, [attempt]);

  const title = connection.state === 'loading'
    ? 'Проверяем соединение…'
    : connection.state === 'ready' ? 'Сервер доступен' : 'Нет соединения с сервером';

  return (
    <div className="page">
      <header className="brand">
        <span className="brand-mark" aria-hidden="true">N</span>
        <span>NutriAI <span className="brand-light">Tracker</span></span>
      </header>
      <main>
        <p className="eyebrow">Питание · Активность · Самочувствие</p>
        <h1>Всё начинается<br />с баланса.</h1>
        <p className="intro">Добро пожаловать в NutriAI Tracker.<br />Это стартовая страница приложения.</p>

        <section className="connection" aria-labelledby="connection-heading">
          <p className="section-label">Проверка соединения</p>
          <div role="status" aria-live="polite" aria-atomic="true">
            <h2 id="connection-heading">
              <span className={`status-dot ${connection.state}`} aria-hidden="true" />
              {title}
            </h2>
            <p className="connection-message">
              {connection.state === 'loading' && 'Ожидаем ответ приложения.'}
              {connection.state === 'ready' && 'Страница успешно получила ответ API.'}
              {connection.state === 'error' && connection.message}
            </p>
          </div>
          {connection.state === 'ready' && (
            <details>
              <summary>Ответ сервера</summary>
              <pre>{JSON.stringify(connection.response, null, 2)}</pre>
            </details>
          )}
          <button
            type="button"
            disabled={connection.state === 'loading'}
            onClick={() => {
              setConnection({ state: 'loading' });
              setAttempt((value) => value + 1);
            }}
          >
            {connection.state === 'loading' ? 'Проверяем…' : 'Проверить снова'}
          </button>
        </section>
      </main>
      <footer>NutriAI Tracker <span aria-hidden="true">/</span> Стартовая страница</footer>
    </div>
  );
}
