// Create server/.env and client/.env from the examples if they are missing.
// Generates a random JWT_SECRET for the server. Never overwrites an existing
// file, so a re-run cannot destroy real settings. Run: npm run setup
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function makeEnv(exampleRel, targetRel, fixSecret) {
  const example = path.join(root, exampleRel);
  const target = path.join(root, targetRel);
  if (existsSync(target)) {
    console.log(`keep  ${targetRel} (already exists, not changed)`);
    return;
  }
  if (!existsSync(example)) {
    console.error(`skip  ${targetRel} (example ${exampleRel} not found)`);
    return;
  }
  copyFileSync(example, target);
  if (fixSecret) {
    // 48 random bytes as hex: 96 chars, passes the 32-char production minimum.
    const secret = randomBytes(48).toString('hex');
    const text = readFileSync(target, 'utf8').replace(
      /^JWT_SECRET=.*$/m,
      `JWT_SECRET=${secret}`,
    );
    writeFileSync(target, text);
  }
  console.log(`made  ${targetRel} (from ${exampleRel}${fixSecret ? ', with a new random JWT_SECRET' : ''})`);
}

makeEnv('server/.env.example', 'server/.env', true);
makeEnv('client/.env.example', 'client/.env', false);

console.log('');
console.log('Next steps:');
console.log('  npm run dev:memory --workspace server   # API on in-memory MongoDB');
console.log('  npm run dev --workspace client          # in a second terminal');
console.log('  open http://localhost:5173              # then register an account');
console.log('');
console.log('Notes: server/.env points at mongodb://127.0.0.1:27017; dev:memory starts its own.');
console.log('On macOS, if port 5000 is busy (AirPlay), set PORT=5050 in server/.env.');
