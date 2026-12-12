// Loads and validates environment variables once, at import time.
// Fails fast so the server never boots with a half-valid configuration.
import dotenv from 'dotenv';
import { z } from 'zod';

// In local development the .env file is the source of truth, so it overrides ambient vars
// (some tooling exports PORT=0). In test and production the real environment always wins.
const isDevelopment = !process.env.NODE_ENV || process.env.NODE_ENV === 'development';
dotenv.config({ override: isDevelopment });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(5000),
    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
    JWT_SECRET: z
      .string()
      .min(16, 'JWT_SECRET must be at least 16 characters')
      // The template placeholder is never a real secret.
      .refine((value) => value !== 'change-me-to-a-long-random-string', {
        message: 'JWT_SECRET must not be the example placeholder',
      }),
    JWT_EXPIRES_IN: z.string().min(1).default('8h'),
    CLIENT_ORIGIN: z.string().url('CLIENT_ORIGIN must be a valid URL'),
    UPLOAD_DIR: z.string().min(1).default('./uploads'),
    MAX_FILE_MB: z.coerce.number().positive().default(10),
    // .env values are strings; convert to a real boolean here so the rest of the code stays simple.
    WARM_MODELS_ON_BOOT: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    // ONNX weight precision for both models. Unset = library default (fp32 on CPU
    // in Transformers.js v4). 'q8' loads the *_quantized.onnx files (about 4x
    // smaller download). See docs/model-benchmarks.md for the measured trade-off.
    MODEL_DTYPE: z
      .enum(['fp32', 'fp16', 'q8', 'q4'])
      .optional()
      .transform((value) => value ?? null),
  })
  // Production needs a longer secret than development or tests.
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && data.JWT_SECRET.length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET must be at least 32 characters in production',
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const lines = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`);
  console.error(`Invalid environment configuration:\n${lines.join('\n')}`);
  console.error('Copy server/.env.example to server/.env and fill in the values.');
  process.exit(1);
}

export const env = Object.freeze(parsed.data);
