// Manual smoke test with the real models (not part of CI).
// Usage: node scripts/smoke-embeddings.js
// First run downloads the models; later runs use the local cache.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env as hfEnv } from '@huggingface/transformers';
import {
  embedImage,
  embedQueryForClip,
  embedTexts,
  getModelStatus,
} from '../src/services/embeddingService.js';
import { cosine } from '../src/services/similarity.js';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tests/fixtures');

const SENTENCES = [
  'A cat is sleeping on the sofa.',
  'A kitten naps on the couch.',
  'Quarterly revenue grew by twelve percent.',
];
const IMAGES = ['tiny.png', 'blue.png'];
const CLIP_QUERIES = ['a tiny blue square', 'a grey square'];

async function timed(label, task) {
  const started = performance.now();
  const result = await task();
  console.log(`${label}: ${Math.round(performance.now() - started)} ms`);
  return result;
}

function printMatrix(title, rowLabels, rowVectors, columnLabels = rowLabels, columnVectors = rowVectors) {
  console.log(`\n${title}`);
  console.log(['', ...columnLabels].map((label) => label.padEnd(12)).join(''));
  rowVectors.forEach((vector, row) => {
    const cells = columnVectors.map((other) => cosine(vector, other).toFixed(3).padStart(12));
    console.log(`${rowLabels[row].padEnd(12)}${cells.join('')}`);
  });
}

async function main() {
  console.log(`Model cache: ${hfEnv.cacheDir}`);
  console.log(`Status before: ${JSON.stringify(getModelStatus())}\n`);

  const textVectors = await timed('MiniLM (3 sentences, first call may download)', () =>
    embedTexts(SENTENCES),
  );
  console.log(`text dims: ${textVectors[0].length}`);
  const textNorm = Math.sqrt(textVectors[0].reduce((sum, value) => sum + value * value, 0));
  console.log(`text L2 norm: ${textNorm.toFixed(4)}`);

  const clipTextVectors = await timed('CLIP text (2 queries, first call may download)', async () => {
    const vectors = [];
    for (const query of CLIP_QUERIES) vectors.push(await embedQueryForClip(query));
    return vectors;
  });
  console.log(`clip text dims: ${clipTextVectors[0].length}`);

  const imageVectors = await timed('CLIP vision (2 images)', async () => {
    const vectors = [];
    for (const name of IMAGES) vectors.push(await embedImage(path.join(FIXTURES, name)));
    return vectors;
  });
  console.log(`clip image dims: ${imageVectors[0].length}`);

  printMatrix('Text similarity (cat sentences should beat the revenue sentence)', SENTENCES, textVectors);
  printMatrix('Image similarity', IMAGES, imageVectors);
  printMatrix('Text -> image similarity', CLIP_QUERIES, clipTextVectors, IMAGES, imageVectors);

  console.log(`\nStatus after: ${JSON.stringify(getModelStatus())}`);
}

main().catch((error) => {
  console.error('Smoke test failed:', error);
  process.exitCode = 1;
});
