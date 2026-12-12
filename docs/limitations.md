# Known limitations and future work

From `AGENTS.md` section 13, updated with what this build found:

- **In-Node brute-force cosine search** (no ANN index) — fine for ~10–20k vectors per org; upgrade path: MongoDB Atlas Vector Search with the same stored vectors.
- **Local disk storage** — files live under `server/uploads/<orgId>/…`; upgrade path: S3-compatible object storage.
- **In-process queue** — `p-queue` concurrency 1 inside the API process; unfinished assets are re-queued on boot, but two API instances would not share the queue. Retries use a fixed 1 s delay, not exponential backoff.
- **No OCR** — text inside images or scanned PDFs is not searchable; CLIP matches visual concepts only. A PDF with no text layer fails with 422 instead of being marked ready.
- **First use is slow** — models download on first upload/search (fp32 cache 667 MB measured; `MODEL_DTYPE=q8` cache about 180 MB (see [docs/measurements.md](measurements.md))); set `WARM_MODELS_ON_BOOT=true` to pay at boot.
- **JWT in `localStorage`** (XSS tradeoff); no refresh tokens or logout denylist. `authenticate` reloads the user per request, so deletion and role changes take effect immediately.
- **Similarity thresholds are heuristic** — `MIN_TEXT_SCORE 0.25` / `MIN_CLIP_SCORE 0.18` were tuned on the demo data; a nonsense query can still return simple demo images because CLIP scores stay above the threshold. A real corpus needs its own calibration.
- **Rate limiter is per-process memory** — limits reset on restart and are not shared across instances; skipped when `NODE_ENV=test`. The global 300/15 min can be hit by long thumbnail-heavy sessions (tiles then show a placeholder).
- **Email is globally unique** — one person cannot belong to two organizations with the same address.
- **Disk and database are not transactional** — `assetService` keeps them consistent, but editing files by hand on disk can leave rows behind.
- **Audit status (12 Dec 2026): 0 vulnerabilities.**
  `npm audit` and `npm audit --omit=dev` both report none after the
  mongoose 9 and react-router-dom 7 upgrades (commits `7df1889`, merge
  `1cf04c8`). The earlier advisories and why each did or did not apply
  here are recorded in git history (`46cfd0f`). Run `npm run audit:prod`
  to re-check the production set.
- **Client mirrors the upload allow-list and 10 MB cap** in `client/src/utils/uploadRules.js`; if `MAX_FILE_MB` changes, update it too (the server still enforces its own value).

Future work (not built): search by uploading an image (`POST /api/search/by-image`, stretch), Atlas Vector Search, shared rate-limit/queue stores, refresh tokens, dark mode, deployment. Docker Compose is built: see [docs/docker.md](docker.md).
