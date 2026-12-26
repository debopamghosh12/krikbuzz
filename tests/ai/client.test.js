import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBudget } from '../../server/ai/budget.js';
import { createAi, warmUpAi } from '../../server/ai/client.js';
import { loadAiConfig } from '../../server/config.js';
import { aiSettings, startFakeAi } from '../helpers/fake-ai.js';

let fake;
let errors;
// The first fetch of a process loads a lot of code, which can take longer than the
// short time limits below. The server warms up at startup for the same reason.
beforeAll(async () => {
  const first = await startFakeAi(() => ({}));
  await fetch(first.settings.gemini.baseUrl).catch(() => {});
  await first.close();
});
beforeEach(async () => {
  fake = await startFakeAi(() => ({ word: 'hello' }));
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake.close();
});

const REQUEST = {
  system: 'Say a word.',
  input: { text: 'private words' },
  schema: { type: 'object' },
  check: (answer) => (typeof answer?.word === 'string' ? answer.word : null),
  timeoutMs: 600,
};
const providers = () => fake.requests.map((r) => r.provider);
const models = () => fake.requests.map((r) => r.body.model);

it('sends instructions and data apart, and returns the checked value', async () => {
  expect(await createAi(fake.settings).ask('chat', REQUEST)).toBe('hello');
  const [{ provider, body, authorization }] = fake.requests;
  expect([provider, authorization]).toEqual(['gemini', 'Bearer gemini-key']);
  expect(body).toMatchObject({
    model: 'flash-chat',
    reasoning_effort: 'minimal',
    messages: [
      { role: 'system', content: 'Say a word.' },
      { role: 'user', content: '{"text":"private words"}' },
    ],
    response_format: { type: 'json_schema', json_schema: { strict: true, schema: { type: 'object' } } },
  });
});

it('commentary and chat use different models with their own budgets', async () => {
  const ai = createAi({ ...fake.settings, gemini: { ...fake.settings.gemini, perDay: 1 }, groq: fake.settings.groq });
  expect(await ai.ask('commentary', REQUEST)).toBe('hello');
  expect(await ai.ask('commentary', REQUEST)).toBeNull(); // used up, and never asks Groq
  expect(await ai.ask('chat', REQUEST)).toBe('hello');
  expect(models()).toEqual(['flash-lite', 'flash-chat']);
});

it.each([
  ['an HTTP error', { status: 500 }],
  ['text that is not JSON', 'Sure! Here is your word'],
  ['JSON of the wrong shape', { other: 1 }],
  ['no answer in time', 'hang'],
])('falls back to Groq after %s', async (_name, reply) => {
  fake.answer = (_body, provider) => (provider === 'gemini' ? reply : { word: 'groq' });
  const started = Date.now();
  expect(await createAi(fake.settings).ask('chat', REQUEST)).toBe('groq');
  expect(providers()).toEqual(['gemini', 'groq']);
  expect(Date.now() - started).toBeLessThan(600);
});

it('tries Gemini, then gpt-oss-20b, then gpt-oss-120b, each within its share of the time', async () => {
  const times = [];
  fake.answer = ({ model }) => {
    times.push(Date.now());
    return model === 'oss-120b' ? { word: 'last' } : 'hang';
  };
  expect(await createAi(fake.settings).ask('chat', { ...REQUEST, timeoutMs: 1_200 })).toBe('last');
  expect(models()).toEqual(['flash-chat', 'oss-20b', 'oss-120b']);
  expect(times[1] - times[0]).toBeGreaterThan(550); // half of 1200
  expect(times[1] - times[0]).toBeLessThan(750);
  expect(times[2] - times[1]).toBeGreaterThan(250); // half of the rest
  expect(times[2] - times[1]).toBeLessThan(450);
});

it('skips gpt-oss-20b at once when it is paused or out of budget', async () => {
  fake.answer = ({ model }) => ({ 'flash-chat': { status: 500 }, 'oss-20b': { status: 429 }, 'oss-120b': { word: 'last' } })[model];
  const paused = createAi(fake.settings);
  await paused.ask('chat', REQUEST);
  fake.requests.length = 0;
  expect(await paused.ask('chat', REQUEST)).toBe('last');
  expect(models()).toEqual(['flash-chat', 'oss-120b']);

  // Each Groq model has a budget of its own.
  fake.answer = ({ model }) => (model === 'flash-chat' ? { status: 500 } : { word: model });
  const small = createAi({ ...fake.settings, groq: { ...fake.settings.groq, perDay: 1 } });
  const answers = [];
  for (let i = 0; i < 3; i += 1) answers.push(await small.ask('chat', REQUEST));
  expect(answers).toEqual(['oss-20b', 'oss-120b', null]);
});

