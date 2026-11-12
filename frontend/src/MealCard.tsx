import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from './auth';
import { mealDraft, mealFields, saveMeal, validateMeal } from './meals';
import type { Meal, MealDraft, MealKey } from './meals';
import type { DailyRecord } from './diary';
export default function MealCard({
  meal,
  date,
  base,
  token,
  locked,
  onBusy,
  onSaved,
  onExpired,
}: {
  meal: Meal;
  date: string;
  base: string;
  token: string;
  locked: boolean;
  onBusy: (busy: boolean) => void;
  onSaved: (day: DailyRecord) => void;
  onExpired: () => void;
}) {
  const [draft, setDraft] = useState<MealDraft | null>(null);
  const [errors, setErrors] = useState<Partial<Record<MealKey, string>>>({});
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  const dirty = draft && JSON.stringify(draft) !== JSON.stringify(mealDraft(meal));
  function close() {
    setDraft(null);
    setError('');
    setErrors({});
    requestAnimationFrame(() => editButton.current?.focus());
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || busy || locked) return;
    const result = validateMeal(draft);
    setErrors(result.errors);
    setError('');
    setNotice('');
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
      const day = await saveMeal(base, token, date, meal.id, result.value, controller.signal);
      if (!controller.signal.aborted) {
        onSaved(day);
        close();
        setNotice('Блюдо сохранено. Итоги дня пересчитаны.');
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else
        setError(
          failure instanceof Error
            ? failure.message
            : 'Не удалось сохранить блюдо. Повторите попытку.',
        );
    } finally {
      onBusy(false);
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <li className="meal-result" data-meal-id={meal.id}>
      <div>
        <strong>{meal.dish_name}</strong>
        <span className="meal-source">{meal.is_manual ? 'Вручную' : 'Оценка ИИ'}</span>
      </div>
      <p>
        {meal.weight_g} г · {meal.calories} ккал
      </p>
      <p className="field-hint">
        Белки {meal.protein} г · Жиры {meal.fat} г · Углеводы {meal.carbs} г
      </p>
      {draft ? (
        <form
          className="meal-form"
          aria-label={`Правка блюда: ${meal.dish_name}`}
          noValidate
          aria-busy={busy}
          onSubmit={submit}
        >
          <p className="field-hint">
            Все значения — для всей порции, не на 100 г. При изменении массы укажите соответствующие
            КБЖУ: автоматически они не масштабируются.
          </p>
          <div className="day-inputs">
            {mealFields.map(([key, label, unit]) => {
              const id = `meal-${meal.id}-${key}`;
              return (
                <div className="field" key={key}>
                  <label htmlFor={id}>
                    {label}, {unit}
                  </label>
                  <input
                    id={id}
                    name={key}
                    inputMode="decimal"
                    maxLength={32}
                    value={draft[key]}
                    disabled={locked || busy}
                    aria-invalid={!!errors[key]}
                    aria-describedby={errors[key] ? id + '-error' : undefined}
                    onChange={(event) => {
                      setDraft({ ...draft, [key]: event.target.value });
                      setErrors((previous) => ({
                        ...previous,
                        [key]: undefined,
                      }));
                      setError('');
                    }}
                  />
                  {errors[key] && (
                    <span id={id + '-error'} className="field-error">
                      {errors[key]}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <p className="field-hint">Черновик правки хранится до смены дня или ухода со страницы.</p>
          <div className="form-actions">
            <button className="primary" disabled={busy || locked || !dirty}>
              {busy ? 'Сохраняем блюдо…' : 'Сохранить блюдо'}
            </button>
            <button type="button" className="secondary" disabled={busy || locked} onClick={close}>
              Отменить правку
            </button>
          </div>
        </form>
      ) : (
        <button
          ref={editButton}
          className="text-button"
          disabled={locked}
          onClick={() => {
            setDraft(mealDraft(meal));
            setNotice('');
          }}
        >
          Исправить блюдо
        </button>
      )}
      {notice && (
        <p className="field-hint" role="status">
          {notice}
        </p>
      )}
    </li>
  );
}
