import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ApiError } from './auth';
import {
  draftFor,
  getGoal,
  getProfile,
  goals,
  isComplete,
  lifestyles,
  updateGoal,
  updateProfile,
  validateProfile,
} from './profile';
import type {
  Goal,
  GoalType,
  Norm,
  Profile,
  ProfileDraft,
  ProfileErrors,
  ProfileResponse,
} from './profile';

type Connection = { base: string; token: string; onExpired: () => void };
type SaveLock = { locked: boolean; onBusyChange: (busy: boolean) => void };
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Не удалось сохранить данные. Попробуйте ещё раз.';

function ProfileForm({
  base,
  token,
  onExpired,
  profile,
  onSaved,
  locked,
  onBusyChange,
}: Connection & SaveLock & { profile: Profile; onSaved: (data: ProfileResponse) => void }) {
  const [draft, setDraft] = useState<ProfileDraft>(() => draftFor(profile));
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    setDraft(draftFor(profile));
    setErrors({});
  }, [profile]);
  useEffect(() => () => request.current?.abort(), []);
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftFor(profile));
  function change(key: keyof ProfileDraft, value: string) {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setErrors((previous) => ({ ...previous, [key]: undefined }));
    setError('');
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || locked) return;
    const result = validateProfile(draft);
    setErrors(result.errors);
    setError('');
    if (!result.value) {
      (
        event.currentTarget.elements.namedItem(Object.keys(result.errors)[0]!) as HTMLElement | null
      )?.focus();
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    onBusyChange(true);
    try {
      const saved = await updateProfile(base, token, result.value, controller.signal);
      if (!controller.signal.aborted) onSaved(saved);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorText(failure));
    } finally {
      onBusyChange(false);
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="profile-card" aria-labelledby="profile-title">
      <p className="eyebrow">Шаг 1 · О вас</p>
      <h2 id="profile-title">Ваш профиль</h2>
      <p className="muted">Эти данные помогут оценить суточную норму питания.</p>
      <form noValidate onSubmit={submit} aria-busy={busy}>
        <div className="measurements">
          {(
            [
              ['age', 'Возраст', 'лет', 'От 1 до 120, целое число', 'numeric'],
              ['height_cm', 'Рост', 'см', 'От 50 до 250 см', 'decimal'],
              ['weight_kg', 'Вес', 'кг', 'От 20 до 300 кг', 'decimal'],
            ] as const
          ).map(([key, label, unit, hint, inputMode]) => (
            <div className="field" key={key}>
              <label htmlFor={`profile-${key}`}>
                {label} <span className="field-unit">{unit}</span>
              </label>
              <input
                id={`profile-${key}`}
                name={key}
                inputMode={inputMode}
                type="text"
                maxLength={16}
                value={draft[key]}
                disabled={busy || locked}
                onChange={(event) => change(key, event.target.value)}
                aria-invalid={!!errors[key]}
                aria-describedby={`${key}-hint${errors[key] ? ` ${key}-error` : ''}`}
              />
              <p id={`${key}-hint`} className="field-hint">
                {hint}
              </p>
              {errors[key] && (
                <p id={`${key}-error`} className="field-error">
                  {errors[key]}
                </p>
              )}
            </div>
          ))}
        </div>
        <div className="field">
          <label htmlFor="profile-lifestyle">Образ жизни</label>
          <select
            id="profile-lifestyle"
            name="lifestyle"
            value={draft.lifestyle}
            disabled={busy || locked}
            onChange={(event) => change('lifestyle', event.target.value)}
            aria-invalid={!!errors.lifestyle}
            aria-describedby={errors.lifestyle ? 'lifestyle-error' : undefined}
          >
            <option value="">Выберите свой уровень активности</option>
            {lifestyles.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          {draft.lifestyle && (
            <p className="field-hint">
              {lifestyles.find((item) => item.value === draft.lifestyle)?.description}
            </p>
          )}
          {errors.lifestyle && (
            <p id="lifestyle-error" className="field-error">
              {errors.lifestyle}
            </p>
          )}
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button className="primary" disabled={busy || locked || !dirty}>
            {busy ? 'Сохраняем…' : 'Сохранить профиль'}
          </button>
          {dirty && (
            <button
              className="secondary"
              type="button"
              disabled={busy || locked}
              onClick={() => {
                setDraft(draftFor(profile));
                setErrors({});
                setError('');
              }}
            >
              Отменить изменения
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function GoalForm({
  base,
  token,
  onExpired,
  goal,
  ready,
  onSaved,
  locked,
  onBusyChange,
}: Connection & SaveLock & { goal: Goal | null; ready: boolean; onSaved: (goal: Goal) => void }) {
  const [selected, setSelected] = useState<GoalType | ''>(goal?.goal_type ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    setSelected(goal?.goal_type ?? '');
    setError('');
  }, [goal]);
  useEffect(() => () => request.current?.abort(), []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || locked || !ready) return;
    if (!selected) {
      setError('Выберите цель.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setBusy(true);
    onBusyChange(true);
    try {
      const saved = await updateGoal(base, token, selected, controller.signal);
      if (!controller.signal.aborted) onSaved(saved);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorText(failure));
    } finally {
      onBusyChange(false);
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="profile-card" aria-labelledby="goal-title">
      <p className="eyebrow">Шаг 2 · Ваш ориентир</p>
      <h2 id="goal-title" tabIndex={-1}>
        Выберите цель
      </h2>
      <p className="muted">Цель можно менять. Суточная норма будет пересчитана.</p>
      {!ready && <p className="notice">Сначала заполните и сохраните профиль.</p>}
      <form onSubmit={submit} aria-busy={busy}>
        <fieldset className="goal-options" disabled={busy || locked || !ready}>
          <legend className="sr-only">Ваша цель</legend>
          {goals.map((item) => (
            <label
              className={`goal-option${selected === item.value ? ' chosen' : ''}`}
              key={item.value}
            >
              <input
                type="radio"
                name="goal_type"
                value={item.value}
                checked={selected === item.value}
                onChange={() => {
                  setSelected(item.value);
                  setError('');
                }}
              />
              <span>
                <strong>{item.label}</strong>
                <small>{item.description}</small>
              </span>
            </label>
          ))}
        </fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="primary"
          disabled={busy || locked || !ready || !selected || selected === goal?.goal_type}
        >
          {busy ? 'Сохраняем…' : goal ? 'Сохранить цель' : 'Сохранить и открыть дневник'}
        </button>
      </form>
    </section>
  );
}

function NormPanel({
  norm,
  goal,
  loading,
  error,
  onRetry,
}: {
  norm: Norm | null;
  goal: Goal | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  return (
    <section className="norm-panel" aria-labelledby="norm-title">
      <div className="norm-heading">
        <div>
          <p className="eyebrow">Ваш ориентир на день</p>
          <h2 id="norm-title">Суточная норма КБЖУ</h2>
          {goal && (
            <p className="muted">{goals.find((item) => item.value === goal.goal_type)?.label}</p>
          )}
        </div>
        <span className="estimate-badge">Оценка</span>
      </div>
      {loading ? (
        <p role="status">Пересчитываем норму…</p>
      ) : error ? (
        <div role="alert">
          <p>{error}</p>
          <button className="secondary" onClick={onRetry}>
            Обновить норму
          </button>
        </div>
      ) : norm && goal ? (
        <>
          <dl className="norm-values">
            {(
              [
                ['calories', 'Калории', 'ккал'],
                ['protein', 'Белки', 'г'],
                ['fat', 'Жиры', 'г'],
                ['carbs', 'Углеводы', 'г'],
              ] as const
            ).map(([key, label, unit]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  <strong>{Math.round(norm[key])}</strong> <span>{unit}</span>
                </dd>
              </div>
            ))}
          </dl>
          <p className="field-hint">
            По сохранённому профилю, образу жизни и цели. Активность конкретного дня может изменить
            его норму. Это оценочный ориентир.
          </p>
        </>
      ) : (
        <p className="muted">Заполните профиль и выберите цель, чтобы увидеть норму.</p>
      )}
    </section>
  );
}

export default function AccountArea({
  base,
  token,
  onExpired,
  children,
}: Connection & { children: (summary: ReactNode, onBusy: (busy: boolean) => void) => ReactNode }) {
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<'diary' | 'profile'>('diary');
  const [notice, setNotice] = useState('');
  const [normLoading, setNormLoading] = useState(false);
  const [normError, setNormError] = useState('');
  const refresh = useRef<AbortController | null>(null);
  useEffect(() => () => refresh.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    Promise.all([
      getProfile(base, token, controller.signal),
      getGoal(base, token, controller.signal),
    ])
      .then(([profile, currentGoal]) => {
        if (!controller.signal.aborted) {
          setData(profile);
          setGoal(currentGoal);
          setLoading(false);
        }
      })
      .catch((failure) => {
        if (controller.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 401) onExpired();
        else {
          setError(errorText(failure));
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [base, token, onExpired, attempt]);
  const refreshNorm = useCallback(async () => {
    refresh.current?.abort();
    const controller = new AbortController();
    refresh.current = controller;
    setNormLoading(true);
    setNormError('');
    try {
      const response = await getProfile(base, token, controller.signal);
      if (!controller.signal.aborted) {
        // A norm refresh must not reset edits already being typed in the profile form.
        setData((previous) => (previous ? { ...previous, norm: response.norm } : response));
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setNormError('Цель сохранена, но норму пока не удалось загрузить. Повторите запрос.');
    } finally {
      if (!controller.signal.aborted) setNormLoading(false);
    }
  }, [base, token, onExpired]);
  if (loading || !data)
    return (
      <main className="session-state">
        <h1>Ваш профиль</h1>
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <button className="primary" onClick={() => setAttempt(attempt + 1)}>
              Попробовать снова
            </button>
          </div>
        ) : (
          <p role="status">Загружаем профиль и цель…</p>
        )}
      </main>
    );
  const ready = isComplete(data.profile);
  const onboarding = !ready || !goal;
  const showProfile = onboarding || view === 'profile';
  function profileSaved(response: ProfileResponse) {
    refresh.current?.abort();
    setNormLoading(false);
    setNormError('');
    setData(response);
    setNotice('Профиль сохранён.');
    if (!goal) requestAnimationFrame(() => document.getElementById('goal-title')?.focus());
  }
  function goalSaved(current: Goal) {
    setGoal(current);
    setNotice('Цель сохранена.');
    if (onboarding) setView('diary');
    void refreshNorm();
  }
  const summary = (
    <NormPanel
      norm={data.norm}
      goal={goal}
      loading={normLoading}
      error={normError}
      onRetry={() => {
        void refreshNorm();
      }}
    />
  );
  return (
    <>
      {!onboarding && (
        <nav className="account-nav" aria-label="Разделы аккаунта">
          <button
            className={view === 'diary' ? 'active' : ''}
            aria-current={view === 'diary' ? 'page' : undefined}
            disabled={saving}
            onClick={() => {
              setView('diary');
              setNotice('');
            }}
          >
            Дневник
          </button>
          <button
            className={view === 'profile' ? 'active' : ''}
            aria-current={view === 'profile' ? 'page' : undefined}
            disabled={saving}
            onClick={() => {
              setView('profile');
              setNotice('');
            }}
          >
            Профиль и цель
          </button>
        </nav>
      )}
      {notice && (
        <p className="notice account-notice" role="status">
          {notice}
        </p>
      )}
      {showProfile ? (
        <main className="profile-page">
          <header className="profile-heading">
            <p className="eyebrow">{onboarding ? 'Начнём с главного' : 'Личные настройки'}</p>
            <h1>{onboarding ? 'Давайте познакомимся' : 'Профиль и цель'}</h1>
            <p className="muted">
              {onboarding
                ? 'Два шага, чтобы настроить питание под себя.'
                : 'Обновляйте данные, когда меняются ваши привычки и вес.'}
            </p>
          </header>
          <div className="profile-layout">
            <ProfileForm
              base={base}
              token={token}
              onExpired={onExpired}
              profile={data.profile}
              onSaved={profileSaved}
              locked={saving}
              onBusyChange={setSaving}
            />
            <GoalForm
              base={base}
              token={token}
              onExpired={onExpired}
              goal={goal}
              ready={ready}
              onSaved={goalSaved}
              locked={saving}
              onBusyChange={setSaving}
            />
          </div>
          {ready && goal && summary}
        </main>
      ) : (
        children(summary, setSaving)
      )}
    </>
  );
}
