// Cosine/topK maths: the ranking step of search depends on these numbers.
import { describe, expect, it } from 'vitest';
import { cosine, dot, topK } from '../../src/services/similarity.js';

describe('dot', () => {
  it('multiplies matching components', () => {
    expect(dot([1, 2, 3], [4, 5, 6])).toBe(32);
  });
});

describe('cosine', () => {
  it('returns 1 for identical vectors and 0 for orthogonal ones', () => {
    expect(cosine([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 6);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0, 6);
  });

  it('returns 0 when one vector is all zeros', () => {
    expect(cosine([0, 0], [1, 1])).toBe(0);
  });

  it('accepts Float32Array input', () => {
    expect(cosine(Float32Array.from([2, 0]), Float32Array.from([3, 0]))).toBeCloseTo(1, 6);
  });
});

describe('topK', () => {
  const items = [
    { id: 'c', vector: [0, 1] },
    { id: 'a', vector: [1, 0] },
    { id: 'b', vector: [1, 1] },
  ];

  it('sorts by score, best first', () => {
    const result = topK([1, 0], items, 2);

    expect(result.map((item) => item.id)).toEqual(['a', 'b']);
    expect(result[0].score).toBeCloseTo(1, 6);
  });

  it('drops items below the minimum score and honours k', () => {
    const result = topK([1, 0], items, 10, 0.5);

    expect(result.map((item) => item.id)).toEqual(['a', 'b']);
    expect(topK([1, 0], items, 1).map((item) => item.id)).toEqual(['a']);
  });

  it('does not change the input items', () => {
    topK([1, 0], items, 2);
    expect(items[0].score).toBeUndefined();
  });
});
