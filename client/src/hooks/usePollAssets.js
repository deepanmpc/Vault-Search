// Repeats a fetch while assets are still processing. Slows down after one minute
// so a stuck job does not cost a request every two seconds forever.
import { useEffect } from 'react';

const FAST_MS = 2000;
const SLOW_MS = 5000;
const SLOW_AFTER_MS = 60000;

export function usePollAssets({ active, poll }) {
  useEffect(() => {
    if (!active || !poll) return undefined;

    let cancelled = false;
    let timer;
    const startedAt = Date.now();

    async function tick() {
      await poll();
      if (cancelled) return;
      const delay = Date.now() - startedAt > SLOW_AFTER_MS ? SLOW_MS : FAST_MS;
      timer = setTimeout(tick, delay);
    }

    timer = setTimeout(tick, FAST_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, poll]);
}
