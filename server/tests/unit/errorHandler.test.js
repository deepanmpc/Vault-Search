// Central error handler behaviour that HTTP tests cannot reach: the production
// stack rule and the mapping of every library error to the API error shape.
import mongoose from 'mongoose';
import multer from 'multer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

function fakeResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

// Each case needs env.js read again, because NODE_ENV decides what the body carries.
// handlerFor also returns the fresh AppError class: after resetModules the handler
// checks `error instanceof AppError` against its own copy, so an error built from a
// stale copy would fall through to the generic 500.
async function handlerFor(nodeEnv) {
  vi.stubEnv('NODE_ENV', nodeEnv);
  vi.resetModules();
  const { errorHandler } = await import('../../src/middleware/errorHandler.js');
  const { AppError: FreshAppError } = await import('../../src/utils/AppError.js');
  return { errorHandler, FreshAppError };
}

async function handle(maker, nodeEnv = 'test') {
  const { errorHandler, FreshAppError } = await handlerFor(nodeEnv);
  const error = typeof maker === 'function' ? maker(FreshAppError) : maker;
  const response = fakeResponse();
  errorHandler(error, {}, response, () => {});
  return response;
}

const zodError = z
  .object({ email: z.string().email('Invalid email') })
  .safeParse({ email: 'nope' }).error;

const castError = new mongoose.Error.CastError('ObjectId', 'abc', 'orgId');
const duplicateError = Object.assign(new Error('E11000 duplicate key'), {
  code: 11000,
  keyValue: { email: 'taken@example.com' },
});
const parseError = Object.assign(new Error('Unexpected token'), { type: 'entity.parse.failed' });
const tooLargeError = Object.assign(new Error('too large'), { type: 'entity.too.large' });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('error mapping', () => {
  const cases = [
    ['a zod error', zodError, 400, 'VALIDATION_ERROR'],
    ['a mongoose cast error', castError, 400, 'VALIDATION_ERROR'],
    ['a duplicate key error', duplicateError, 409, 'CONFLICT'],
    ['a malformed JSON body', parseError, 400, 'VALIDATION_ERROR'],
    ['an oversized JSON body', tooLargeError, 413, 'PAYLOAD_TOO_LARGE'],
    [
      'an oversized upload',
      new multer.MulterError('LIMIT_FILE_SIZE', 'file'),
      413,
      'PAYLOAD_TOO_LARGE',
    ],
    [
      'a rejected upload',
      new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'file'),
      400,
      'VALIDATION_ERROR',
    ],
    [
      'an AppError',
      (Fresh) => new Fresh('RATE_LIMITED', 429, 'Too many requests'),
      429,
      'RATE_LIMITED',
    ],
  ];

  it.each(cases)('maps %s', async (_label, error, status, code) => {
    const response = await handle(error);

    expect(response.statusCode).toBe(status);
    expect(response.body.error.code).toBe(code);
    expect(typeof response.body.error.message).toBe('string');
  });

  it('adds field paths for a zod error', async () => {
    const response = await handle(zodError);

    expect(response.body.error.details).toEqual([{ path: 'email', message: 'Invalid email' }]);
  });

  it('adds the field name for a cast error', async () => {
    const response = await handle(castError);

    expect(response.body.error.details[0].path).toBe('orgId');
  });
});

describe('unexpected errors', () => {
  it('hides the stack and the message in production', async () => {
    const secret = new Error('database password is hunter2');
    const response = await handle(secret, 'production');

    expect(response.statusCode).toBe(500);
    expect(response.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
    expect(JSON.stringify(response.body)).not.toContain('hunter2');
    expect(response.body.error).not.toHaveProperty('stack');
  });

  it('keeps the stack outside production, to make local debugging possible', async () => {
    const response = await handle(new Error('boom'), 'test');

    expect(response.body.error.code).toBe('INTERNAL_ERROR');
    expect(response.body.error.stack).toContain('boom');
  });
});