it('is null, on time, when nothing answers, when all are down and without keys', async () => {
  fake.answer = () => 'hang';
  const ai = createAi(fake.settings);
  const started = Date.now();
  expect(await ai.ask('chat', REQUEST)).toBeNull();
  expect(Date.now() - started).toBeLessThan(900);
  const down = { apiKey: 'k', baseUrl: 'http://localhost:1' };
  expect(await createAi(aiSettings({ gemini: down, groq: down })).ask('chat', REQUEST)).toBeNull();
  expect(await createAi(aiSettings()).ask('chat', REQUEST)).toBeNull();
});

it.each([429, 403])('pauses a model after one %i, or 3 errors in a row', async (status) => {
  fake.answer = (_body, provider) => (provider === 'gemini' ? { status } : { word: 'groq' });
  let ai = createAi(fake.settings);
  for (let i = 0; i < 3; i += 1) await ai.ask('chat', REQUEST);
  expect(providers()).toEqual(['gemini', 'groq', 'groq', 'groq']);

  fake.requests.length = 0;
  fake.answer = (_body, provider) => (provider === 'gemini' ? { status: 503 } : { word: 'groq' });
  ai = createAi(fake.settings);
  for (let i = 0; i < 5; i += 1) await ai.ask('chat', REQUEST);
  expect(providers().filter((p) => p === 'gemini')).toHaveLength(3);
});

it('never logs keys, prompts or answers', async () => {
  for (const reply of [{ status: 401 }, 'private words', { word: 7, note: 'private words' }, 'hang']) {
    fake.answer = () => reply;
    await createAi(fake.settings).ask('chat', REQUEST);
  }
  const log = JSON.stringify(errors.mock.calls);
  expect(errors).toHaveBeenCalledTimes(12);
  for (const secret of ['private', '-key', 'secret details', 'Say a word']) expect(log).not.toContain(secret);
});

describe('budget', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const MINUTE = 60_000;

  it('allows perMinute calls a minute and perDay calls a day', () => {
    const budget = createBudget({ perMinute: 2, perDay: 5 });
    const take = (n) => Array.from({ length: n }, () => budget.take()).filter(Boolean).length;
    expect(take(4)).toBe(2);
    vi.advanceTimersByTime(MINUTE);
    expect(take(4)).toBe(2);
    vi.advanceTimersByTime(MINUTE);
    expect(take(4)).toBe(1);
    vi.advanceTimersByTime(24 * 60 * MINUTE);
    expect(take(4)).toBe(2);
  });

  it('pauses longer each time, up to an hour, and follows Retry-After', () => {
    const budget = createBudget({ perMinute: 9, perDay: 99 });
    const pauses = Array.from({ length: 8 }, () => budget.failed({ refused: true }) / MINUTE);
    expect(pauses).toEqual([1, 2, 4, 8, 16, 32, 60, 60]);
    expect(budget.take()).toBe(false);
    vi.advanceTimersByTime(60 * MINUTE);
    expect(budget.take()).toBe(true);
    budget.succeeded();
    expect(budget.failed({ refused: true, retryAfterMs: 5 * MINUTE })).toBe(5 * MINUTE);
  });
});

it('warming up contacts only providers with a key, and survives any failure', async () => {
  await warmUpAi(aiSettings());
  expect(fake.requests).toHaveLength(0);
  fake.answer = () => ({ status: 500 });
  await warmUpAi(fake.settings);
  expect(providers().sort()).toEqual(['gemini', 'groq']);
  const down = { apiKey: 'k', baseUrl: 'http://localhost:1' };
  await warmUpAi(aiSettings({ gemini: down }));
});

it('settings come from the environment, with defaults', () => {
  expect(loadAiConfig({}).gemini).toMatchObject({ apiKey: null, commentaryModel: 'gemini-3.5-flash-lite', chatModel: 'gemini-3.1-flash-lite', perDay: 450 });
  expect(loadAiConfig({}).groq).toMatchObject({ model: 'openai/gpt-oss-20b', secondModel: 'openai/gpt-oss-120b', perDay: 90 });
  expect(loadAiConfig({ GROQ_API_KEY: 'k', GROQ_MODEL: 'm', GROQ_REQUESTS_PER_DAY: '7' }).groq)
    .toMatchObject({ apiKey: 'k', model: 'm', perDay: 7 });
});
