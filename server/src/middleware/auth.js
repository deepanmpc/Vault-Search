// Verifies the Bearer JWT, then reloads the user so deleted accounts and role
// changes take effect immediately instead of waiting for the token to expire.
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';

const unauthorized = (message) => new AppError('UNAUTHORIZED', 401, message);

export async function authenticate(req, _res, next) {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');

  if (scheme !== 'Bearer' || !token) {
    return next(unauthorized('Authentication required'));
  }

  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET);
  } catch {
    // Covers expired and tampered tokens with one message, so we reveal nothing.
    return next(unauthorized('Invalid or expired token'));
  }

  if (!payload.sub) {
    return next(unauthorized('Invalid token'));
  }

  try {
    // The DB row is the source of truth for tenancy and role; token claims can be stale.
    // This one lookup is what makes user deletion and role changes revoke access at once.
    const user = await User.findById(payload.sub).select('orgId role');
    if (!user) {
      return next(unauthorized('Invalid or expired token'));
    }

    req.user = {
      id: user._id.toString(),
      orgId: user.orgId.toString(),
      role: user.role,
    };
    return next();
  } catch (error) {
    return next(error);
  }
}
