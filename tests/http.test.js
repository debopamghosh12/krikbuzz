import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../server/server.js';

describe('HTTP API', () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    server = createServer({ wsPingIntervalMs: 30_000 });
    baseUrl = `http://localhost:${await server.listen(0)}`;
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
});
