// useAuthedObjectUrl: blob URL creation and revocation lifecycle.
import { renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { api } from '../api/client.js';
import { useAuthedObjectUrl } from '../hooks/useAuthedObjectUrl.js';

vi.mock('../api/client.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn() } };
});

const blob = new Blob(['data'], { type: 'image/png' });

describe('useAuthedObjectUrl', () => {
  it('creates an object URL from the fetched blob', async () => {
    api.get.mockResolvedValue({ data: blob });
    const { result } = renderHook(() => useAuthedObjectUrl('/api/assets/a1/thumbnail'));
    await waitFor(() => expect(result.current.objectUrl).toMatch(/^blob:mock-/));
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('revokes the object URL on unmount', async () => {
    api.get.mockResolvedValue({ data: blob });
    const { result, unmount } = renderHook(() => useAuthedObjectUrl('/api/assets/a1/thumbnail'));
    await waitFor(() => expect(result.current.objectUrl).toBeTruthy());
    const created = URL.createObjectURL.mock.results.at(-1).value;
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(created);
  });

  it('revokes a late response that arrives after unmount', async () => {
    let resolveGet;
    api.get.mockReturnValue(
      new Promise((resolve) => {
        resolveGet = resolve;
      }),
    );
    const { unmount } = renderHook(() => useAuthedObjectUrl('/api/assets/a1/thumbnail'));
    unmount();
    resolveGet({ data: blob });
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });

  it('returns an error message when the fetch fails', async () => {
    api.get.mockRejectedValue(new Error('Asset not found'));
    const { result } = renderHook(() => useAuthedObjectUrl('/missing'));
    await waitFor(() => expect(result.current.error).toBe('Asset not found'));
    expect(result.current.objectUrl).toBeNull();
  });

  it('stays idle when there is no URL', async () => {
    const { result } = renderHook(() => useAuthedObjectUrl(null));
    expect(result.current).toEqual({ objectUrl: null, error: null, loading: false });
    expect(api.get).not.toHaveBeenCalled();
  });
});
