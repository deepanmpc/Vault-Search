# Known limitations and future work

From `AGENTS.md` section 13, updated with what this build found:

- **In-Node brute-force cosine search** (no ANN index) — fine for ~10–20k vectors per org; upgrade path: MongoDB Atlas Vector Search with the same stored vectors.
- **Local disk storage** — files live under `server/uploads/<orgId>/…`; upgrade path: S3-compatible object storage.
- **In-process queue** — `p-queue` concurrency 1 inside the API process; unfinished assets are re-queued on boot, but two API instances would not share the queue. Retries use a fixed 1 s delay, not exponential backoff.
- **No OCR** — text inside images or scanned PDFs is not searchable; CLIP matches visual concepts only. A PDF with no text layer fails with 422 instead of being marked ready.
- **First use is slow** — models download on first upload/search (MiniLM cache 97 MB, CLIP cache 595 MB); set `WARM_MODELS_ON_BOOT=true` to pay at boot.
- **JWT in `localStorage`** (XSS tradeoff); no refresh tokens or logout denylist. `authenticate` reloads the user per request, so deletion and role changes take effect immediately.
- **Similarity thresholds are heuristic** — `MIN_TEXT_SCORE 0.25` / `MIN_CLIP_SCORE 0.18` were tuned on the demo data; a nonsense query can still return simple demo images because CLIP scores stay above the threshold. A real corpus needs its own calibration.
- **Rate limiter is per-process memory** — limits reset on restart and are not shared across instances; skipped when `NODE_ENV=test`. The global 300/15 min can be hit by long thumbnail-heavy sessions (tiles then show a placeholder).
- **Email is globally unique** — one person cannot belong to two organizations with the same address.
- **Disk and database are not transactional** — `assetService` keeps them consistent, but editing files by hand on disk can leave rows behind.
- **`npm audit` advisories on main (fixed on branch `deps/mongoose9-react-router7`, not merged)** — run `npm run audit:prod` to see the production set. As of December 2026, `npm audit` and `npm audit --omit=dev` both report the same 4 packages (all in production):
  - `mongodb` 7.10.0 via mongoose 8.24.13 — **critical**. Three advisories: SRV validation can redirect traffic (GHSA-qmhq-mh7j-xr7c, CWE-180), a timeout can expose other users' replies (GHSA-77w5-j825-v4qm, CWE-226), and OIDC ENVIRONMENT confusion can leak callback tokens (GHSA-c5cf-gf4q-92vj, CWE-923). This app does not use SRV (plain `mongodb://` URIs only) or OIDC, so the first and third do not apply here; the timeout one needs a shared server with concurrent operations. Still fixed by the mongoose 9 upgrade.
  - `mongoose` — **critical** (same mongodb advisories, via the driver). Fix: mongoose 9.
  - `react-router` 6.30.6 via react-router-dom 6 — **high**. Open redirect via backslash/tab in `Link`/`useNavigate` (GHSA-wrjc-x8rr-h8h6, GHSA-7m2v-44vx-v55w), constructor injection in SSR hydration (GHSA-337j-9hxr-rhxg), and a ReDoS in `matchPath` (GHSA-x8j4-g9rr-8j87). This app has no SSR, and every `navigate`/`Link` target is a hard-coded internal path or an id from the API — the only dynamic one, the post-login redirect, comes from `location.state.from.pathname` set by `ProtectedRoute` to the current internal path, never from a URL parameter. A crafted link therefore cannot turn it into an open redirect. Still fixed by the react-router-dom 7 upgrade.
  - `react-router-dom` — **moderate** (same react-router advisories). Fix: react-router-dom 7.
  The upgrade branch (`deps/mongoose9-react-router7`, commit `7df1889` before docs) changes only `server/package.json`, `client/package.json` and the lockfile — no code changes were needed. On that branch lint, all 286 tests, the client build and `npm audit` (full and `--omit=dev`: 0 vulnerabilities) pass. It is **not merged** yet; see the I7 task report for the recommendation.
- **Client mirrors the upload allow-list and 10 MB cap** in `client/src/utils/uploadRules.js`; if `MAX_FILE_MB` changes, update it too (the server still enforces its own value).

Future work (not built): search by uploading an image (`POST /api/search/by-image`, stretch), Atlas Vector Search, shared rate-limit/queue stores, refresh tokens, dark mode, Docker Compose, deployment.
