// The only module that knows which embedding models exist.
// Models load lazily (first use) so boot, tests and non-search routes stay fast.
import {
  AutoProcessor,
  AutoTokenizer,
  CLIPTextModelWithProjection,
  CLIPVisionModelWithProjection,
  RawImage,
  pipeline,
} from '@huggingface/transformers';
import sharp from 'sharp';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

export const TEXT_MODEL = 'Xenova/all-MiniLM-L6-v2';
export const CLIP_MODEL = 'Xenova/clip-vit-base-patch32';
export const TEXT_DIM = 384;
export const CLIP_DIM = 512;

const status = { text: 'not_loaded', clip: 'not_loaded' };
const loading = { text: null, clip: null };

// Swappable loader: tests replace it so the suite never downloads a model.
// Each loader returns the object used by the embed functions below.
// Null means "do not pass dtype": the library then uses its own default.
// Passing no option keeps fp32 behaviour byte-for-byte when MODEL_DTYPE is unset.
function modelOptions() {
  return env.MODEL_DTYPE ? { dtype: env.MODEL_DTYPE } : undefined;
}

export const modelLoader = {
  async text() {
    return pipeline('feature-extraction', TEXT_MODEL, modelOptions());
  },

  async clip() {
    // Two encoder heads, two ONNX graphs. The combined CLIPModel forward
    // demands text and pixels together, which would waste work for both modes.
    // Tokenizer and processor have no weights; only the two model loaders
    // take dtype (text_model_quantized.onnx / vision_model_quantized.onnx).
    const options = modelOptions();
    const [tokenizer, processor, textModel, visionModel] = await Promise.all([
      AutoTokenizer.from_pretrained(CLIP_MODEL),
      AutoProcessor.from_pretrained(CLIP_MODEL),
      CLIPTextModelWithProjection.from_pretrained(CLIP_MODEL, options),
      CLIPVisionModelWithProjection.from_pretrained(CLIP_MODEL, options),
    ]);
    return { tokenizer, processor, textModel, visionModel };
  },
};

// One promise per model, so ten concurrent first calls still load one model.
function loadOnce(kind) {
  if (!loading[kind]) {
    status[kind] = 'loading';
    loading[kind] = modelLoader[kind]()
      .then((value) => {
        status[kind] = 'ready';
        return value;
      })
      .catch((error) => {
        status[kind] = 'error';
        // Allow a later request to retry after a network or disk failure.
        loading[kind] = null;
        throw error;
      });
  }
  return loading[kind];
}

export function getModelStatus() {
  return { ...status };
}

function l2Normalize(vector) {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum);
  if (!norm) return vector.map(() => 0);
  return vector.map((value) => value / norm);
}

export async function embedTexts(texts) {
  if (!Array.isArray(texts) || texts.length === 0) return [];

  const extractor = await loadOnce('text');
  // An empty string has no tokens to pool; a space keeps the tokenizer happy.
  const input = texts.map((text) => String(text ?? '').trim() || ' ');
  const output = await extractor(input, { pooling: 'mean', normalize: true });
  const vectors = output.tolist();

  return vectors.map((vector) => Array.from(vector));
}

export async function embedQueryForClip(text) {
  const { tokenizer, textModel } = await loadOnce('clip');
  const inputs = tokenizer([String(text ?? '').trim() || ' '], {
    padding: true,
    truncation: true,
  });
  const { text_embeds: textEmbeds } = await textModel(inputs);

  return l2Normalize(Array.from(textEmbeds.data));
}

export async function embedImage(filePath) {
  const { processor, visionModel } = await loadOnce('clip');

  // CLIP expects RGB pixels. sharp also applies EXIF rotation, so the model
  // sees the image the same way a person does.
  const { data, info } = await sharp(filePath)
    .rotate()
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.channels !== 3) {
    throw new AppError('UNPROCESSABLE', 422, 'Could not read the image as RGB');
  }

  const image = new RawImage(new Uint8ClampedArray(data), info.width, info.height, 3);
  const inputs = await processor(image);
  const { image_embeds: imageEmbeds } = await visionModel(inputs);

  return l2Normalize(Array.from(imageEmbeds.data));
}

// Optional boot warm-up. Failures are not fatal: the first request retries.
export async function warmModels() {
  await Promise.allSettled([loadOnce('text'), loadOnce('clip')]);
}

// Test hook: drop the cached promises so a fake loader can be installed.
export function resetModels() {
  status.text = 'not_loaded';
  status.clip = 'not_loaded';
  loading.text = null;
  loading.clip = null;
}
