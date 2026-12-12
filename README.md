# VaultSearch

VaultSearch is a MERN web app (MongoDB, Express, React, Node.js) where a company's team uploads documents, notes and images into a shared workspace ("vault") and finds anything later with natural language — including images found by describing them, such as "whiteboard sketch of the payment flow" or "red circular logo". It solves a simple problem: company knowledge is scattered across PDFs, notes, screenshots and design files, and filename or keyword search fails when nobody remembers the exact words. VaultSearch extracts the text from each file, turns it into numbers ("embeddings") that capture meaning, and searches by meaning instead of by filename.

## Features

User workflows:

- **Onboarding:** register creates an organization and its first admin in one call; the admin adds members on the Team page; login uses a JWT (8 h).
- **Upload:** drag-and-drop or pick files (PDF, TXT, MD, PNG, JPG, WEBP, up to 10 MB each), add title, description and tags, or write a note. Files upload one at a time with per-file progress. Processing runs in the background; the Library page shows `pending → processing → ready | failed` and updates itself.
- **Search by meaning:** type a sentence ("invoice payment terms") and get documents and notes ranked by meaning, with the matching text highlighted, result count, search time, and badges showing why each result matched (meaning / image / keyword).
- **Image search:** describe a picture in words ("red circular logo") and get matching images, from the CLIP model, without any tags.
- **Find similar:** from any asset page, "Find similar" shows assets close to it. Image similarity uses the image vector; documents and notes use their first text chunk.
- **Team admin:** the admin lists members, adds users with a role, and deletes users (not themselves, and not the last admin). A member who opens the Team page is sent back to search.

