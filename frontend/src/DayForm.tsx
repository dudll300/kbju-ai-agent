import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from './auth';
import { draftForDay, saveDay, validateDay } from './diary';
import type { DailyRecord, DayDraft, DayErrors } from './diary';
export default function DayForm({
  base,
  locked,
  token,
  date,
  today,
  record,
  draft,
  onDraft,
  onSaved,
  onCancel,
  onBusy,
  onExpired,
}: {
  base: string;
  locked: boolean;
  token: string;
  date: string;
  today: string;
  record?: DailyRecord;
  draft: DayDraft;
  onDraft: (draft: DayDraft) => void;
  onSaved: (record: DailyRecord) => void;
  onCancel: () => void;
  onBusy: (busy: boolean) => void;
  onExpired: () => void;
}) {
  const [errors, setErrors] = useState<DayErrors>({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftForDay(record));
  function change(key: keyof DayDraft, value: string) {
    onDraft({ ...draft, [key]: value });
    setErrors((previous) => ({ ...previous, [key]: undefined }));
    setError('');
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || locked) return;
    const result = validateDay(date, today, draft);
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
    onBusy(true);
    try {
      const saved = await saveDay(base, token, date, result.value, !!record, controller.signal);
      if (!controller.signal.aborted) onSaved(saved);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else
        setError(
          failure instanceof Error
            ? failure.message
            : 'Не удалось сохранить день. Попробуйте ещё раз.',
        );
    } finally {
      onBusy(false);
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <form
      className="day-form"
      noValidate
      onSubmit={submit}
      aria-busy={busy}
      aria-label="Показатели выбранного дня"
    >
      <p className="muted">Заполните известные показатели. Пустое поле означает, что данных нет.</p>
      <div className="day-inputs">
        {(
          [
            ['weight_kg', 'Вес за день', 'кг', 'decimal'],
            ['steps', 'Шаги', 'за день', 'numeric'],
            ['pulse_min', 'Минимальный пульс', 'уд/мин', 'numeric'],
            ['pulse_avg', 'Средний пульс', 'уд/мин', 'numeric'],
            ['pulse_max', 'Максимальный пульс', 'уд/мин', 'numeric'],
          ] as const
        ).map(([key, label, unit, inputMode]) => (
          <div className="field" key={key}>
            <label htmlFor={`day-${key}`}>
              {label} <span className="field-unit">{unit}</span>
            </label>
            <input
              id={`day-${key}`}
              name={key}
              type="text"
              inputMode={inputMode}
              maxLength={32}
              value={draft[key]}
              disabled={busy || locked}
              onChange={(event) => change(key, event.target.value)}
              aria-invalid={!!errors[key]}
              aria-describedby={errors[key] ? `${key}-error` : undefined}
            />
            {errors[key] && (
              <p id={`${key}-error`} className="field-error">
                {errors[key]}
              </p>
            )}
          </div>
        ))}
      </div>
      <div className="field">
        <label htmlFor="day-wellbeing">Самочувствие</label>
        <textarea
          id="day-wellbeing"
          name="wellbeing"
          rows={3}
          maxLength={5000}
          value={draft.wellbeing}
          disabled={busy || locked}
          onChange={(event) => change('wellbeing', event.target.value)}
          aria-invalid={!!errors.wellbeing}
          aria-describedby="wellbeing-hint"
        />
        <p id="wellbeing-hint" className="field-hint">
          {draft.wellbeing.length} / 5000 символов
        </p>
        {errors.wellbeing && <p className="field-error">{errors.wellbeing}</p>}
      </div>
      {errors.date && (
        <p className="form-error" role="alert">
          {errors.date}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button className="primary" disabled={busy || locked || !dirty}>
          {busy ? 'Сохраняем…' : 'Сохранить день'}
        </button>
        <button type="button" className="secondary" disabled={busy || locked} onClick={onCancel}>
          Отменить
        </button>
      </div>
      {dirty && <p className="field-hint">Изменения ещё не сохранены.</p>}
    </form>
  );
}
