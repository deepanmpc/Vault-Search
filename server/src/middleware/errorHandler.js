// Central error handler: converts every error into the API error shape
// { error: { code, message, details? } } defined in AGENTS.md section 6.
import mongoose from 'mongoose';
import multer from 'multer';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { logger } from '../utils/logger.js';

function zodDetails(error) {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

function mongooseDetails(error) {
  return Object.values(error.errors).map((item) => ({
    path: item.path,
    message: item.message,
  }));
}

// Converts unknown errors into AppError. Anything unrecognised becomes a generic 500.
function normalizeError(error) {
  if (error instanceof AppError) return error;

  if (error instanceof ZodError) {
    return new AppError('VALIDATION_ERROR', 400, 'Invalid request data', zodDetails(error));
  }

  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return new AppError('PAYLOAD_TOO_LARGE', 413, `File is larger than ${env.MAX_FILE_MB} MB`);
    }
    return new AppError('VALIDATION_ERROR', 400, error.message, [
      { path: error.field ?? 'file', message: error.message },
    ]);
  }

  if (error instanceof mongoose.Error.ValidationError) {
    return new AppError('VALIDATION_ERROR', 400, 'Invalid data', mongooseDetails(error));
  }

  if (error instanceof mongoose.Error.CastError) {
    return new AppError('VALIDATION_ERROR', 400, `Invalid value for ${error.path}`, [
      { path: error.path, message: `"${error.value}" is not a valid ${error.kind}` },
    ]);
  }

  if (error?.code === 11000) {
    const fields = Object.keys(error.keyValue ?? {});
    return new AppError('CONFLICT', 409, 'A record with these values already exists', [
      { path: fields.join(',') || 'unknown', message: 'Duplicate key' },
    ]);
  }

  // body-parser errors: malformed or oversized JSON.
  if (error?.type === 'entity.parse.failed') {
    return new AppError('VALIDATION_ERROR', 400, 'Malformed JSON body');
  }
  if (error?.type === 'entity.too.large') {
    return new AppError('PAYLOAD_TOO_LARGE', 413, 'Request body is too large');
  }

  return new AppError('INTERNAL_ERROR', 500, 'Internal server error');
}

export function errorHandler(error, _req, res, _next) {
  const appError = normalizeError(error);

  // Only real bugs are logged with a stack; client mistakes (404, bad JSON) are noise.
  if (appError.code === 'INTERNAL_ERROR') logger.error('Unhandled error:', error);

  const body = { error: { code: appError.code, message: appError.message } };
  if (appError.details) body.error.details = appError.details;

  // A stack helps local debugging but must never reach a production client.
  if (appError.code === 'INTERNAL_ERROR' && env.NODE_ENV !== 'production') {
    body.error.stack = error.stack;
  }

  res.status(appError.status).json(body);
}
