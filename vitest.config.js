import { defineConfig } from 'vitest/config';

// These measure milliseconds, so they run alone, after all the others.
const TIMING_TESTS = [
  'tests/ai/client.test.js',
  'tests/auth/auth-api.test.js',
  'tests/chat/chat-api.test.js',
  'tests/commentary/commentator.test.js',
  'tests/hub-races.test.js',
];

// Database tests play hundreds of balls.
const limits = { testTimeout: 30_000, hookTimeout: 30_000 };

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          ...limits, name: 'all', include: ['tests/**/*.test.js'], exclude: TIMING_TESTS, sequence: { groupOrder: 0 },
        },
      },
      {
        test: { ...limits, name: 'timing', include: TIMING_TESTS, maxWorkers: 1, sequence: { groupOrder: 1 } },
      },
    ],
  },
});
