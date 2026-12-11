// Model loading behaviour without downloading a model: status, one load for
// concurrent callers, error state and retry.
import { afterEach, describe, expect, it } from 'vitest';
import {
  embedTexts,
  getModelStatus,
  modelLoader,
  resetModels,
} from '../../src/services/embeddingService.js';

const originalTextLoader = modelLoader.text;

// A stand-in for the feature-extraction pipeline: deterministic 384-d output.
function fakeExtractor() {
  return async (input, options) => {
    expect(options).toEqual({ pooling: 'mean', normalize: true });
    return {
      tolist: () =>
        input.map((_, row) =>
          Array.from({ length: 384 }, (_, column) => (row + 1) / (column + 1)),
        ),
    };
  };
}

afterEach(() => {
  modelLoader.text = originalTextLoader;
  resetModels();
});

describe('embeddingService', () => {
  it('starts with both models unloaded', () => {
    expect(getModelStatus()).toEqual({ text: 'not_loaded', clip: 'not_loaded' });
  });

  it('returns 384 numbers per text and reports ready', async () => {
    modelLoader.text = async () => fakeExtractor();

    const vectors = await embedTexts(['one', 'two']);

    expect(vectors).toHaveLength(2);
    expect(vectors[0]).toHaveLength(384);
    expect(getModelStatus().text).toBe('ready');
    expect(getModelStatus().clip).toBe('not_loaded');
  });

  it('shares one loading promise between concurrent first calls', async () => {
    let calls = 0;
    modelLoader.text = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return fakeExtractor();
    };

    await Promise.all([embedTexts(['a']), embedTexts(['b']), embedTexts(['c'])]);

    expect(calls).toBe(1);
  });

  it('marks an error and allows a retry', async () => {
    modelLoader.text = async () => {
      throw new Error('download failed');
    };

    await expect(embedTexts(['a'])).rejects.toThrow('download failed');
    expect(getModelStatus().text).toBe('error');

    modelLoader.text = async () => fakeExtractor();
    await expect(embedTexts(['a'])).resolves.toHaveLength(1);
    expect(getModelStatus().text).toBe('ready');
  });

  it('returns no vectors for an empty input list', async () => {
    await expect(embedTexts([])).resolves.toEqual([]);
  });
});
