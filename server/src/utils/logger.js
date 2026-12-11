// Tiny logger wrapper over console with levels. Silent during tests.
// Kept intentionally small: no extra dependency, easy to explain.
const isTest = () => process.env.NODE_ENV === 'test';

function write(level, method, args) {
  if (isTest()) return;
  console[method](`[${level}]`, ...args);
}

export const logger = {
  info: (...args) => write('info', 'log', args),
  warn: (...args) => write('warn', 'warn', args),
  error: (...args) => write('error', 'error', args),
  debug: (...args) => {
    if (process.env.NODE_ENV === 'development') write('debug', 'log', args);
  },
};
