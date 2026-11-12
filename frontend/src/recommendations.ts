import { ApiError, requestJson } from './auth.ts';
export type AdviceJob = {
  id: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed';
  created_at: string;
};
export type Recipe = {
  title: string;
  description: string | null;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  ingredients: string[];
  steps: string[];
};
export type Advice = {
  summary: string;
  nutrition_advice: string[];
  activity_advice: string[];
  recipes: Recipe[];
};
export type AdviceState = {
  date: string;
  recommendation: Advice | null;
  stale: boolean;
  ai_generated: boolean;
  fallback: boolean;
  created_at: string | null;
  context_updated_at: string;
  job: AdviceJob | null;
};
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const timestamp = (v: unknown): v is string =>
  typeof v === 'string' && Number.isFinite(Date.parse(v));
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function strings(v: unknown): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'string'))
    throw new ApiError('Не удалось прочитать рекомендации.', 0);
  return v;
}
export function parseAdviceJob(v: unknown): AdviceJob {
  if (
    !object(v) ||
    typeof v.id !== 'string' ||
    !uuid.test(v.id) ||
    v.kind !== 'recommendations' ||
    !['pending', 'running', 'succeeded', 'failed'].includes(String(v.status)) ||
    !timestamp(v.created_at)
  )
    throw new ApiError('Не удалось прочитать состояние рекомендаций.', 0);
  return v as AdviceJob;
}
export function parseAdvice(v: unknown, date: string): AdviceState {
  if (
    !object(v) ||
    v.date !== date ||
    typeof v.stale !== 'boolean' ||
    typeof v.ai_generated !== 'boolean' ||
    typeof v.fallback !== 'boolean' ||
    (v.ai_generated && v.fallback) ||
    !timestamp(v.context_updated_at) ||
    !(v.created_at === null || timestamp(v.created_at))
  )
    throw new ApiError('Не удалось прочитать рекомендации выбранного дня.', 0);
  let recommendation: Advice | null = null;
  if (v.recommendation !== null) {
    const r = v.recommendation;
    if (!object(r) || typeof r.summary !== 'string' || !Array.isArray(r.recipes ?? []))
      throw new ApiError('Не удалось прочитать рекомендации.', 0);
    const recipes = ((r.recipes ?? []) as unknown[]).map((recipe) => {
      if (
        !object(recipe) ||
        typeof recipe.title !== 'string' ||
        !(recipe.description === null || typeof recipe.description === 'string') ||
        !['calories', 'protein', 'fat', 'carbs'].every(
          (key) =>
            typeof recipe[key] === 'number' && Number.isFinite(recipe[key]) && recipe[key] >= 0,
        )
      )
        throw new ApiError('Не удалось прочитать рецепт.', 0);
      return {
        ...recipe,
        ingredients: strings(recipe.ingredients),
        steps: strings(recipe.steps),
      } as Recipe;
    });
    recommendation = {
      summary: r.summary,
      nutrition_advice: strings(r.nutrition_advice),
      activity_advice: strings(r.activity_advice),
      recipes,
    };
  }
  return {
    ...v,
    recommendation,
    job: v.job === null ? null : parseAdviceJob(v.job),
  } as AdviceState;
}
export async function getAdvice(
  base: string,
  token: string,
  date: string,
  signal?: AbortSignal,
): Promise<AdviceState> {
  return parseAdvice(
    await requestJson(base, '/recommendations?date=' + encodeURIComponent(date), {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    }),
    date,
  );
}
export async function requestAdvice(
  base: string,
  token: string,
  date: string,
  id: string,
  signal?: AbortSignal,
): Promise<AdviceJob> {
  try {
    return parseAdviceJob(
      await requestJson(base, '/recommendations?' + new URLSearchParams({ date, request_id: id }), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        signal,
      }),
    );
  } catch (e) {
    if (e instanceof ApiError) {
      const messages: Record<number, string> = {
        404: 'День больше недоступен. Обновите календарь.',
        409: 'Не удалось подтвердить этот запрос рекомендаций. Обновите страницу.',
        422: 'Заполните профиль, выберите цель и добавьте хотя бы одно блюдо.',
        503: 'Рекомендации сейчас недоступны. Обновите статус перед повтором.',
      };
      if (messages[e.status]) throw new ApiError(messages[e.status]!, e.status);
    }
    throw e;
  }
}
