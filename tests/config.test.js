import { describe, expect, it } from 'vitest';
import { loadConfig } from '../server/config.js';

describe('loadConfig', () => {
  const REQUIRED = { DATABASE_URL: 'postgres://x', JWT_SECRET: 's'.repeat(32) };

  it('uses defaults for everything that is not required', () => {
    expect(loadConfig(REQUIRED)).toEqual({
      port: 3000,
      databaseUrl: 'postgres://x',
      jwtSecret: 's'.repeat(32),
      adminEmail: null,
      adminPassword: null,
      wsPingIntervalMs: 30_000,
      ballIntervalMs: 2_500,
      teamVariety: true,
      ai: {
        gemini: expect.objectContaining({ apiKey: null, perDay: 450 }),
        groq: expect.objectContaining({ apiKey: null, perDay: 90 }),
      },
    });
  });

  it.each([{}, { DATABASE_URL: '' }])('requires DATABASE_URL: %o', (env) => {
    expect(() => loadConfig(env)).toThrow('DATABASE_URL is required');
  });

  it.each([undefined, '', 's'.repeat(31)])('requires a long JWT_SECRET: %s', (JWT_SECRET) => {
    expect(() => loadConfig({ ...REQUIRED, JWT_SECRET })).toThrow('JWT_SECRET is required');
  });

  it('reads values from the environment', () => {
    const config = loadConfig({
      ...REQUIRED, PORT: '8080', WS_PING_INTERVAL_MS: '50', BALL_INTERVAL_MS: '5', ADMIN_EMAIL: 'a@b.c',
    });
    expect(config).toMatchObject({
      port: 8080, wsPingIntervalMs: 50, ballIntervalMs: 5, adminEmail: 'a@b.c',
    });
  });

  it('TEAM_VARIETY is on or off, nothing else', () => {
    expect(loadConfig({ ...REQUIRED, TEAM_VARIETY: 'off' }).teamVariety).toBe(false);
    expect(loadConfig({ ...REQUIRED, TEAM_VARIETY: '' }).teamVariety).toBe(true);
    expect(() => loadConfig({ ...REQUIRED, TEAM_VARIETY: 'false' })).toThrow('TEAM_VARIETY must be');
  });

  it('rejects a port that is not a positive integer', () => {
    expect(() => loadConfig({ ...REQUIRED, PORT: 'abc' })).toThrow('PORT must be a positive integer');
  });
});
