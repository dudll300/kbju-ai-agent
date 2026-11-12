import { ApiError, requestJson } from './auth.ts';

export const lifestyles = [
  {
    value: 'sedentary',
    label: 'Малоподвижный',
    description: 'В основном сижу, почти без тренировок',
  },
  { value: 'light', label: 'Лёгкая активность', description: 'Прогулки и редкие тренировки' },
  {
    value: 'moderate',
    label: 'Умеренная активность',
    description: 'Регулярные прогулки и тренировки',
  },
  { value: 'active', label: 'Активный', description: 'Много движения и частые тренировки' },
  {
    value: 'very_active',
    label: 'Очень активный',
    description: 'Интенсивные нагрузки почти каждый день',
  },
] as const;
export const goals = [
  {
    value: 'lose_weight',
    label: 'Снизить вес',
    description: 'Постепенно двигаться к меньшему весу',
  },
  {
    value: 'gain_muscle',
    label: 'Набрать мышечную массу',
    description: 'Поддерживать рост мышц питанием',
  },
  { value: 'maintain', label: 'Поддерживать вес', description: 'Сохранять привычный вес и баланс' },
  {
    value: 'cardio_health',
    label: 'Здоровье сердца и сосудов',
    description: 'Уделять внимание питанию и активности',
  },
] as const;
export type Lifestyle = (typeof lifestyles)[number]['value'];
export type GoalType = (typeof goals)[number]['value'];
export type Profile = {
  age: number | null;
  height_cm: number | null;
  weight_kg: number | null;
  lifestyle: Lifestyle | null;
};
export type CompleteProfile = {
  age: number;
  height_cm: number;
  weight_kg: number;
  lifestyle: Lifestyle;
};
export type Norm = {
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  estimated: boolean;
};
export type Goal = { id: number; goal_type: GoalType };
export type ProfileResponse = { profile: Profile; norm: Norm | null };
export type ProfileDraft = { age: string; height_cm: string; weight_kg: string; lifestyle: string };
export type ProfileErrors = Partial<Record<keyof ProfileDraft, string>>;
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const numberOrNull = (value: unknown) =>
  value === null || (typeof value === 'number' && Number.isFinite(value));

export function parseProfile(data: unknown): ProfileResponse {
  if (!object(data) || !object(data.profile))
    throw new ApiError('Не удалось прочитать профиль. Попробуйте ещё раз.', 0);
  const profile = data.profile;
  if (
    !['age', 'height_cm', 'weight_kg'].every((key) => numberOrNull(profile[key])) ||
    (profile.lifestyle !== null && !lifestyles.some((item) => item.value === profile.lifestyle))
  ) {
    throw new ApiError('Не удалось прочитать профиль. Попробуйте ещё раз.', 0);
  }
  const norm = data.norm;
  if (
    norm !== null &&
    (!object(norm) ||
      !['calories', 'protein', 'fat', 'carbs'].every(
        (key) => typeof norm[key] === 'number' && Number.isFinite(norm[key]) && norm[key] >= 0,
      ))
  )
    throw new ApiError('Не удалось прочитать суточную норму.', 0);
  return { profile: profile as Profile, norm: norm as Norm | null };
}
export function parseGoal(data: unknown): Goal | null {
  if (data === null) return null;
  if (
    !object(data) ||
    typeof data.id !== 'number' ||
    !goals.some((item) => item.value === data.goal_type)
  )
    throw new ApiError('Не удалось прочитать цель. Попробуйте ещё раз.', 0);
  return data as Goal;
}
export function draftFor(profile: Profile): ProfileDraft {
  return {
    age: profile.age?.toString() ?? '',
    height_cm: profile.height_cm?.toString() ?? '',
    weight_kg: profile.weight_kg?.toString() ?? '',
    lifestyle: profile.lifestyle ?? '',
  };
}
export function validateProfile(draft: ProfileDraft): {
  value: CompleteProfile | null;
  errors: ProfileErrors;
} {
  const errors: ProfileErrors = {};
  const values: Record<string, number> = {};
  for (const [key, label, min, max] of [
    ['age', 'возраст', 1, 120],
    ['height_cm', 'рост', 50, 250],
    ['weight_kg', 'вес', 20, 300],
  ] as const) {
    const raw = draft[key].trim();
    const value = Number(raw.replace(',', '.'));
    if (!raw) errors[key] = `Укажите ${label}.`;
    else if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(raw) || !Number.isFinite(value))
      errors[key] = 'Введите число.';
    else if (key === 'age' && !Number.isInteger(value))
      errors[key] = 'Возраст должен быть целым числом.';
    else if (value < min || value > max) errors[key] = `Допустимый диапазон: от ${min} до ${max}.`;
    else values[key] = value;
  }
  if (!lifestyles.some((item) => item.value === draft.lifestyle))
    errors.lifestyle = 'Выберите образ жизни.';
  return {
    value: Object.keys(errors).length
      ? null
      : {
          age: values.age!,
          height_cm: values.height_cm!,
          weight_kg: values.weight_kg!,
          lifestyle: draft.lifestyle as Lifestyle,
        },
    errors,
  };
}
export function isComplete(profile: Profile): boolean {
  return validateProfile(draftFor(profile)).value !== null;
}
export async function getProfile(
  base: string,
  token: string,
  signal?: AbortSignal,
): Promise<ProfileResponse> {
  return parseProfile(
    await requestJson(base, '/profile', { headers: { Authorization: `Bearer ${token}` }, signal }),
  );
}
export async function getGoal(
  base: string,
  token: string,
  signal?: AbortSignal,
): Promise<Goal | null> {
  const data = await requestJson(base, '/goals', {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (!object(data) || !('active_goal' in data))
    throw new ApiError('Не удалось прочитать цель.', 0);
  return parseGoal(data.active_goal);
}
export async function updateProfile(
  base: string,
  token: string,
  profile: CompleteProfile,
  signal?: AbortSignal,
): Promise<ProfileResponse> {
  return parseProfile(
    await requestJson(base, '/profile', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(profile),
      signal,
    }),
  );
}
export async function updateGoal(
  base: string,
  token: string,
  goal: GoalType,
  signal?: AbortSignal,
): Promise<Goal> {
  const result = parseGoal(
    await requestJson(base, '/goals', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal_type: goal }),
      signal,
    }),
  );
  if (result === null) throw new ApiError('Не удалось подтвердить сохранение цели.', 0);
  return result;
}
