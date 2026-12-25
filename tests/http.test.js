import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../server/server.js';
import { aiSettings } from './helpers/fake-ai.js';

describe('HTTP API', () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    // A database that fails as soon as the server is up: health must not need it.
    let broken = false;
    const pool = {
      async query() {
        if (broken) throw new Error('secret database detail');
        return { rows: [] };
      },
    };
    server = createServer({ wsPingIntervalMs: 30_000, ai: aiSettings() }, pool);
    baseUrl = `http://localhost:${await server.listen(0)}`;
    broken = true;
  });
  afterAll(() => server.close());

  it('GET /api/health returns exactly {"status":"ok"}', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"status":"ok"}');
  });

  it('an unknown /api route returns a JSON 404', async () => {
    const res = await fetch(`${baseUrl}/api/nope`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
  });

  it('an unknown page returns a JSON 404, even with a malformed URL', async () => {
    const res = await fetch(`${baseUrl}/%E0%A4%A`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
  });

  it('a malformed match id returns a JSON 400', async () => {
    const res = await fetch(`${baseUrl}/api/matches/%E0%A4%A`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid request' });
  });

  it('a database failure returns a JSON 500 with no internal details', async () => {
    const res = await fetch(`${baseUrl}/api/matches`);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
  });
});
