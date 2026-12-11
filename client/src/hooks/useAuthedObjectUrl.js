// Fetches a protected file with the JWT and exposes it as a revocable blob URL.
import { useEffect, useState } from 'react';
import { api, apiPath } from '../api/client.js';

export function useAuthedObjectUrl(url) {
  const [state, setState] = useState({ objectUrl: null, error: null, loading: Boolean(url) });

  useEffect(() => {
    if (!url) {
      setState({ objectUrl: null, error: null, loading: false });
      return undefined;
    }

    let cancelled = false;
    let created = null;
    setState({ objectUrl: null, error: null, loading: true });

    api
      .get(apiPath(url), { responseType: 'blob' })
      .then(({ data }) => {
        const nextUrl = URL.createObjectURL(data);
        if (cancelled) {
          URL.revokeObjectURL(nextUrl);
          return;
        }
        created = nextUrl;
        setState({ objectUrl: nextUrl, error: null, loading: false });
      })
      .catch((error) => {
        if (!cancelled) setState({ objectUrl: null, error: error.message, loading: false });
      });

    return () => {
      cancelled = true;
      // Blob URLs live until revoked; a long grid of cards would leak memory.
      if (created) URL.revokeObjectURL(created);
    };
  }, [url]);

  return state;
}
