import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { draftForDay, getDiary, parseRecord, saveDay, validateDay } from './diary.ts';
afterEach(() => mock.restoreAll());
const blank = draftForDay();
const record = {
  id: 1,
  date: '2026-11-11',
  updated_at: '2026-11-11T10:00:00.000000+00:00',
  weight_kg: 72.5,
  steps: 0,
  pulse_min: 50,
  pulse_avg: 70,
  pulse_max: 100,
  wellbeing: 'Хорошо',
  meals: [],
  statistics: {
    consumed: { calories: 0, protein: 0, fat: 0, carbs: 0 },
    norm: { calories: 2000, protein: 100, fat: 60, carbs: 250 },
    balance: { calories: 2000, protein: 100, fat: 60, carbs: 250 },
  },
};
const day = '2026-11-11';
test('ноль шагов сохраняется и не превращается в пустое поле', () => {
  assert.equal(draftForDay(record).steps, '0');
  assert.equal(validateDay(day, day, { ...blank, steps: '0' }).value?.steps, 0);
});
test('неизвестные показатели остаются null, дробный вес с запятой становится числом', () => {
  assert.deepEqual(
    validateDay(day, day, { ...blank, weight_kg: '72,5', wellbeing: '  Хорошо  ' }).value,
    {
      weight_kg: 72.5,
      steps: null,
      pulse_min: null,
      pulse_avg: null,
      pulse_max: null,
      wellbeing: 'Хорошо',
    },
  );
});
test('дневной вес отделён от диапазона веса профиля', () => {
  assert.equal(validateDay(day, day, { ...blank, weight_kg: '19.5' }).value?.weight_kg, 19.5);
});
test('отрицательные, нецелые и слишком большие показатели отклоняются', () => {
  for (const [key, value] of [
    ['steps', '-1'],
    ['steps', '1.5'],
    ['steps', '2147483648'],
    ['pulse_avg', '0'],
    ['pulse_min', '1,5'],
    ['pulse_max', '2147483648'],
    ['weight_kg', '0'],
    ['weight_kg', 'NaN'],
    ['weight_kg', 'Infinity'],
  ])
    assert.equal(validateDay(day, day, { ...blank, [key]: value }).value, null, `${key}=${value}`);
});
test('порядок пульса проверяется также для двух заполненных показателей', () => {
  for (const fields of [
    { pulse_min: '100', pulse_avg: '70' },
    { pulse_avg: '90', pulse_max: '80' },
    { pulse_min: '100', pulse_max: '80' },
  ])
    assert.equal(validateDay(day, day, { ...blank, ...fields }).value, null);
  assert(
    validateDay(day, day, { ...blank, pulse_min: '70', pulse_avg: '70', pulse_max: '70' }).value,
  );
});
test('будущая дата и несуществующий день не принимаются', () => {
  for (const bad of ['2026-11-12', '2026-02-30', 'not-a-date'])
    assert(validateDay(bad, day, blank).errors.date);
  assert.equal(validateDay('2026-11-10', day, blank).errors.date, undefined);
});
test('длинное самочувствие не обрезается молча', () => {
  assert.equal(validateDay(day, day, { ...blank, wellbeing: 'x'.repeat(5001) }).value, null);
});
test('создание передаёт дату, обновление адресует конкретный день и очищает поля null', async () => {
  const calls: { url: unknown; init?: RequestInit }[] = [];
  mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    calls.push({ url, init });
    return Response.json(record);
  });
  const values = validateDay(day, day, { ...blank, steps: '0' }).value!;
  await saveDay('https://api.example', 'token', day, values, false);
  await saveDay('https://api.example', 'token', day, values, true);
  assert.equal(calls[0].url, 'https://api.example/daily-records');
  assert.equal(calls[0].init!.method, 'POST');
  assert.equal(JSON.parse(calls[0].init!.body as string).date, day);
  assert.equal(calls[1].url, 'https://api.example/daily-records/' + day);
  assert.equal(calls[1].init!.method, 'PUT');
  assert.deepEqual(JSON.parse(calls[1].init!.body as string), values);
  assert.equal((calls[1].init!.headers as Record<string, string>).Authorization, 'Bearer token');
});
test('дата календаря берётся с сервера, повреждённые записи не рисуются', async () => {
  mock.method(globalThis, 'fetch', async () =>
    Response.json({ records: [record], today: day, timezone: 'Asia/Yekaterinburg' }),
  );
  assert.deepEqual(await getDiary('https://api.example', 'token'), {
    records: [record],
    today: day,
    timezone: 'Asia/Yekaterinburg',
  });
  assert.throws(() => parseRecord({ ...record, statistics: { consumed: {} } }));
  assert.throws(() => parseRecord({ ...record, pulse_min: '50' }));
});
test('другая дата и конфликт не выдаются за успешное сохранение', async () => {
  const wrong = mock.method(globalThis, 'fetch', async () =>
    Response.json({ ...record, date: '2026-11-10' }),
  );
  await assert.rejects(
    saveDay('https://api.example', 'token', day, validateDay(day, day, blank).value!, true),
    /другой даты/,
  );
  wrong.mock.restore();
  mock.method(globalThis, 'fetch', async () => new Response(null, { status: 409 }));
  await assert.rejects(
    saveDay('https://api.example', 'token', day, validateDay(day, day, blank).value!, false),
    /День уже создан/,
  );
});
