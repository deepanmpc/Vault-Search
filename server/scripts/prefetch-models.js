// Downloads both embedding models into the Transformers.js file cache.
// Run it once (npm run models:download) or at image build time.
// Progress comes from the library progress_callback.
//
// Cache directory: Transformers.js v4 has no TRANSFORMERS_CACHE or HF_HOME
// environment variable. The documented way is to set env.cacheDir before the
// first load. Set MODEL_CACHE_DIR (or HF_MODEL_CACHE_DIR) to choose the folder.
// Without a value, the default cache inside node_modules is used.
// This script loads the models the same way embeddingService.js does, so the
// exact same files are cached: MiniLM text model, and CLIP text + vision graphs.
import {
  AutoProcessor,
  AutoTokenizer,
  CLIPTextModelWithProjection,
  CLIPVisionModelWithProjection,
  env,
  pipeline,
} from '@huggingface/transformers';

const cacheDir = process.env.MODEL_CACHE_DIR || process.env.HF_MODEL_CACHE_DIR;
if (cacheDir) {
  env.cacheDir = cacheDir;
}

const TEXT_MODEL = 'Xenova/all-MiniLM-L6-v2';
const CLIP_MODEL = 'Xenova/clip-vit-base-patch32';
const MB = 1024 * 1024;
const seen = new Map();

function progress(info) {
  if (info.status === 'progress' && info.total) {
    const pct = Math.min(100, Math.round((info.loaded / info.total) * 100));
    const key = info.name || info.file || 'download';
    const last = seen.get(key) || 0;
    if (pct >= last + 5 || pct === 100) {
      seen.set(key, pct);
      console.log(
        `  ${key}: ${pct}% (${(info.loaded / MB).toFixed(1)} / ${(info.total / MB).toFixed(1)} MB)`,
      );
    }
    return;
  }
  if (info.status && info.file) {
    const line = `  ${info.status}: ${info.file}`;
    if (!seen.has(line)) {
      seen.set(line, true);
      console.log(line);
    }
  }
}

console.log(`Model cache: ${env.cacheDir}`);

console.log(`Downloading text model ${TEXT_MODEL} ...`);
let started = Date.now();
await pipeline('feature-extraction', TEXT_MODEL, { progress_callback: progress });
console.log(`Text model ready in ${Math.round((Date.now() - started) / 1000)}s.`);

console.log(`Downloading CLIP model ${CLIP_MODEL} (text and vision graphs) ...`);
started = Date.now();
await Promise.all([
  AutoTokenizer.from_pretrained(CLIP_MODEL, { progress_callback: progress }),
  AutoProcessor.from_pretrained(CLIP_MODEL, { progress_callback: progress }),
  CLIPTextModelWithProjection.from_pretrained(CLIP_MODEL, { progress_callback: progress }),
  CLIPVisionModelWithProjection.from_pretrained(CLIP_MODEL, { progress_callback: progress }),
]);
console.log(`CLIP model ready in ${Math.round((Date.now() - started) / 1000)}s.`);

console.log('Done. Both models are in the cache.');

