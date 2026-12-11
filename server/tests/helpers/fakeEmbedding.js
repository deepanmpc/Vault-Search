// Deterministic vectors for ingestion tests. No model, no network, not async math
// that depends on time: the same text always gives the same 384 or 512 numbers.
import { createHash } from 'node:crypto';

export const TEXT_DIM = 384;
export const CLIP_DIM = 512;

function vectorFor(value, dim) {
  const digest = createHash('sha256').update(String(value)).digest();
  const raw = Array.from({ length: dim }, (_, index) => digest[index % digest.length] / 255 + 0.01);
  const norm = Math.sqrt(raw.reduce((sum, number) => sum + number * number, 0));
  return raw.map((number) => number / norm);
}

export async function embedTexts(texts = []) {
  return texts.map((text) => vectorFor(text, TEXT_DIM));
}

export async function embedImage(filePath) {
  return vectorFor(filePath, CLIP_DIM);
}
