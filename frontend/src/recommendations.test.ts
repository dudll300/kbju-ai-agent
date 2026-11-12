import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { ApiError } from './auth.ts';
import { getAdvice, parseAdvice, requestAdvice } from './recommendations.ts';
const id = '12345678-1234-4234-8234-123456789012',
  date = '2026-11-12';
const job = { id, kind: 'recommendations', status: 'pending', created_at: '2026-11-12T10:00:00Z' };
const state = {
  date,
  recommendation: null,
  stale: false,
  ai_generated: false,
  fallback: false,
  created_at: null,
  context_updated_at: '2026-11-12T10:00:00Z',
  job: null,
};
afterEach(() => mock.restoreAll());
test('пустое состояние и статусы фонового запроса читаются отдельно от фото', () => {
  assert.equal(parseAdvice(state, date).recommendation, null);
  assert.equal(parseAdvice({ ...state, job }, date).job?.status, 'pending');
  assert.throws(() => parseAdvice({ ...state, job: { ...job, kind: 'photos' } }, date), ApiError);
});
test('советы, рецепты и резервный результат сохраняют текст без HTML-преобразований', () => {
  const recipe = {
    title: '<script>recipe</script>',
    description: null,
    calories: 120.5,
    protein: 10,
    fat: 2,
    carbs: 15,
    ingredients: ['рис'],
    steps: ['Сварить'],
  };
  const data = {
    ...state,
    created_at: job.created_at,
    fallback: true,
    stale: true,
    recommendation: {
      summary: '<b>advice</b>',
      nutrition_advice: ['белок'],
      activity_advice: ['шаги'],
      recipes: [recipe],
    },
  };
  const parsed = parseAdvice(data, date);
  assert.equal(parsed.fallback, true);
  assert.equal(parsed.stale, true);
  assert.equal(parsed.recommendation?.summary, '<b>advice</b>');
  assert.deepEqual(parsed.recommendation?.recipes, [recipe]);
});
test('старый сохранённый summary допускается без массивов', () => {
  assert.deepEqual(
    parseAdvice(
      { ...state, recommendation: { summary: 'старый совет' }, created_at: job.created_at },
      date,
    ).recommendation,
    { summary: 'старый совет', nutrition_advice: [], activity_advice: [], recipes: [] },
  );
});
test('чужая дата, неизвестный статус, неверный рецепт и противоречивый источник отклоняются', () => {
  for (const value of [
    { ...state, date: '2026-11-11' },
    { ...state, ai_generated: true, fallback: true },
    { ...state, job: { ...job, status: 'unknown' } },
    { ...state, context_updated_at: 'bad' },
    { ...state, recommendation: { summary: 'x', recipes: [{ title: 'bad', calories: NaN }] } },
    { ...state, recommendation: { summary: 'x', nutrition_advice: [1] } },
  ])
    assert.throws(() => parseAdvice(value, date), ApiError);
});
test('GET включает дату и авторизацию; POST сохраняет UUID повтора и не отправляет персональный контекст из браузера', async () => {
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer jwt');
    if (init.method === 'POST') {
      assert.equal(new URL(url).searchParams.get('request_id'), id);
      assert.equal(init.body, undefined);
      return new Response(JSON.stringify(job));
    }
    assert.equal(new URL(url).searchParams.get('date'), date);
    return new Response(JSON.stringify(state));
  });
  assert.deepEqual(await getAdvice('http://api', 'jwt', date), state);
  assert.equal((await requestAdvice('http://api', 'jwt', date, id)).id, id);
});
test('ошибки рекомендаций не получают сообщения регистрации, 401 сохраняет сигнал выхода', async () => {
  for (const status of [401, 404, 409, 422, 503]) {
    const stub = mock.method(globalThis, 'fetch', async () => new Response('{}', { status }));
    await assert.rejects(
      requestAdvice('', 'jwt', date, id),
      (e: unknown) =>
        e instanceof ApiError && e.status === status && !e.message.includes('email уже'),
    );
    stub.mock.restore();
  }
});
