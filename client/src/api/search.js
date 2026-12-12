// Search API calls. A newer request of the same kind aborts the older one, so a
// fast typist never sees an old answer arrive late.
import axios from 'axios';
import { api } from './client.js';

const pending = new Map();

function cancelPrevious(key) {
  pending.get(key)?.abort();
  const controller = new AbortController();
  pending.set(key, controller);
  return controller;
}

function release(key, controller) {
  // Only drop the entry if it is still this request; a newer one may own it now.
  if (pending.get(key) === controller) pending.delete(key);
}

export function isCancel(error) {
  return axios.isCancel(error) || error?.code === 'ERR_CANCELED';
}

export async function search({ q, type, tags, limit = 20 } = {}) {
  const controller = cancelPrevious('search');

  try {
    const { data } = await api.get('/search', {
      params: {
        q,
        type: type || undefined,
        // The server takes a comma string and normalises it.
        tags: tags?.length ? tags.join(',') : undefined,
        limit,
      },
      signal: controller.signal,
    });
    return data;
  } finally {
    release('search', controller);
  }
}

export async function similar(id, limit = 20) {
  const controller = cancelPrevious('similar');
  const started = performance.now();

  try {
    const { data } = await api.get(`/search/similar/${id}`, {
      params: { limit },
      signal: controller.signal,
    });
    // This endpoint returns only results, so the time is measured here for the label.
    return {
      ...data,
      total: data.results.length,
      tookMs: Math.round(performance.now() - started),
    };
  } finally {
    release('similar', controller);
  }
}
