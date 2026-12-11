// Polling helpers for async ingestion. The queue runs in the same process, but
// the HTTP response does not wait for it, so tests must wait for the end state.
import { Asset } from '../../src/models/Asset.js';

export async function waitFor(check, { timeoutMs = 5000, intervalMs = 25 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error('Timed out waiting for condition');
}

export async function waitForStatus(assetId, status, options = {}) {
  return waitFor(async () => {
    const asset = await Asset.findById(assetId);
    return asset?.status === status ? asset : null;
  }, options);
}
