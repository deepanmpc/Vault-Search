// Builds the Express app. It deliberately does NOT listen:
// tests import this module directly, while server.js owns the network and DB lifecycle.
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import routes from './routes/index.js';
import { AppError } from './utils/AppError.js';

export const app = express();

// Security headers first, so even error responses carry them.
app.use(helmet());
app.use(cors({ origin: env.CLIENT_ORIGIN }));
app.use(express.json({ limit: '1mb' }));

if (env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// Global rate limit. /auth/* gets a stricter limit in step 2.
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    // Integration tests make many requests from one IP; rate limits are tested separately.
    skip: () => env.NODE_ENV === 'test',
    handler: (_req, _res, next) => {
      next(new AppError('RATE_LIMITED', 429, 'Too many requests, try again later'));
    },
  }),
);

app.use('/api', routes);

app.use(notFound);
app.use(errorHandler);
