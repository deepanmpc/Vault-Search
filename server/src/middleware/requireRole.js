// Role gate for admin-only routes. Runs after authenticate().
import { AppError } from '../utils/AppError.js';

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new AppError('UNAUTHORIZED', 401, 'Authentication required'));
    if (!roles.includes(req.user.role)) {
      return next(new AppError('FORBIDDEN', 403, 'You do not have permission to do this'));
    }
    return next();
  };
}
