// Chunking edge cases: short text, overlap, long words and unicode.
import { describe, expect, it } from 'vitest';
import { chunkText } from '../../src/services/chunkingService.js';

const words = (count) => Array.from({ length: count }, (_, index) => `word${index}`).join(' ');

function hasLoneSurrogate(text) {
  return text.toWellFormed() !== text;
}

describe('chunkText', () => {
  it('returns one chunk for short text', () => {
    const chunks = chunkText('A short note.');

    expect(chunks).toEqual([{ index: 0, text: 'A short note.' }]);
  });

  it('returns no chunks for empty or whitespace text', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n\n  ')).toEqual([]);
  });

  it('never exceeds the size and never returns an empty chunk', () => {
    const chunks = chunkText(words(300), { size: 120, overlap: 20 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(120);
      expect(chunk.text.trim()).not.toBe('');
    }
    expect(chunks.map((chunk) => chunk.index)).toEqual(chunks.map((_, index) => index));
  });

  it('carries the overlap into the next chunk on a word boundary', () => {
    const chunks = chunkText(words(60), { size: 100, overlap: 30 });

    const head = chunks[1].text.split(' ')[0];
    expect(chunks[0].text.slice(-40)).toContain(head);
    // The overlap is a whole word, not a fragment.
    expect(head).toMatch(/^word\d+$/);
  });

  it('splits long text without spaces into size-limited pieces', () => {
    const text = 'a'.repeat(1000);
    const chunks = chunkText(text, { size: 200, overlap: 50 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(200);
      expect(chunk.text.replaceAll(' ', '')).toMatch(/^a+$/);
    }
  });

  it('keeps unicode characters intact', () => {
    const chunks = chunkText('😀'.repeat(300), { size: 51, overlap: 7 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(51);
      expect(hasLoneSurrogate(chunk.text)).toBe(false);
    }
  });

  it('prefers paragraph breaks', () => {
    const first = 'First paragraph about search.';
    const second = 'Second paragraph about images.';
    const chunks = chunkText(`${first}\n\n${second}`, { size: 30, overlap: 0 });

    expect(chunks.map((chunk) => chunk.text)).toEqual([first, second]);
  });

  it('rejects an overlap that is not smaller than the size', () => {
    expect(() => chunkText('hello', { size: 10, overlap: 10 })).toThrow(/overlap/);
    expect(() => chunkText('hello', { size: 10, overlap: -1 })).toThrow(/overlap/);
  });
});
