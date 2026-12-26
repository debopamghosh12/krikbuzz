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

function onOrOff(env, name, fallback) {
  const value = env[name] || fallback;
  if (value !== 'on' && value !== 'off') throw new Error(`${name} must be "on" or "off", got "${value}"`);
  return value === 'on';
}

export function loadConfig(env = process.env) {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required: set it to a Postgres connection string');
  }
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET is required: set it to a random text of at least 32 characters');
  }
  return {
    port: positiveInt(env, 'PORT', 3000),
    databaseUrl: env.DATABASE_URL,
    jwtSecret: env.JWT_SECRET,
    adminEmail: env.ADMIN_EMAIL || null,
    adminPassword: env.ADMIN_PASSWORD || null,
    wsPingIntervalMs: positiveInt(env, 'WS_PING_INTERVAL_MS', 30_000),
    ballIntervalMs: positiveInt(env, 'BALL_INTERVAL_MS', 2_500),
    teamVariety: onOrOff(env, 'TEAM_VARIETY', 'on'),
    ai: loadAiConfig(env),
  };
}

// Both providers are optional. perMinute and perDay count per model.
export function loadAiConfig(env = process.env) {
  return {
    gemini: {
      apiKey: env.GEMINI_API_KEY || null,
      baseUrl: env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai',
      commentaryModel: env.GEMINI_COMMENTARY_MODEL || 'gemini-3.5-flash-lite',
      chatModel: env.GEMINI_CHAT_MODEL || 'gemini-3.1-flash-lite',
      chatEffort: env.GEMINI_CHAT_EFFORT || 'minimal',
      perMinute: positiveInt(env, 'GEMINI_REQUESTS_PER_MINUTE', 10),
      perDay: positiveInt(env, 'GEMINI_REQUESTS_PER_DAY', 450),
    },
    groq: {
      apiKey: env.GROQ_API_KEY || null,
      baseUrl: env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
      model: env.GROQ_MODEL || 'openai/gpt-oss-20b',
      secondModel: env.GROQ_SECOND_MODEL || 'openai/gpt-oss-120b',
      perMinute: positiveInt(env, 'GROQ_REQUESTS_PER_MINUTE', 10),
      perDay: positiveInt(env, 'GROQ_REQUESTS_PER_DAY', 90),
    },
  };
}
