import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { ApiError } from './auth.ts';
import { mealDraft, saveMeal, validateMeal } from './meals.ts';
const meal = {
  id: 4,
  dish_name: 'Рис',
  weight_g: 100.5,
  calories: 0,
  protein: 0,
  fat: 0,
  carbs: 0,
  meal_type: 'lunch',
  is_manual: true,
  photo_url: null,
};
const day = {
  id: 1,
  date: '2026-11-12',
  updated_at: '2026-11-12T12:00:00Z',
  weight_kg: 80,
  steps: 0,
  pulse_min: null,
  pulse_avg: null,
  pulse_max: null,
  wellbeing: null,
  meals: [meal],
  statistics: {
    consumed: { calories: 0, protein: 0, fat: 0, carbs: 0 },
    norm: null,
    balance: null,
  },
};
afterEach(() => mock.restoreAll());
test('дробные значения с запятой и нулевые КБЖУ допустимы', () => {
  assert.equal(mealDraft(meal).weight_g, '100.5');
  assert.deepEqual(validateMeal({ ...mealDraft(meal), weight_g: ' 125,25 ' }).value, {
    weight_g: 125.25,
    calories: 0,
    protein: 0,
    fat: 0,
    carbs: 0,
  });
});
test('пустые, отрицательные, бесконечные значения и превышение границ отклоняются', () => {
  const draft = mealDraft(meal);
  for (const v of ['', ' ', '0', '-1', 'Infinity', 'NaN', '10001', '1e3', '1,2,3'])
    assert.ok(validateMeal({ ...draft, weight_g: v }).errors.weight_g);
  for (const key of ['calories', 'protein', 'fat', 'carbs'] as const) {
    for (const v of ['', '-1', 'NaN', 'Infinity', key === 'calories' ? '10001' : '1001'])
      assert.ok(validateMeal({ ...draft, [key]: v }).errors[key]);
  }
  assert.ok(
    validateMeal({
      weight_g: '10000',
      calories: '10000',
      protein: '1000',
      fat: '1000',
      carbs: '1000',
    }).value,
  );
});
test('PUT содержит только массу/КБЖУ и авторизацию; результат — весь день', async () => {
  const value = validateMeal(mealDraft(meal)).value!;
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'http://api/meals/4');
    assert.equal(init.method, 'PUT');
    assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer jwt');
    assert.deepEqual(JSON.parse(init.body as string), value);
    assert.ok(init.signal);
    return new Response(JSON.stringify({ day }));
  });
  assert.deepEqual(await saveMeal('http://api/', 'jwt', day.date, 4, value), day);
});
test('чужая дата, другое блюдо и неподтверждённая ручная правка не принимаются', async () => {
  for (const bad of [
    { ...day, date: '2026-11-11' },
    { ...day, meals: [] },
    { ...day, meals: [{ ...meal, is_manual: false }] },
  ]) {
    const stub = mock.method(
      globalThis,
      'fetch',
      async () => new Response(JSON.stringify({ day: bad })),
    );
    await assert.rejects(
      saveMeal('', 'jwt', day.date, 4, validateMeal(mealDraft(meal)).value!),
      ApiError,
    );
    stub.mock.restore();
  }
});
test('401 сохраняет статус; 404/422 показывают сообщение блюда, 503 допускает повтор', async () => {
  for (const status of [401, 404, 422, 503]) {
    const stub = mock.method(globalThis, 'fetch', async () => new Response('{}', { status }));
    await assert.rejects(
      saveMeal('', 'jwt', day.date, 4, validateMeal(mealDraft(meal)).value!),
      (e: unknown) =>
        e instanceof ApiError &&
        e.status === status &&
        (status !== 404 || e.message.includes('Блюдо')) &&
        !e.message.includes('email уже'),
    );
    stub.mock.restore();
  }
});
