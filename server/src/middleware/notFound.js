// Turns any unmatched route into the standard NOT_FOUND error.
import { AppError } from '../utils/AppError.js';

export function notFound(req, _res, next) {
  next(new AppError('NOT_FOUND', 404, `Route not found: ${req.method} ${req.originalUrl}`));
}
