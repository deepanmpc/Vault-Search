// Vitest config for the client. jsdom stands in for the browser; the API
// layer is mocked, so the suite needs no server and no network.
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/tests/setup.js'],
    include: ['src/tests/**/*.test.{js,jsx}'],
    testTimeout: 10000,
  },
});
