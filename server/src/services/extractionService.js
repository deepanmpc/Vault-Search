// Turns a stored asset into plain text for chunking.
// Files are read through storageService so every path is checked against UPLOAD_DIR.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { PDFParse } from 'pdf-parse';
import { AppError } from '../utils/AppError.js';
import { resolvePath } from './storageService.js';

// A hard cap keeps one huge PDF from filling memory and the embedding queue.
export const MAX_TEXT_CHARS = 200_000;

// Removes null bytes, unifies line endings and collapses runs of spaces.
// Newlines are kept because paragraph breaks help the chunker.
export function normalizeText(raw) {
  return String(raw ?? '')
    .replaceAll('\u0000', '')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

async function readPdf(filePath) {
  const parser = new PDFParse({ data: await fsp.readFile(filePath) });
  try {
    // An empty pageJoiner removes pdf-parse's "-- 1 of 1 --" page marker,
    // so a PDF with no text layer comes back truly empty.
    const { text } = await parser.getText({ pageJoiner: '' });
    return text;
  } finally {
    await parser.destroy();
  }
}

export async function extractText(asset) {
  if (asset.type === 'note') {
    return normalizeText(`${asset.title ?? ''}\n\n${asset.noteContent ?? ''}`);
  }

  if (asset.type === 'image') {
    throw new AppError('UNPROCESSABLE', 422, 'Images have no text to extract');
  }

  if (!asset.storagePath) {
    throw new AppError('UNPROCESSABLE', 422, 'Asset has no stored file');
  }

  const filePath = resolvePath(asset.storagePath);
  const extension = path.extname(asset.storagePath).toLowerCase();
  const raw = extension === '.pdf' ? await readPdf(filePath) : await fsp.readFile(filePath, 'utf8');
  const text = normalizeText(raw);

  // A scanned PDF has pages but no text layer. OCR is out of scope, so fail clearly.
  if (!text) {
    const message =
      extension === '.pdf' ? 'No extractable text (scanned PDF?)' : 'No extractable text';
    throw new AppError('UNPROCESSABLE', 422, message);
  }

  return text;
}
