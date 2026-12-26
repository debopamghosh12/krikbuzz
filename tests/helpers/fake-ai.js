// A local server that stands in for Gemini and Groq. Tests never use real ones.
import http from 'node:http';
import { templateLine } from '../../server/commentary/facts.js';

// answer(body, provider) decides each reply: an object is sent as the model's
// JSON answer, { status, headers } as an HTTP error, a string as a raw answer,
// and 'hang' never answers.
export async function startFakeAi(answer) {
  const requests = []; // { provider, body, authorization }
  const fake = { requests, answer };
  const server = http.createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const provider = req.url.split('/')[1];
    const body = text ? JSON.parse(text) : null; // null for the model list
    requests.push({ provider, body, authorization: req.headers.authorization });
    const reply = await fake.answer(body, provider);
    if (reply === 'hang') return;
    if (reply?.status) {
      res.writeHead(reply.status, reply.headers).end('{"error":"secret details"}');
      return;
    }
    const content = typeof reply === 'string' ? reply : JSON.stringify(reply);
    res.writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const url = `http://localhost:${server.address().port}`;
  fake.settings = aiSettings({
    gemini: { apiKey: 'gemini-key', baseUrl: `${url}/gemini` },
    groq: { apiKey: 'groq-key', baseUrl: `${url}/groq` },
  });
  fake.close = () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  };
  return fake;
}

// Settings like config.ai. Without arguments there are no keys, so no AI.
export function aiSettings({ gemini, groq } = {}) {
  const budget = { perMinute: 1_000, perDay: 1_000 };
  return {
    gemini: {
      apiKey: null, commentaryModel: 'flash-lite', chatModel: 'flash-chat', chatEffort: 'minimal', ...budget, ...gemini,
    },
    groq: { apiKey: null, model: 'oss-20b', secondModel: 'oss-120b', ...budget, ...groq },
  };
}


// Commentary from an AI that is always right: our template with a word more.
export function goodLines({ messages }) {
  const { balls } = JSON.parse(messages[1].content);
  return { lines: balls.map(({ id, ...facts }) => ({ id, text: `Well, ${templateLine(facts)}` })) };
}
