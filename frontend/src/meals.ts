import { ApiError, requestJson } from './auth.ts';
import { parseRecord } from './diary.ts';
import type { DailyRecord } from './diary.ts';
export type Meal = DailyRecord['meals'][number];
export const mealFields = [
  ['weight_g', 'Масса порции', 'г', 10000],
  ['calories', 'Калорийность', 'ккал', 10000],
  ['protein', 'Белки', 'г', 1000],
  ['fat', 'Жиры', 'г', 1000],
  ['carbs', 'Углеводы', 'г', 1000],
] as const;
export type MealKey = (typeof mealFields)[number][0];
export type MealDraft = Record<MealKey, string>;
export type MealValues = Record<MealKey, number>;
export function mealDraft(meal: Meal): MealDraft {
  return Object.fromEntries(mealFields.map(([key]) => [key, String(meal[key])])) as MealDraft;
}
export function validateMeal(draft: MealDraft): {
  errors: Partial<Record<MealKey, string>>;
  value?: MealValues;
} {
  const errors: Partial<Record<MealKey, string>> = {};
  const value = {} as MealValues;
  for (const [key, , , max] of mealFields) {
    const text = draft[key].trim().replace(',', '.');
    const n = Number(text);
    if (
      !/^\d+(?:\.\d+)?$/.test(text) ||
      !Number.isFinite(n) ||
      n > max ||
      (key === 'weight_g' ? n <= 0 : n < 0)
    )
      errors[key] =
        key === 'weight_g'
          ? 'Введите массу больше 0 и не больше 10 000 г.'
          : `Введите число от 0 до ${max}.`;
    else value[key] = n;
  }
  return Object.keys(errors).length ? { errors } : { errors, value };
}
export async function saveMeal(
  base: string,
  token: string,
  date: string,
  id: number,
  value: MealValues,
  signal?: AbortSignal,
): Promise<DailyRecord> {
  try {
    const data = await requestJson(base, '/meals/' + id, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(value),
      signal,
    });
    if (typeof data !== 'object' || data === null || !('day' in data))
      throw new ApiError('Не удалось подтвердить сохранение блюда. Обновите календарь.', 0);
    const day = parseRecord(data.day);
    const meal = day.meals.find((meal) => meal.id === id);
    if (day.date !== date || !meal || !meal.is_manual)
      throw new ApiError('Не удалось подтвердить сохранение блюда. Обновите календарь.', 0);
    return day;
  } catch (failure) {
    if (failure instanceof ApiError && failure.status === 404)
      throw new ApiError('Блюдо больше недоступно. Обновите календарь.', 404);
    if (failure instanceof ApiError && failure.status === 422)
      throw new ApiError('Проверьте массу и КБЖУ блюда.', 422);
    throw failure;
  }
}
