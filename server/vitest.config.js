// Vitest setup for the API. Tests share one in-memory MongoDB, so files run one at a time.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.js'],
    fileParallelism: false,
    hookTimeout: 60000,
    testTimeout: 20000,
    coverage: { reporter: ['text', 'html'] },
  },
});
