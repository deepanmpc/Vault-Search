// Single flat ESLint config for the whole monorepo (API + client).
// Kept at the repo root so `npm run lint` checks every workspace at once.
import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

const ignore = {
  ignores: [
    '**/node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    'server/uploads/**',
    'package-lock.json',
  ],
};

const baseRules = {
  ...js.configs.recommended.rules,
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
  'no-var': 'error',
  eqeqeq: ['error', 'smart'],
};

export default [
  ignore,
  // Server and tooling: Node globals, ESM.
  {
    files: ['server/**/*.js', '*.js', '*.config.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      ...baseRules,
      // Use the logger, not console.log, so test runs stay quiet and logs stay structured.
      'no-console': 'error',
    },
  },
  // The logger and env bootstrap are the two places that talk to the console directly.
  {
    files: ['server/src/utils/logger.js', 'server/src/config/env.js'],
    rules: { 'no-console': 'off' },
  },
    // Manual scripts print to the terminal on purpose; they are not part of the API.
  {
    files: ['server/scripts/**/*.js', 'scripts/**/*.mjs'],
    rules: { 'no-console': 'off' },
  },
  // Client: browser globals and JSX.
  {
    files: ['client/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: {
      react,
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...baseRules,
      ...reactHooks.configs.recommended.rules,
      // Core no-unused-vars does not see JSX usage; this rule does.
      'react/jsx-uses-vars': 'error',
      'react/react-in-jsx-scope': 'off',
      'react-refresh/only-export-components': 'warn',
    },
  },
  // Client test files may use Vitest globals (globals: true in vitest.config.js).
  {
    files: ['client/src/tests/**/*.{js,jsx}'],
    languageOptions: {
      globals: {
        describe: 'readonly',
        it: 'readonly',
        test: 'readonly',
        expect: 'readonly',
        beforeAll: 'readonly',
        beforeEach: 'readonly',
        afterAll: 'readonly',
        afterEach: 'readonly',
        vi: 'readonly',
      },
    },
  },
];
