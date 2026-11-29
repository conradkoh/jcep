import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    env: { TZ: 'UTC' },
    maxWorkers: 4,
    testTimeout: 20_000,
  },
});
