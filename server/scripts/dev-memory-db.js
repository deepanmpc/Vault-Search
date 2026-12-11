// Dev-only launcher for machines without MongoDB installed: starts an ephemeral
// MongoDB on the standard port, then runs the API against it. Data resets on exit.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { logger } from '../src/utils/logger.js';

// Keep this in sync with MONGODB_URI in server/.env so dotenv does not need overriding.
const PORT = Number(process.env.MEMORY_DB_PORT) || 27017;
const DB_NAME = 'vaultsearch';
const SERVER_ENTRY = fileURLToPath(new URL('../src/server.js', import.meta.url));

async function main() {
  const mongo = await MongoMemoryServer.create({
    instance: { port: PORT, dbName: DB_NAME },
  });
  logger.info(`Ephemeral MongoDB listening at ${mongo.getUri(DB_NAME)}`);

  const child = spawn(process.execPath, [SERVER_ENTRY], {
    stdio: 'inherit',
    env: { ...process.env, MONGODB_URI: mongo.getUri(DB_NAME) },
  });

  let stopping = false;
  const stop = async (code) => {
    if (stopping) return;
    stopping = true;
    await mongo.stop();
    process.exit(code);
  };

  child.on('exit', (code) => stop(code ?? 0));
  process.on('SIGINT', () => child.kill('SIGINT'));
  process.on('SIGTERM', () => child.kill('SIGTERM'));
}

main().catch((error) => {
  logger.error('Failed to start dev memory DB:', error);
  process.exit(1);
});
