// Vitest setup for the API. Tests share one in-memory MongoDB, so files run one at a time.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.js'],
    fileParallelism: false,
    hookTimeout: 60000,
    testTimeout: 20000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      // Scripts and server.js are entry points: they run once by hand, so the
      // suite does not import them. Everything else is measured.
      exclude: ['src/server.js', 'scripts/**', 'tests/**', 'coverage/**'],
      thresholds: {
        // The 80% rule from the step brief, applied where the business logic lives.
        'src/services/**': { lines: 80 },
        'src/middleware/**': { lines: 80 },
        lines: 75,
      },
    },
  },
});
