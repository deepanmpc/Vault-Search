// Extraction from real files on disk: txt, md, notes and PDFs.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import {
  extractText,
  MAX_TEXT_CHARS,
  normalizeText,
} from '../../src/services/extractionService.js';

const ROOT = path.resolve(env.UPLOAD_DIR);
const ORG_DIR = path.join(ROOT, 'extraction-test');
const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

async function storedDocument(name, content) {
  const full = path.join(ORG_DIR, name);
  await fsp.mkdir(ORG_DIR, { recursive: true });
  if (Buffer.isBuffer(content)) await fsp.writeFile(full, content);
  else await fsp.writeFile(full, content, 'utf8');
  return { type: 'document', storagePath: `extraction-test/${name}` };
}

beforeAll(async () => {
  await fsp.mkdir(ORG_DIR, { recursive: true });
});

afterAll(async () => {
  await fsp.rm(ORG_DIR, { recursive: true, force: true });
});

describe('normalizeText', () => {
  it('strips null bytes, collapses spaces and caps the length', () => {
    expect(normalizeText('a\u0000b\r\n  c')).toBe('ab\nc');
    expect(normalizeText('x'.repeat(MAX_TEXT_CHARS + 50))).toHaveLength(MAX_TEXT_CHARS);
  });
});

describe('extractText', () => {
  it('reads a txt file and normalises it', async () => {
    const asset = await storedDocument('note.txt', 'Hello   vault.\r\n\r\nSecond line.');

    await expect(extractText(asset)).resolves.toBe('Hello vault.\n\nSecond line.');
  });

  it('reads a markdown file', async () => {
    const asset = await storedDocument('readme.md', '# Title\n\nSome **text**.');

    await expect(extractText(asset)).resolves.toBe('# Title\n\nSome **text**.');
  });

  it('builds note text from the title and body', async () => {
    const asset = { type: 'note', title: 'Meeting notes', noteContent: 'We talked about search.' };

    await expect(extractText(asset)).resolves.toBe('Meeting notes\n\nWe talked about search.');
  });

  it('extracts text from a real PDF', async () => {
    const asset = await storedDocument('text.pdf', await fsp.readFile(fixture('text.pdf')));

    const text = await extractText(asset);
    expect(text).toContain('VaultSearch sample PDF');
  });

  it('throws 422 for a PDF with no text layer', async () => {
    const asset = await storedDocument('empty.pdf', await fsp.readFile(fixture('empty.pdf')));

    await expect(extractText(asset)).rejects.toMatchObject({
      code: 'UNPROCESSABLE',
      status: 422,
      message: 'No extractable text (scanned PDF?)',
    });
  });

  it('refuses to extract text from an image', async () => {
    await expect(extractText({ type: 'image', storagePath: 'x.png' })).rejects.toMatchObject({
      code: 'UNPROCESSABLE',
    });
  });
});
