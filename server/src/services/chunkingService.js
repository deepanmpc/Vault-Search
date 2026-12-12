// Splits text into overlapping windows for embedding.
// Pure function: same input always gives the same chunks, so it is easy to test.

const SENTENCE_SPLIT = /(?<=[.!?…])\s+/;

function isLowSurrogate(code) {
  return code >= 0xdc00 && code <= 0xdfff;
}

// Never cut between the two halves of an emoji or other surrogate pair.
function safeCut(text, index) {
  let cut = index;
  while (cut > 0 && isLowSurrogate(text.charCodeAt(cut))) cut -= 1;
  return cut;
}

// A single word or sentence longer than the window: cut it, preferring a space.
function hardSplit(text, size) {
  const parts = [];
  let rest = text;

  while (rest.length > size) {
    let cut = rest.lastIndexOf(' ', size);
    cut = safeCut(rest, cut <= 0 ? size : cut);
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }

  if (rest) parts.push(rest);
  return parts;
}

// Paragraphs first, then sentences, so a chunk rarely breaks a thought.
function toUnits(text, size) {
  return text
    .split(/\n{2,}/)
    .flatMap((paragraph) => paragraph.split(SENTENCE_SPLIT))
    .flatMap((unit) => (unit.length > size ? hardSplit(unit, size) : [unit]))
    .map((unit) => unit.trim())
    .filter(Boolean);
}

// Carry the end of the previous chunk forward, starting at a word boundary.
// In unbroken text there is no boundary, so the raw tail is used instead.
function overlapTail(text, overlap) {
  if (overlap <= 0 || !text) return '';
  const start = safeCut(text, text.length - overlap);
  const tail = text.slice(start);
  const firstSpace = tail.search(/\s/);
  return (firstSpace === -1 ? tail : tail.slice(firstSpace + 1)).trim();
}

export function chunkText(text, { size = 800, overlap = 100 } = {}) {
  if (!Number.isInteger(size) || size < 1) {
    throw new Error('chunk size must be a positive integer');
  }
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= size) {
    throw new Error('overlap must be an integer >= 0 and smaller than size');
  }

  const clean = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!clean) return [];

  const chunks = [];
  let current = '';
  // Long units are cut smaller than the window so the overlap still fits.
  const unitSize = Math.max(1, size - overlap);

  for (const unit of toUnits(clean, unitSize)) {
    if (!current) {
      current = unit;
      continue;
    }

    const joined = `${current} ${unit}`;
    if (joined.length <= size) {
      current = joined;
      continue;
    }

    chunks.push(current);
    // Shrink the overlap when the next unit needs more room. Units are already
    // <= size, so the new current can never exceed the window.
    const room = size - unit.length - 1;
    const tail = room > 0 ? overlapTail(current, Math.min(overlap, room)) : '';
    current = tail ? `${tail} ${unit}` : unit;
  }

  if (current) chunks.push(current);

  return chunks.map((chunkTextValue, index) => ({ index, text: chunkTextValue }));
}
