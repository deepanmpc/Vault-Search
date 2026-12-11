// Wraps async route handlers so rejected promises reach the Express error handler.
// Express 4 does not forward async rejections on its own.
export function asyncHandler(fn) {
  return function wrapped(req, res, next) {
    Promise.resolve(fn(req, res)).catch(next);
  };
}
