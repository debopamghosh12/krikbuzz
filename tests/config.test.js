import { describe, expect, it } from 'vitest';
import { loadConfig } from '../server/config.js';

describe('loadConfig', () => {
  it('uses defaults when nothing is set', () => {
    expect(loadConfig({})).toEqual({
      port: 3000,
      databaseUrl: null,
      wsPingIntervalMs: 30_000,
    });
  });

  it('reads values from the environment', () => {
    const config = loadConfig({ PORT: '8080', DATABASE_URL: 'postgres://x', WS_PING_INTERVAL_MS: '50' });
    expect(config).toEqual({ port: 8080, databaseUrl: 'postgres://x', wsPingIntervalMs: 50 });
  });

  it('rejects a port that is not a positive integer', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow('PORT must be a positive integer');
  });
});
