import { ApiError, requestJson } from './auth.ts';
export type Nutrition = { calories: number; protein: number; fat: number; carbs: number };
export type DailyRecord = {
  id: number;
  date: string;
  updated_at: string;
  weight_kg: number | null;
  steps: number | null;
  pulse_min: number | null;
  pulse_avg: number | null;
  pulse_max: number | null;
  wellbeing: string | null;
  meals: {
    id: number;
    dish_name: string;
    calories: number;
    weight_g: number;
    protein: number;
    fat: number;
    carbs: number;
    meal_type: string | null;
    is_manual: boolean;
    photo_url: string | null;
  }[];
  statistics: { consumed: Nutrition; norm: Nutrition | null; balance: Nutrition | null };
};
export type DayDraft = {
  weight_kg: string;
  steps: string;
  pulse_min: string;
  pulse_avg: string;
  pulse_max: string;
  wellbeing: string;
};
export type DayValues = {
  weight_kg: number | null;
  steps: number | null;
  pulse_min: number | null;
  pulse_avg: number | null;
  pulse_max: number | null;
  wellbeing: string | null;
};
export type DayErrors = Partial<Record<keyof DayDraft | 'date', string>>;
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function nutrition(value: unknown): value is Nutrition {
  return (
    object(value) &&
    ['calories', 'protein', 'fat', 'carbs'].every(
      (key) => typeof value[key] === 'number' && Number.isFinite(value[key]),
    )
  );
}
export function parseRecord(value: unknown): DailyRecord {
  if (
    !object(value) ||
    typeof value.id !== 'number' ||
    typeof value.updated_at !== 'string' ||
    !Number.isFinite(Date.parse(value.updated_at)) ||
    !validDate(value.date) ||
    !['weight_kg', 'steps', 'pulse_min', 'pulse_avg', 'pulse_max'].every(
      (key) =>
        value[key] === null || (typeof value[key] === 'number' && Number.isFinite(value[key])),
    ) ||
    !(value.wellbeing === null || typeof value.wellbeing === 'string') ||
    !Array.isArray(value.meals) ||
    !value.meals.every(
      (meal) =>
        object(meal) &&
        typeof meal.id === 'number' &&
        typeof meal.dish_name === 'string' &&
        ['calories', 'weight_g', 'protein', 'fat', 'carbs'].every(
          (key) => typeof meal[key] === 'number' && Number.isFinite(meal[key]) && meal[key] >= 0,
        ) &&
        typeof meal.is_manual === 'boolean' &&
        (meal.photo_url === null || typeof meal.photo_url === 'string'),
    ) ||
    !object(value.statistics) ||
    !nutrition(value.statistics.consumed) ||
    !(value.statistics.norm === null || nutrition(value.statistics.norm)) ||
    !(value.statistics.balance === null || nutrition(value.statistics.balance))
  )
    throw new ApiError('Не удалось прочитать запись дня. Попробуйте ещё раз.', 0);
  return value as DailyRecord;
}
export function draftForDay(record?: DailyRecord): DayDraft {
  return {
    weight_kg: record?.weight_kg?.toString() ?? '',
    steps: record?.steps?.toString() ?? '',
    pulse_min: record?.pulse_min?.toString() ?? '',
    pulse_avg: record?.pulse_avg?.toString() ?? '',
    pulse_max: record?.pulse_max?.toString() ?? '',
    wellbeing: record?.wellbeing ?? '',
  };
}
export function validateDay(
  day: string,
  today: string,
  draft: DayDraft,
): { value: DayValues | null; errors: DayErrors } {
  const errors: DayErrors = {};
  const values: Record<string, number | null> = {};
  if (!validDate(day) || !validDate(today)) errors.date = 'Выберите корректную дату.';
  else if (day > today) errors.date = 'Нельзя заполнять будущую дату.';
  for (const key of ['weight_kg', 'steps', 'pulse_min', 'pulse_avg', 'pulse_max'] as const) {
    const raw = draft[key].trim();
    if (!raw) {
      values[key] = null;
      continue;
    }
    const number = Number(raw.replace(',', '.'));
    if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(raw) || !Number.isFinite(number))
      errors[key] = 'Введите число.';
    else if (key !== 'weight_kg' && !Number.isInteger(number)) errors[key] = 'Введите целое число.';
    else if (key === 'steps' && number < 0) errors[key] = 'Шаги не могут быть отрицательными.';
    else if (key !== 'steps' && number <= 0) errors[key] = 'Значение должно быть больше нуля.';
    else if (key !== 'weight_kg' && number > 2147483647) errors[key] = 'Число слишком большое.';
    else values[key] = number;
  }
  for (const [lower, upper] of [
    ['pulse_min', 'pulse_avg'],
    ['pulse_avg', 'pulse_max'],
    ['pulse_min', 'pulse_max'],
  ] as const) {
    if (values[lower] != null && values[upper] != null && values[lower]! > values[upper]!)
      errors[upper] = 'Пульс должен удовлетворять условию: минимум ≤ средний ≤ максимум.';
  }
  if (draft.wellbeing.length > 5000) errors.wellbeing = 'Не больше 5000 символов.';
  return {
    value: Object.keys(errors).length
      ? null
      : ({ ...values, wellbeing: draft.wellbeing.trim() || null } as DayValues),
    errors,
  };
}
export async function getDiary(
  base: string,
  token: string,
  signal?: AbortSignal,
): Promise<{ records: DailyRecord[]; today: string; timezone: string }> {
  const data = await requestJson(base, '/daily-records', {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (
    !object(data) ||
    !Array.isArray(data.records) ||
    !validDate(data.today) ||
    typeof data.timezone !== 'string'
  )
    throw new ApiError('Не удалось загрузить календарь. Попробуйте ещё раз.', 0);
  return { records: data.records.map(parseRecord), today: data.today, timezone: data.timezone };
}
export async function saveDay(
  base: string,
  token: string,
  day: string,
  values: DayValues,
  existing: boolean,
  signal?: AbortSignal,
): Promise<DailyRecord> {
  try {
    const response = await requestJson(
      base,
      existing ? '/daily-records/' + day : '/daily-records',
      {
        method: existing ? 'PUT' : 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(existing ? values : { date: day, ...values }),
        signal,
      },
    );
    const record = parseRecord(response);
    if (record.date !== day)
      throw new ApiError('Сервер вернул запись другой даты. Обновите дневник.', 0);
    return record;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409)
      throw new ApiError(
        'День уже создан другим запросом. Обновите дневник перед сохранением.',
        409,
      );
    if (error instanceof ApiError && error.status === 404)
      throw new ApiError('Запись больше не существует. Обновите дневник.', 404);
    if (error instanceof ApiError && error.status === 400)
      throw new ApiError(
        'Сервер отклонил дату. Обновите календарь и проверьте выбранный день.',
        400,
      );
    throw error;
  }
}

/** Ignore a delayed job response that predates a confirmed edit of the day. */
export function newerRecord(current: DailyRecord | undefined, incoming: DailyRecord): DailyRecord {
  return current && current.updated_at > incoming.updated_at ? current : incoming;
}
