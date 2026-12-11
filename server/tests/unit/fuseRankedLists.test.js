// Reciprocal Rank Fusion maths: exact scores, overlap, ties and chunk grouping.
import { describe, expect, it } from 'vitest';
import { fuseRankedLists } from '../../src/services/searchService.js';

const list = (source, items) => ({ source, items });

describe('fuseRankedLists', () => {
  it('scores one list as 1 / (k + rank)', () => {
    const fused = fuseRankedLists(
      [list('semantic-text', [{ assetId: 'a' }, { assetId: 'b' }])],
      { k: 60 },
    );

    expect(fused.map((entry) => entry.assetId)).toEqual(['a', 'b']);
    expect(fused[0].score).toBeCloseTo(1 / 61, 12);
    expect(fused[1].score).toBeCloseTo(1 / 62, 12);
    expect(fused[0].matchedBy).toEqual(['semantic-text']);
  });

  it('adds the points when the same asset appears in two lists', () => {
    const fused = fuseRankedLists(
      [
        list('semantic-text', [{ assetId: 'a' }, { assetId: 'b' }]),
        list('keyword', [{ assetId: 'b' }, { assetId: 'a' }]),
      ],
      { k: 60 },
    );

    expect(fused[0].score).toBeCloseTo(1 / 61 + 1 / 62, 12);
    expect(fused[0].matchedBy).toEqual(['semantic-text', 'keyword']);
    // Equal totals keep the order they were first seen in.
    expect(fused.map((entry) => entry.assetId)).toEqual(['a', 'b']);
  });

  it('counts an asset once per list, at its best rank', () => {
    const fused = fuseRankedLists(
      [
        list('semantic-text', [
          { assetId: 'x', text: 'best chunk', score: 0.9 },
          { assetId: 'y', text: 'other', score: 0.8 },
          { assetId: 'x', text: 'later chunk', score: 0.7 },
        ]),
      ],
      { k: 60 },
    );

    const x = fused.find((entry) => entry.assetId === 'x');
    expect(x.score).toBeCloseTo(1 / 61, 12);
    expect(x.bestChunk).toBe('best chunk');
  });

  it('keeps the chunk with the highest score across lists', () => {
    const fused = fuseRankedLists(
      [
        list('semantic-text', [{ assetId: 'x', text: 'semantic chunk', score: 0.4 }]),
        list('keyword', [{ assetId: 'x', text: 'keyword chunk', score: 0.9 }]),
      ],
      { k: 60 },
    );

    expect(fused[0].bestChunk).toBe('keyword chunk');
  });

  it('uses a larger k to flatten rank differences', () => {
    const small = fuseRankedLists(
      [list('semantic-text', [{ assetId: 'a' }, { assetId: 'b' }])],
      { k: 1 },
    );
    const large = fuseRankedLists(
      [list('semantic-text', [{ assetId: 'a' }, { assetId: 'b' }])],
      { k: 60 },
    );

    expect(small[0].score - small[1].score).toBeGreaterThan(large[0].score - large[1].score);
  });

  it('returns an empty list for no input lists', () => {
    expect(fuseRankedLists([])).toEqual([]);
  });
});