Also included: library list/grid with type, status and tag filters; asset detail with preview (inline PDF viewer, image preview, note body), metadata edit, delete and reprocess for failed assets; dashboard stats; validation and one standard error shape on every endpoint; org-level data isolation (another organization's id returns `404`).

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| Runtime | Node.js 20+ (ESM) | One language on server and client; plain JavaScript + JSDoc, no TypeScript build step |
| API | Express 4 | helmet, cors, express-rate-limit, morgan; `app.js` builds the app, `server.js` owns listen/shutdown so tests import the app directly |
| DB | MongoDB 7 + Mongoose 8 | Must work on plain local MongoDB (no external vector DB); tenant documents carry `orgId` from the JWT |
| Search models | `@huggingface/transformers` (Transformers.js) running locally | No API keys and no Python service: MiniLM (`Xenova/all-MiniLM-L6-v2`, 384-d) embeds text, CLIP (`Xenova/clip-vit-base-patch32`, 512-d) embeds images and text queries so pictures can be found by description. Trade-off: first use downloads the models (see Setup) and embedding is CPU work in the API process |
| Queue | `p-queue` (in-process, concurrency 1) | Embedding is CPU-bound, so one job at a time is fastest; de-duplication keys stop double work. Trade-off: jobs do not cross processes; unfinished assets are re-queued on boot |
| Fusion | Reciprocal Rank Fusion (RRF) | The three ranked lists (semantic text, semantic image, keyword) have incomparable scores, so only rank matters: `score = Σ 1 / (60 + rank)`. No score calibration is needed between MiniLM, CLIP and MongoDB text scores |
| Vector search | In-Node cosine scan | Keeps plain MongoDB working; measured fine to ~10–20k vectors per org. Upgrade path: Atlas Vector Search with the same stored vectors |
| Validation | zod (one schema per route) | One schema per body/query/params; errors come out as `{ path, message }` for the client |
| Auth | bcryptjs + jsonwebtoken | JWT in `Authorization: Bearer`; payload is `{ sub, orgId, role }`; `authenticate` reloads the user per request, so delete/role changes apply at once |
| Uploads | multer (disk storage) | MIME **and** extension allow-list, `MAX_FILE_MB` (default 10), randomised stored filenames (`<orgId>/<uuid>.<ext>`); files are served only through authenticated endpoints |
| Images | sharp | 320 px webp thumbnails; EXIF rotation and alpha flattening before CLIP inference |
| Extraction | pdf-parse v2 (PDF), fs (txt/md) | Text layer only (no OCR, by design); scanned PDFs fail with a clear 422 |
| Frontend | React 18 + Vite + React Router 6 + Axios, Tailwind CSS v3 | Search state lives only in the URL; uploads are sequential with progress; thumbnails are fetched as authenticated blobs, never public paths |
| Tests | Vitest + Supertest + mongodb-memory-server (server); Vitest + React Testing Library + jsdom (client) | The embedding service is replaced by a deterministic fake (`searchDeps` / `ingestionDeps` / `modelLoader`), so tests need no network, no model download and no real database |

## Architecture

See [`docs/architecture.md`](docs/architecture.md) for the full diagrams (ingestion and search sequences, ER diagram of the four collections) and a plain-language explanation of how search works.

Ingestion (background, after upload answers `202`):

```mermaid
sequenceDiagram
    participant U as User
    participant A as API
    participant Q as Ingestion queue (p-queue, concurrency 1)
    participant D as MongoDB
    U->>A: upload file or create note
    A->>A: validate type/size, random stored name
    A->>D: create Asset{status: pending}
    A-->>U: 202 {asset}
    A->>Q: enqueue(assetId)
    Q->>Q: extract text, chunk (800 chars, 100 overlap)
    Q->>Q: embed chunks / image (MiniLM, CLIP)
    Q->>D: store Embedding rows
    Q->>D: Asset{status: ready, chunkCount}
    Note over Q,D: on error attempts++, retry up to 3 tries, then status failed
```

Search (hybrid, three ranked lists fused by rank):

```mermaid
sequenceDiagram
    participant U as User
    participant A as API
    participant E as Embedding models
    participant D as MongoDB
    U->>A: GET /api/search?q=...&type=&tags=
    A->>E: MiniLM(q) and CLIP text(q)
    A->>D: load this org's text and image vectors (filtered by asset ids) + $text keyword hits
    A->>A: cosine top-K per list, thresholds, RRF fusion, group by asset
    A-->>U: ranked results {query, tookMs, total, results[].matchedBy}
```

### Data model

Four collections, all with timestamps; every tenant-owned document has an indexed `orgId`:

- **Organization** — `name`.
- **User** — `orgId`, `name`, unique lowercase `email`, `passwordHash` (`select:false`, bcrypt 10 rounds), `role` (`admin`|`member`).
- **Asset** — `orgId`, `ownerId`, `type` (`document`|`image`|`note`), `title`, `description`, `tags` (lowercase, unique, max 10), upload metadata, `storagePath`/`thumbnailPath` (never sent by the API), `noteContent` (notes only, returned only by `GET /assets/:id`), `status`, `attempts`, `chunkCount`.
- **Embedding** — `orgId`, `assetId`, `modality` (`text`|`image`), `model`, `dim` (384 or 512), `chunkIndex`, chunk `text` (text only), L2-normalised `vector`.

### Key design decisions and trade-offs

- **Tenant id only from the JWT.** Every tenant query filters by `orgId` from the token; cross-org access returns `404`, not `403`, so probing ids learns nothing. Cost: one indexed user lookup per authenticated request — this buys immediate revocation on delete/role change.
- **Local models, in-process queue, in-Node cosine.** Everything runs on one local MongoDB with no API keys. The cost is a large first model download, CPU-bound embedding with a single worker, and brute-force search that is fine to roughly 10–20k vectors per org (measured: about 30–40 ms per query at 2,000 chunks; 62–127 ms at 1,794 demo chunks).
- **RRF instead of score blending.** Rank fusion needs no calibration between MiniLM, CLIP and keyword scores. Constants live in `server/src/config/searchConfig.js` (`TEXT_TOP_K=50, IMAGE_TOP_K=50, KEYWORD_TOP_K=50, RRF_K=60, MIN_TEXT_SCORE=0.25, MIN_CLIP_SCORE=0.18, DEFAULT_LIMIT=20, MAX_LIMIT=50`); thresholds are starting values tuned on the demo data.
- **Files are never public.** Random stored names, MIME + extension allow-list, traversal guard in `storageService.resolvePath`, and every byte served through an authenticated, org-checked route.
- **Deterministic tests.** Embeddings are replaced by a hash-based fake in three injectable seams (`modelLoader`, `ingestionDeps`, `searchDeps`); the delete-during-processing race, boot requeue and retry budget are all tested offline.

## Setup and installation

Prerequisites:

- **Node.js 20+** and npm.
- **MongoDB:** a local MongoDB 7, an Atlas connection string, or none — `npm run dev:memory --workspace server` starts an ephemeral MongoDB via `mongodb-memory-server` (data is discarded on exit).

First-run model download: the embedding models download from Hugging Face on first use and are cached in `node_modules/@huggingface/transformers/.cache`. Measured on this machine: MiniLM 97 MB (about 90 s) and CLIP 1.4 GB for the fp32 text and vision graphs (about 5 min) on a home connection. `/api/health` shows `models: {text, clip}` progress (`not_loaded → loading → ready`). Set `WARM_MODELS_ON_BOOT=true` to pay this cost at boot instead of on the first upload or search.

Install and configure:

```bash
npm install
cp server/.env.example server/.env
cp client/.env.example client/.env
```

`server/.env` (all values validated by zod at startup; the server fails fast with every problem listed):

| Variable | Required | Notes |
| --- | --- | --- |
| `NODE_ENV` | no | `development` (default), `test`, `production` |
| `PORT` | no | API port, default `5000` |
| `MONGODB_URI` | yes | e.g. `mongodb://127.0.0.1:27017/vaultsearch` |
| `JWT_SECRET` | yes | At least 16 characters; at least 32 in production; the example placeholder is rejected |
| `JWT_EXPIRES_IN` | no | Default `8h` |
| `CLIENT_ORIGIN` | yes | The only CORS origin, e.g. `http://localhost:5173` |
| `UPLOAD_DIR` | no | Default `./uploads` |
| `MAX_FILE_MB` | no | Default `10` |
| `WARM_MODELS_ON_BOOT` | no | `true`/`false`, default `false` |

`client/.env` needs `VITE_API_URL` (API base URL, e.g. `http://localhost:5050/api`). If `MAX_FILE_MB` changes on the server, update the matching client cap in `client/src/utils/uploadRules.js` too; the server always enforces its own value.

## Running the app

```bash
npm run dev   # API + client together (concurrently)
```

- API: `http://localhost:5000/api` · Client: `http://localhost:5173`
- Check the API: `curl http://localhost:5000/api/health` → `{status, db, models}`. With the database down it still answers `200 {status:'ok', db:'down'}` — `status` describes the process, `db` the database — so a load balancer keeps sending requests while Mongo reconnects.
- Server only: `npm run dev --workspace server` · client only: `npm run dev --workspace client` · no local Mongo: `npm run dev:memory --workspace server`.
- Production-style run: `npm run build --workspace client`, then `npm run start --workspace server`.

Port notes: on macOS, AirPlay Receiver listens on port 5000. Either turn it off, or set `PORT=5050` in `server/.env` and `VITE_API_URL=http://localhost:5050/api` in `client/.env`.

Seed demo data (creates a demo organization, ingests 22 documents, 2 notes and 10 images, and waits for ingestion; models must be downloaded once):

```bash
node server/scripts/seed-demo.js --queries           # ~34 assets + 5 sample searches
node server/scripts/seed-demo.js --bulk=55 --queries # ~1,800 chunks, timing check
```

Demo credentials are printed by the script: the email is `demo-<timestamp>@example.com` (or pass `--email=you@example.com`), the password is `Demo1234`, and the organization is "Demo Workspace" (pass `--org=` to change it). Use `node server/scripts/smoke-embeddings.js` earlier for a manual real-model check (3 sentences + 2 images, prints dims and similarity scores).

## Testing

```bash
npm test                              # server + client
npm test --workspace server           # 249 server tests, about 30 s
npm test --workspace client           # 37 client tests
npm run coverage --workspace server   # v8 coverage with gates
npm run lint                          # ESLint, whole repo
npm run build                         # client production build
```

Server (19 files, 249 tests): deterministic and offline — embeddings replaced by fakes (`searchDeps` is swapped in every suite that reaches search), an in-memory MongoDB per file, isolated data per test. Coverage: **92.29% lines overall** (`src/server.js` and `scripts/**` excluded as entry points), with gates that fail the run below 80% lines in `src/services` and `src/middleware` (75% overall). Covered: every protected route without a token (401), every admin route as a member (403), tenant isolation for every asset/search endpoint (all 404), token abuse (expired/tampered/wrong secret/no subject), upload validation (type, size, MIME spoofing, zero-byte), notes and metadata edits, ingestion lifecycle (pending → ready, retries → failed, stuck-processing recovery, delete during processing), search ranking (fusion unit tests with known lists), `q` bounds (0, 1, 300, 301), combined filters, find-similar edge cases, error shape and mapping, health with the database down, chunking (incl. Unicode-safe cuts), similarity, validators and storage traversal guard.

Client (6 files, 37 tests, Vitest + Testing Library + jsdom, API mocked at the `api/*` module boundary): Login/Register validation and server-error display, success redirect; ProtectedRoute/AdminRoute redirects (a member never sees Team); UploadDropzone type/size rejection, acceptance and progress; Search page debounce, loading → results → empty → error, URL sync, abort of stale requests, find-similar banner; `useAuthedObjectUrl` create/revoke.

Manual smoke script (not part of CI): `node server/scripts/smoke-embeddings.js` runs the real models once and prints vector dimensions and similarity scores.

## Screenshots and demo

All screenshots are 1280×900 with the demo seed loaded, in [`docs/screenshots/`](docs/screenshots/).

**Sign in** — the split login page ([`login.png`](docs/screenshots/login.png)):

![Sign-in page](docs/screenshots/login.png)

**Search home** — after sign-in, type a query or use an example ([`search-home.png`](docs/screenshots/search-home.png)):

![Search home page](docs/screenshots/search-home.png)

**Search by meaning** — `/?q=invoice payment terms` shows the result count, search time, highlighted text, and why each result matched ([`search-results.png`](docs/screenshots/search-results.png)):

![Search results for invoice payment terms](docs/screenshots/search-results.png)

**Find images by description** — `/?q=red circular logo&type=image` returns matching pictures ([`search-images.png`](docs/screenshots/search-images.png)):

![Image search for red circular logo](docs/screenshots/search-images.png)

**Find similar** — from any asset page, "Find similar" shows nearby assets ([`search-similar.png`](docs/screenshots/search-similar.png)):

![Find similar results](docs/screenshots/search-similar.png)

**No results** — a query with no matches shows a clear empty panel ([`search-empty.png`](docs/screenshots/search-empty.png)):

![No results page](docs/screenshots/search-empty.png)

**Library** — stats, upload area, and grid view; uploads process in the background ([`library-grid.png`](docs/screenshots/library-grid.png)):

![Library page](docs/screenshots/library-grid.png)

**Asset details** — preview, edit form, and processing status for a document ([`asset-detail-document.png`](docs/screenshots/asset-detail-document.png)) and an image ([`asset-detail-image.png`](docs/screenshots/asset-detail-image.png)):

![Document asset detail](docs/screenshots/asset-detail-document.png)

![Image asset detail](docs/screenshots/asset-detail-image.png)

**Team admin** — members list and add-member form ([`team.png`](docs/screenshots/team.png)):

![Team page](docs/screenshots/team.png)

Still TODO: `register.png`, `member-blocked.png`, `library-list.png`, `upload-progress.png`, `new-note.png`, `asset-detail-pdf.png`, `asset-failed.png`. The capture list is in [`docs/screenshots/README.md`](docs/screenshots/README.md).

Demo GIF/video: TODO — record a short walkthrough (upload → search by meaning → image search → find similar) as `docs/screenshots/demo.gif` or link a video here. Until then, run the seed and click through: the five `--queries` searches are a good script.

## API overview

Base `/api`. All routes except `POST /auth/register`, `POST /auth/login` and `GET /health` require `Authorization: Bearer <jwt>`. Every error uses one shape: `{ "error": { "code": "...", "message": "...", "details": [{ "path": "email", "message": "Invalid email" }] } }` with codes `VALIDATION_ERROR` 400 · `UNAUTHORIZED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `CONFLICT` 409 · `PAYLOAD_TOO_LARGE` 413 · `UNSUPPORTED_MEDIA_TYPE` 415 · `UNPROCESSABLE` 422 · `RATE_LIMITED` 429 · `INTERNAL_ERROR` 500 (no stack leak in production).

| Method & path | Auth | Success |
| --- | --- | --- |
| `POST /auth/register` | public | `201 {token,user,organization}` |
| `POST /auth/login` | public | `200 {token,user}` (same error for wrong email/password) |
| `GET /auth/me` | any | `200 {user,organization}` |
| `GET` / `POST /team` | admin | `200 {items}` / `201 {user}` |
| `DELETE /team/:userId` | admin | `204` (not self, not last admin) |
| `POST /assets/upload` | any | `202 {asset}` (multipart `file`, title?, description?, tags?) |
| `POST /assets/note` | any | `202 {asset}` |
| `GET /assets` | any | `200 {items,total,page,limit}` (type/status/tag/page/limit) |
| `GET /assets/:id` | any | `200 {asset}` (note body included for notes) |
| `GET /assets/:id/file` · `GET /assets/:id/thumbnail` | any | file stream, org-checked |
| `PATCH /assets/:id` | owner/admin | `200 {asset}` (re-embeds image metadata) |
| `DELETE /assets/:id` | owner/admin | `204` (embeddings + files removed) |
| `POST /assets/:id/reprocess` | owner/admin | `202 {asset}` (failed assets only) |
| `GET /search?q=&type=&tags=&limit=` | any | `200 {query,tookMs,total,results[]}` |
| `GET /search/similar/:assetId` | any | `200 {results}` |
| `GET /stats` | any | `200 {byType,byStatus,total}` |
| `GET /health` | public | `200 {status,db,models:{text,clip}}` |

The full contract (body schemas, result item shape, security rules) is in `AGENTS.md` section 6. Search result items carry `assetId, type, title, tags, snippet, score` (RRF points), `matchedBy` (e.g. `["semantic-image","keyword"]`), `thumbnailUrl` for images, and `createdAt`. JWT payload: `{ sub, orgId, role }`, expires in `JWT_EXPIRES_IN` (default `8h`). Rate limits: `/auth/*` 20 req / 15 min / IP (skipped in tests), global 300 req / 15 min.

## AI development experience

This project was built with an AI coding assistant (Code0 / Freebuff) across 12 steps in `AGENTS.md` section 14. The full, honest log — what was asked, what the tool produced, what the author verified by running code and tests, and every real bug found in generated output — is in [`CODE0_LOG.md`](CODE0_LOG.md). The rule used throughout: never keep generated code that cannot be explained line by line; read the installed library's own docs/types when an API differs from memory; run the tests and the live app before claiming anything works.

## Code0 tasks

Five concrete tasks (full detail in `CODE0_LOG.md`):

1. **Step 4 — embedding service against the real library.** Task: wire `@huggingface/transformers`, pdf-parse v2 and sharp. How it helped: produced `extractionService`, `chunkingService`, `embeddingService`, `similarity`, `imageService` and offline unit tests in one pass. Verified independently: read the installed package types (pdf-parse v2 is a `PDFParse` class, not the v1 function; the combined CLIP model refuses text-only input, so text and vision encoders load separately), ran the real-model smoke script (384-d/512-d vectors, sane similarities). Outcome: lazy, once-only model loading with real status on `/api/health`.
2. **Step 6 — hybrid search + RRF.** Task: three ranked lists with rank fusion, filters, find-similar, demo seed. How it helped: first draft of `searchService` plus fusion/search tests. Verified independently: the seed run exposed a real ranking bug — RRF added a point per chunk, so long documents outranked better single matches; fixed with a per-list seen set and a unit test, then checked five real-model queries end to end.
3. **Step 10 — server test completeness.** Task: audit coverage against the spec, add v8 coverage gates, make the suite deterministic. How it helped: new table-driven suites (`access`, `isolation`, `errors`, `upload`) and helpers. Verified independently: three identical full runs (249 tests), plus reading each failure — two were test bugs (empty PATCH body answering 400 before the 404 check; `instanceof` across two `AppError` copies after `vi.resetModules()`), no production bug.
4. **Step 11 — client tests and hardening.** Task: 37 client tests plus a security/UX pass. How it helped: drafted the suites and the audit. Verified independently: fresh `npm ci` run; live cross-tenant calls (org B → 404 for asset, file, thumbnail); 2,000-chunk latency measurement (~30–40 ms). Bugs found in the generated work itself and fixed: an env edit that dropped `NODE_ENV` broke the test rate-limit skip; two suites reached a real model download and timed out offline — both now swap `searchDeps` for the fake.
5. **Step 12 — documentation (this README).** Task: restructure docs into the required order with flows, ER summary and honest limitations. How it helped: draft structure and tables. Verified independently: every number and credential was read from the repo or re-measured (coverage 92.29% lines after fixing the `@vitest/coverage-v8` hoisting so `npm run coverage` resolves from the root vitest; seed counts 22 docs + 2 notes + 10 images; model sizes from the local cache). Anything the author must still do is marked `TODO` (screenshots, demo link, publishing).

## Known limitations and future work

From `AGENTS.md` section 13, updated with what this build found:

- **In-Node brute-force cosine search** (no ANN index) — fine for ~10–20k vectors per org; upgrade path: MongoDB Atlas Vector Search with the same stored vectors.
- **Local disk storage** — files live under `server/uploads/<orgId>/…`; upgrade path: S3-compatible object storage.
- **In-process queue** — `p-queue` concurrency 1 inside the API process; unfinished assets are re-queued on boot, but two API instances would not share the queue. Retries use a fixed 1 s delay, not exponential backoff.
- **No OCR** — text inside images or scanned PDFs is not searchable; CLIP matches visual concepts only. A PDF with no text layer fails with 422 instead of being marked ready.
- **First use is slow** — models download on first upload/search (MiniLM 97 MB, CLIP 1.4 GB); set `WARM_MODELS_ON_BOOT=true` to pay at boot.
- **JWT in `localStorage`** (XSS tradeoff); no refresh tokens or logout denylist. `authenticate` reloads the user per request, so deletion and role changes take effect immediately.
- **Similarity thresholds are heuristic** — `MIN_TEXT_SCORE 0.25` / `MIN_CLIP_SCORE 0.18` were tuned on the demo data; a nonsense query can still return simple demo images because CLIP scores stay above the threshold. A real corpus needs its own calibration.
- **Rate limiter is per-process memory** — limits reset on restart and are not shared across instances; skipped when `NODE_ENV=test`. The global 300/15 min can be hit by long thumbnail-heavy sessions (tiles then show a placeholder).
- **Email is globally unique** — one person cannot belong to two organizations with the same address.
- **Disk and database are not transactional** — `assetService` keeps them consistent, but editing files by hand on disk can leave rows behind.
- **`npm audit` advisories remain** that need breaking major upgrades: `mongodb` via mongoose 8 (fix: mongoose 9) and `react-router` 6 (fix: react-router-dom 7); non-breaking fixes are applied.
- **Client mirrors the upload allow-list and 10 MB cap** in `client/src/utils/uploadRules.js`; if `MAX_FILE_MB` changes, update it too (the server still enforces its own value).

Future work (not built): search by uploading an image (`POST /api/search/by-image`, stretch), Atlas Vector Search, shared rate-limit/queue stores, refresh tokens, dark mode, Docker Compose, deployment.

## License

MIT — see [`LICENSE`](LICENSE). See `AGENTS.md` for the full scope, architecture and API contract, and [`docs/INTERVIEW_NOTES.md`](docs/INTERVIEW_NOTES.md) for component Q&A and [`docs/interview-notes.md`](docs/interview-notes.md) for the author's per-step notes.
