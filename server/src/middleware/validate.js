// Runs zod schemas before a controller. Replaces body/params/query with parsed values,
// so controllers only ever see validated, normalised input.
import { AppError } from '../utils/AppError.js';

export function validate(schemas) {
  return (req, _res, next) => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body);
      if (schemas.params) req.params = schemas.params.parse(req.params);

      if (schemas.query) {
        const query = schemas.query.parse(req.query);
        // Express 4 defines req.query as a prototype getter, so a plain assignment throws.
        Object.defineProperty(req, 'query', { value: query, writable: true, configurable: true });
      }

      next();
    } catch (error) {
      // zod errors are mapped to VALIDATION_ERROR details by the central error handler.
      if (error.name === 'ZodError') return next(error);
      next(new AppError('VALIDATION_ERROR', 400, 'Invalid request data'));
    }
  };
}
