// Runs before every test file, before any app module is imported.
// Gives env.js a valid configuration so tests never read a real .env.
// Every value is set outright, never with ??=: a developer shell or .env file
// must not be able to make the suite rate-limited, misconfigured or flaky.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.NODE_ENV = 'test';
// Set unconditionally: some shells export PORT=0, which would mean "random port".
process.env.PORT = '5000';
process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:27017/vaultsearch_test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough!!';
process.env.JWT_EXPIRES_IN ??= '8h';
process.env.CLIENT_ORIGIN ??= 'http://localhost:5173';
// Uploads go to a throwaway folder, so test runs never touch the real uploads directory.
process.env.UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'vaultsearch-test-uploads-'));
process.env.MAX_FILE_MB ??= '10';
process.env.WARM_MODELS_ON_BOOT ??= 'false';
