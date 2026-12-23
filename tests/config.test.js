import { describe, expect, it } from 'vitest';
import { loadConfig } from '../server/config.js';

describe('loadConfig', () => {
  it('uses defaults for everything except DATABASE_URL', () => {
    expect(loadConfig({ DATABASE_URL: 'postgres://x' })).toEqual({
      port: 3000,
      databaseUrl: 'postgres://x',
      wsPingIntervalMs: 30_000,
      ballIntervalMs: 2_500,
    });
  });

  it.each([{}, { DATABASE_URL: '' }])('requires DATABASE_URL: %o', (env) => {
    expect(() => loadConfig(env)).toThrow('DATABASE_URL is required');
  });

  it('reads values from the environment', () => {
    const config = loadConfig({
      PORT: '8080', DATABASE_URL: 'postgres://x', WS_PING_INTERVAL_MS: '50', BALL_INTERVAL_MS: '5',
    });
    expect(config).toEqual({
      port: 8080, databaseUrl: 'postgres://x', wsPingIntervalMs: 50, ballIntervalMs: 5,
    });
  });

  it('rejects a port that is not a positive integer', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://x', PORT: 'abc' })).toThrow('PORT must be a positive integer');
  });
});
