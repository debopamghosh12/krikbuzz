// Asks an AI model for JSON. If one model cannot answer, the next one is tried.
//
// It never throws: the result is a checked value, or null when no model gave a
// good answer in time, so every caller must have a plan without AI.
// It never logs keys, prompts or answers.
import { createBudget } from './budget.js';

// settings: config.ai, see config.js. A provider without a key is left out.
export function createAi({ gemini, groq }) {
  // 'low' is the lowest effort that the Groq models have.
  const lists = {
    // Different models have separate quotas. Commentary has one model and no
    // fallback, so it cannot use up the quota that moderation and Ask need.
    commentary: [createModel(gemini, gemini.commentaryModel, 'low')],
    chat: [
      createModel(gemini, gemini.chatModel, gemini.chatEffort),
      createModel(groq, groq.model, 'low'),
      createModel(groq, groq.secondModel, 'low'),
    ],
  };

  // use: 'commentary' or 'chat' (moderation and Ask), the list of models to try.
  // system: our instructions. input: data, sent as JSON in a separate message.
  // schema: the JSON schema of the answer. check(answer) returns the value to
  // use, or null if the answer is not exactly what we asked for.
  // timeoutMs: for all attempts together.
  async function ask(use, { system, input, schema, check, timeoutMs }) {
    const giveUpAt = Date.now() + timeoutMs;
    const models = lists[use].filter(Boolean);
    for (const [i, model] of models.entries()) {
      const left = giveUpAt - Date.now();
      if (left <= 0) break;
      if (!model.budget.take()) continue;
      // Half of the time left, so 3 s becomes 1.5, 0.75 and 0.75 s. A model that
      // is paused or out of budget was skipped above and costs no time.
      const limit = i < models.length - 1 ? left / 2 : left;
      const value = await tryModel(model, { system, input, schema, check }, limit);
      if (value !== null) return value;
    }
    return null;
  }

  return { ask };
}

// The first fetch makes Node load and compile a lot of code. On 0.1 CPU that can
// freeze the app for a second or more, so do it while the server is starting,
// not when the first chat message comes. Reading the model list uses no quota.
export async function warmUpAi({ gemini, groq }) {
  await Promise.all([gemini, groq].filter((p) => p.apiKey).map(async ({ baseUrl, apiKey }) => {
    try {
      const res = await fetch(`${baseUrl}/models`, {
        headers: { authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(5_000),
      });
      await res.text();
    } catch {
      // Never mind: real calls handle their own errors.
    }
  }));
}

function createModel(provider, name, effort) {
  if (!provider.apiKey || !name) return null;
  return { name, effort, url: `${provider.baseUrl}/chat/completions`, apiKey: provider.apiKey,
    budget: createBudget(provider) };
}

async function tryModel(model, request, timeoutMs) {
  try {
    const value = await callModel(model, request, timeoutMs);
    model.budget.succeeded();
    return value;
  } catch (err) {
    const pause = model.budget.failed(err);
    // Only our own error texts: another one could contain part of the answer.
    const reason = err instanceof AiError ? err.message : `no connection or timeout (${err.name})`;
    console.error(`AI model ${model.name}: ${reason}${pause ? `, paused for ${Math.round(pause / 1000)} s` : ''}`);
    return null;
  }
}

class AiError extends Error {
  constructor(message, { refused = false, retryAfterMs = 0 } = {}) {
    super(message);
    Object.assign(this, { refused, retryAfterMs });
  }
}

async function callModel({ name, effort, url, apiKey }, { system, input, schema, check }, timeoutMs) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(Math.ceil(timeoutMs)), // also covers reading the answer
    body: JSON.stringify({
      model: name,
      reasoning_effort: effort,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(input) },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } },
    }),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new AiError(`HTTP ${res.status}`, {
      // 403: this key may not use this model, so asking again soon is no use.
      refused: res.status === 429 || res.status === 403,
      retryAfterMs: Number(res.headers.get('retry-after')) * 1_000 || 0,
    });
  }
  const text = await res.text();
  const value = check(parse(parse(text)?.choices?.[0]?.message?.content));
  if (value === null) throw new AiError('answer has the wrong shape');
  return value;
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
