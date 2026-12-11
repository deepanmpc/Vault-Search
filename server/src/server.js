// Process entry point: connect the DB, start listening, shut down cleanly.
// Routes and middleware live in app.js so tests can use the app without a port.
import { app } from './app.js';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';
import { warmModels } from './services/embeddingService.js';
import { requeueUnfinished } from './services/ingestionQueue.js';
import { logger } from './utils/logger.js';

async function start() {
  await connectDB(env.MONGODB_URI);

  const server = app.listen(env.PORT, () => {
    logger.info(`API listening on http://localhost:${env.PORT}`);
  });

  // Optional: pay the model download/load cost at boot instead of on the first
  // upload or search. A failure is logged and retried by the next request.
  if (env.WARM_MODELS_ON_BOOT) {
    warmModels().then(() => logger.info('Embedding models warmed up'));
  }

  // A crash can leave rows in pending or processing. Queue them again, for all
  // orgs, so no upload is lost across a restart.
  const requeued = await requeueUnfinished();
  logger.info(`Boot recovery: ${requeued} unfinished asset(s) requeued`);

  // Stop accepting connections, then close Mongo, so restarts leave no open handles.
  const shutdown = (signal) => {
    logger.info(`${signal} received, shutting down`);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((error) => {
  logger.error('Failed to start server:', error);
  process.exit(1);
});
