// Reads settings from environment variables and fails early on bad values.

function positiveInt(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got "${raw}"`);
  }
  return value;
}

export function loadConfig(env = process.env) {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required: set it to a Postgres connection string');
  }
  return {
    port: positiveInt(env, 'PORT', 3000),
    databaseUrl: env.DATABASE_URL,
    wsPingIntervalMs: positiveInt(env, 'WS_PING_INTERVAL_MS', 30_000),
    ballIntervalMs: positiveInt(env, 'BALL_INTERVAL_MS', 2_500),
  };
}
