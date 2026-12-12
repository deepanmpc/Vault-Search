// Checks relative links and image paths in README.md and docs/**/*.md.
// No dependencies. Exits 1 if any target is missing, 0 if all exist.
// External URLs (http/https/mailto), anchors (#...) and absolute paths are skipped.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function markdownFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...markdownFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full);
  }
  return out;
}

const files = [join(root, 'README.md'), ...markdownFiles(join(root, 'docs'))].filter((f) =>
  existsSync(f),
);
const linkPattern = /!?\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
const broken = [];
let checked = 0;

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(linkPattern)) {
    let target = match[1].trim();
    if (target.startsWith('<')) target = target.slice(1, -1);
    if (
      !target ||
      target.startsWith('#') ||
      target.startsWith('/') ||
      /^[a-z][a-z0-9+.-]*:/i.test(target)
    ) {
      continue;
    }
    const pathPart = decodeURIComponent(target.split('#')[0].split('?')[0]);
    if (!pathPart) continue;
    checked += 1;
    const absolute = resolve(dirname(file), pathPart);
    if (!existsSync(absolute)) broken.push(`${file.replace(`${root}/`, '')}: ${target}`);
  }
}

void statSync;
if (broken.length > 0) {
  console.error(`Broken relative links (${broken.length}):`);
  for (const line of broken) console.error(`  ${line}`);
  process.exit(1);
}
console.log(`OK: ${checked} relative links checked in ${files.length} files, all exist.`);
