// API layer: stale search abort and asset request shapes.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/client.js', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  apiPath: (url) => String(url ?? '').replace(/^\/api(?=\/)/, ''),
}));

import { api } from '../api/client.js';
import * as searchApi from '../api/search.js';
import * as assetsApi from '../api/assets.js';

// A get that never settles until the test releases it, so two calls overlap.
function pendingGet(signals, resolvers) {
  return (_url, config) => {
    signals.push(config.signal);
    return new Promise((resolve) => resolvers.push(resolve));
  };
}

describe('search abort behaviour', () => {
  beforeEach(() => vi.clearAllMocks());

  it('aborts the previous search when a new one starts', async () => {
    const signals = [];
    const resolvers = [];
    api.get.mockImplementation(pendingGet(signals, resolvers));

    const first = searchApi.search({ q: 'first' });
    const second = searchApi.search({ q: 'second' });

    // The first request is still in flight, so starting the second cancels it.
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    resolvers.forEach((resolve) => resolve({ data: { results: [], total: 0, tookMs: 1 } }));
    await Promise.all([first, second]);
  });

  it('aborts the previous similar request when a new one starts', async () => {
    const signals = [];
    const resolvers = [];
    api.get.mockImplementation(pendingGet(signals, resolvers));

    const first = searchApi.similar('a1');
    const second = searchApi.similar('a2');

    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    resolvers.forEach((resolve) => resolve({ data: { results: [] } }));
    await Promise.all([first, second]);
  });
});

describe('asset API shapes', () => {
  beforeEach(() => vi.clearAllMocks());

  it('joins tags with commas on upload and reports progress', async () => {
    api.post.mockResolvedValue({ data: { asset: { id: 'a9' } } });
    const onProgress = vi.fn();
    const file = new File(['x'], 'a.txt', { type: 'text/plain' });

    const asset = await assetsApi.upload(file, { title: 'T', tags: ['one', 'two'] }, onProgress);
    expect(asset).toEqual({ id: 'a9' });

    const form = api.post.mock.calls[0][1];
    expect(form.get('tags')).toBe('one,two');
    expect(form.get('title')).toBe('T');
    expect(api.post.mock.calls[0][2].onUploadProgress).toBeTypeOf('function');
  });

  it('passes list params through', async () => {
    api.get.mockResolvedValue({ data: { items: [], total: 0, page: 2, limit: 20 } });
    await assetsApi.list({ type: 'image', page: 2 });
    expect(api.get).toHaveBeenCalledWith('/assets', {
      params: { type: 'image', status: undefined, tag: undefined, page: 2, limit: 20 },
    });
  });
});
