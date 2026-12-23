import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'],
    // Database tests play hundreds of balls.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
