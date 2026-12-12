# VaultSearch

Search a company vault by meaning, not by filename — documents, notes and images, with semantic search in Node.js and no external vector database.

[![CI](https://github.com/deepanmpc/Vault-Search/actions/workflows/ci.yml/badge.svg)](https://github.com/deepanmpc/Vault-Search/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node 20+](https://img.shields.io/badge/node-20%2B-brightgreen.svg)](https://nodejs.org/)

![Search results for invoice payment terms](docs/screenshots/search-results.png)

People forget filenames, not meaning. A file is called `Scan_04_FINAL(2).pdf`, but the team remembers only that it has the payment terms. VaultSearch finds that file from a normal sentence. It also finds an image from a description, such as "red circular logo", with no tag and no exact filename.

## Try it in 3 minutes

You need Node.js 20+ and npm. You do not need a local MongoDB for this path.

```bash
git clone https://github.com/deepanmpc/Vault-Search.git
cd Vault-Search
npm install && npm run setup
```

`npm run setup` creates both `.env` files and generates a random
`JWT_SECRET`. It never overwrites an existing file. Then start the API
and the client in two terminals:

```bash
# Terminal 1 — API on an in-memory MongoDB (data resets when it stops)
npm run dev:memory --workspace server
```

```bash
# Terminal 2 — client
npm run dev --workspace client
```

Open http://localhost:5173. The API is at http://localhost:5000/api.

Seed demo data in a third terminal. It creates 22 documents,
2 notes and 10 images in the organization "Demo Workspace".
The script prints the login email. The password is `Demo1234`:

```bash
node server/scripts/seed-demo.js --queries
```

On first use the models download once: 699 MB in total
(MiniLM 90 MB, CLIP text 254 MB, CLIP vision 352 MB). The
app still opens, and `/api/health` shows the model state
(`not_loaded → loading → ready`). Upload and search wait
for the download to finish. For a smaller first download
(180 MB), set `MODEL_DTYPE=q8` in `server/.env` — measured
on the 5 seeded queries, top-1 results are unchanged.
Full numbers: [docs/model-benchmarks.md](docs/model-benchmarks.md).
See [docs/setup.md](docs/setup.md) for the full setup, the
env-variable table and the port notes.

## Run with Docker

You need Docker with the Compose plugin. One command starts MongoDB, the API and the client:

```bash
cp .env.docker.example .env.docker   # then set a real JWT_SECRET in it
docker compose up --build
```

Open http://localhost:5173. The API is at http://localhost:5050/api (host port 5050; on macOS AirPlay often uses 5000).

Trade-off: the default image is smaller, but both models (about 690 MB) download on first use, so the first upload or search is slow. Build with `PREFETCH_MODELS=true` (target `runtime-prefetched`) to bake them in: bigger image, fast first request. Details and fixes: [docs/docker.md](docs/docker.md).

## What you can do

- **Find an image by description.** Type "red circular logo" and get matching images, with no tags.
- **Search by meaning.** Type "invoice payment terms" and get documents and notes ranked by meaning, with the best matching text highlighted.
- **Find similar.** From any asset page, see the assets closest to that asset.
- **Work in teams.** Register creates an organization and
  its first admin. The admin adds members on the Team page.
  Each organization sees only its own data.
- **Upload and wait less.** Uploads answer at once. Text
  extraction, chunking and embedding run in the background.
  The Library page updates itself.
- **Get one error shape.** Every endpoint returns the same error format, so the client never has to guess.

Also included: library list and grid with type, status and tag filters; asset detail with preview (inline PDF viewer, image preview, note body); metadata edit; delete; reprocess for failed assets; and dashboard stats. Files can be PDF, TXT, MD, PNG, JPG or WEBP, up to 10 MB each.

## How search works in 60 seconds

1. **Turn words into numbers.** Two local models turn text
   and your search sentence into vectors. A vector is a list
   of numbers. Close meanings get close vectors.
2. **Cut long files into pieces.** A document is cut into pieces of about 800 characters, with a 100-character overlap between pieces. Each piece gets its own vector.
3. **Ask three ranked lists.** The server checks meaning in text (MiniLM), meaning in images (CLIP) and keyword matches in the chunk text. Weak matches are dropped by thresholds.
4. **Fuse by rank.** The lists use different score scales, so
   raw scores cannot be added. The server adds one point for
   rank 1, one for rank 2, and so on, in each list. This is
   Reciprocal Rank Fusion (RRF), with `RRF_K = 60`.
5. **Show one result per file.** Pieces of the same file
   become one result. The card shows the best text as a
   snippet. It also shows why the file matched, how many
   results there are, and how long the search took.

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

The ingestion diagram, the ER diagram and the full explanation are in [docs/architecture.md](docs/architecture.md). The API routes are in [docs/api.md](docs/api.md).

## Technologies

| Layer | Choice | Reason |
|---|---|---|
| Runtime | Node.js 20+ (ESM) | One language on server and client; no TypeScript build step |
| API | Express 4 | `app.js` builds the app and `server.js` owns listen, so tests import the app |
| Database | MongoDB 7 + Mongoose 9 | Works on plain local MongoDB; no external vector database |
| Search models | Transformers.js, local | MiniLM 384-d for text; CLIP 512-d for images; no API keys |
| Queue | p-queue, concurrency 1 | Embedding uses CPU, so one job at a time is fastest |
| Fusion | Reciprocal Rank Fusion | Rank needs no score calibration between the three lists |
| Vector search | In-Node cosine scan | Keeps plain MongoDB working; upgrade path is Atlas Vector Search |
| Validation | zod | One schema per route; errors return `{ path, message }` |
| Auth | bcryptjs + jsonwebtoken | JWT payload `{ sub, orgId, role }`, expires in 8 h by default |
| Uploads | multer | MIME and extension allow-list, 10 MB cap, random stored filenames |
| Images | sharp | 320 px webp thumbnails; EXIF rotation before CLIP |
| Extraction | pdf-parse v2, fs | Text layer only, by design; scanned PDFs fail with 422 |
| Frontend | React 18, Vite, React Router 6, Axios, Tailwind CSS v3 | Search state lives in the URL; thumbnails use authenticated blobs |
| Tests | Vitest, Supertest, Testing Library | Embeddings are faked in tests, so runs are offline |

## Architecture and key design decisions

- **Tenant ID comes only from the JWT.** Every query filters by that organization. Another organization's ID returns `404`, not `403`, so probing IDs learns nothing.
- **Local models, in-process queue, in-Node cosine.**
  Everything runs on one local MongoDB with no API keys. The
  cost is a large first download, CPU-bound embedding with
  one worker, and brute-force search that stays fast to
  roughly 10–20k vectors per organization.
- **RRF instead of score blending.** Rank fusion needs no
  calibration between models. Constants live in
  `server/src/config/searchConfig.js` (`TEXT_TOP_K=50`,
  `IMAGE_TOP_K=50`, `KEYWORD_TOP_K=50`, `RRF_K=60`,
  `MIN_TEXT_SCORE=0.25`, `MIN_CLIP_SCORE=0.18`).
- **Files are never public.** Stored filenames are random UUIDs under `<orgId>/`. Every byte is served through an authenticated, organization-checked route.
- **Deterministic tests.** Tests replace embeddings with a
  hash-based fake in three seams (`modelLoader`,
  `ingestionDeps`, `searchDeps`), so the suite needs no
  network, no model download and no real database.

Data model, in short — four collections, all with timestamps:

- **Organization** — `name`.
- **User** — `orgId`, `name`, unique lowercase `email`, `passwordHash` (`select:false`), `role` (`admin`|`member`).
- **Asset** — `orgId`, `ownerId`, `type` (`document`|`image`|`note`), title, tags, status (`pending → processing → ready | failed`), `chunkCount`. Stored paths are never sent by the API.
- **Embedding** — `orgId`, `assetId`, `modality` (`text`|`image`), `model`, `dim` (384 or 512), `chunkIndex`, chunk text (text only), L2-normalised vector.

Full diagrams and trade-offs: [docs/architecture.md](docs/architecture.md). Component questions and answers: [docs/design-qa.md](docs/design-qa.md).

## Setup and running

Prerequisites: Node.js 20+ and npm. The normal path also needs a MongoDB at `MONGODB_URI`. The in-memory path in "Try it in 3 minutes" needs no local MongoDB. Full steps: [docs/setup.md](docs/setup.md). It holds the env-variable table and the port notes, including the macOS AirPlay note for port 5000.

Essential commands:

```bash
npm run dev                                   # API + client together (needs MongoDB)
npm run dev:memory --workspace server         # API + ephemeral MongoDB
npm run dev --workspace client                # client only, http://localhost:5173
npm run build --workspace client              # production client build
npm run start --workspace server              # production-style API run
```

Check the API with `curl http://localhost:5000/api/health`.
It returns `{status, db, models}`. `status` is the process
state. `db` is the database state, so a down database still
answers `200` with `db:'down'`.

API routes, error codes and the result shape: [docs/api.md](docs/api.md). The full contract is in `AGENTS.md` section 6.

## Testing

- Server: 249 tests in 19 files. Client: 37 tests in 6 files.
- Coverage: 92.04% of lines overall (measured 12 Dec 2026: [docs/measurements.md](docs/measurements.md)), with gates at 80% lines in `src/services` and `src/middleware` (75% overall).
- Tests are offline and deterministic: embeddings are faked, MongoDB runs in memory per file, and no model download or network is needed.
- Run: `npm test` (server + client, about 30 s for server).
- Also: `npm run lint`, `npm run coverage --workspace server`, and `npm run build`.
- Covered: auth and RBAC (401/403), tenant isolation (404
  for every cross-org call), upload validation, the ingestion
  lifecycle, delete cascades, search ranking and fusion,
  chunking, similarity, validators and the error shape.

What the suites cover and how the fakes work: [docs/testing.md](docs/testing.md). The real models are checked by hand with `node server/scripts/smoke-embeddings.js`; that script is not part of CI.

## Screenshots and demo

All screenshots are 1280×900 with the demo seed loaded.
Capture list: [docs/screenshots/README.md](docs/screenshots/README.md).

<table>
<tr>
<td><b>Sign in</b><br><img src="docs/screenshots/login.png" alt="Sign-in page" width="100%"></td>
<td><b>Search home</b><br><img src="docs/screenshots/search-home.png" alt="Search home page" width="100%"></td>
</tr>
<tr>
<td><b>Search by meaning</b><br><img src="docs/screenshots/search-results.png" alt="Search results for invoice payment terms" width="100%"></td>
<td><b>Find images by description</b><br><img src="docs/screenshots/search-images.png" alt="Image search for red circular logo" width="100%"></td>
</tr>
<tr>
<td><b>Find similar</b><br><img src="docs/screenshots/search-similar.png" alt="Find similar results" width="100%"></td>
<td><b>No results</b><br><img src="docs/screenshots/search-empty.png" alt="No results page" width="100%"></td>
</tr>
<tr>
<td><b>Library</b><br><img src="docs/screenshots/library-grid.png" alt="Library page" width="100%"></td>
<td><b>Team admin</b><br><img src="docs/screenshots/team.png" alt="Team page" width="100%"></td>
</tr>
<tr>
<td><b>Asset detail — document</b><br><img src="docs/screenshots/asset-detail-document.png" alt="Document asset detail" width="100%"></td>
<td><b>Asset detail — image</b><br><img src="docs/screenshots/asset-detail-image.png" alt="Image asset detail" width="100%"></td>
</tr>
<tr>
<td><b>Create workspace</b><br><img src="docs/screenshots/register.png" alt="Create workspace page" width="100%"></td>
<td><b>Library — list view</b><br><img src="docs/screenshots/library-list.png" alt="Library list view with filters" width="100%"></td>
</tr>
<tr>
<td><b>Upload in progress</b><br><img src="docs/screenshots/upload-progress.png" alt="Upload progress in the library" width="100%"></td>
<td><b>New note</b><br><img src="docs/screenshots/new-note.png" alt="New note dialog" width="100%"></td>
</tr>
<tr>
<td><b>Asset detail — PDF</b><br><img src="docs/screenshots/asset-detail-pdf.png" alt="PDF asset detail" width="100%"></td>
<td><b>Failed asset</b><br><img src="docs/screenshots/asset-failed.png" alt="Failed asset with error and Reprocess button" width="100%"></td>
</tr>
<tr>
<td><b>Member blocked from Team</b><br><img src="docs/screenshots/member-blocked.png" alt="Member redirected from the Team page" width="100%"></td>
<td><b>Demo walkthrough (62 s)</b><br><img src="docs/screenshots/demo.gif" alt="Demo walkthrough: login, library, upload, two searches, image detail, find similar, team page" width="100%"></td>
</tr>
</table>

Full-size video: [`demo.mp4`](docs/screenshots/demo.mp4). To re-capture everything: [docs/screenshots/README.md](docs/screenshots/README.md).

## AI development experience

This project was built with one AI coding assistant, Code0, across 12 steps in `AGENTS.md` section 14. Commit footers for Steps 1-10 say "Generated with Codebuff"; Code0 is the tool name used in this README and in `CODE0_LOG.md`. The full, honest log — what was asked, what the tool produced, what the author verified by running code and tests, and every real bug found in generated output — is in [`CODE0_LOG.md`](CODE0_LOG.md). The rule used throughout: never keep generated code that cannot be explained line by line; read the installed library's own docs/types when an API differs from memory; run the tests and the live app before claiming anything works.

### Code0 tasks

Five concrete tasks (full detail in `CODE0_LOG.md`):

1. **Step 4 — embedding service against the real library.** Task: wire `@huggingface/transformers`, pdf-parse v2 and sharp. How it helped: produced `extractionService`, `chunkingService`, `embeddingService`, `similarity`, `imageService` and offline unit tests in one pass. Verified independently: read the installed package types (pdf-parse v2 is a `PDFParse` class, not the v1 function; the combined CLIP model refuses text-only input, so text and vision encoders load separately), ran the real-model smoke script (384-d/512-d vectors, sane similarities). Outcome: lazy, once-only model loading with real status on `/api/health`. Commit: `aa83b85`. What I changed from the first draft: the combined CLIP model refused text-only input, so I loaded the text and vision encoders separately; I also set pdf-parse `pageJoiner: ''`, because v2 adds a "-- 1 of 1 --" marker that made a blank PDF look non-empty.
2. **Step 6 — hybrid search + RRF.** Task: three ranked lists with rank fusion, filters, find-similar, demo seed. How it helped: first draft of `searchService` plus fusion/search tests. Verified independently: the seed run exposed a real ranking bug — RRF added a point per chunk, so long documents outranked better single matches; fixed with a per-list seen set and a unit test, then checked five real-model queries end to end (Step 6, recorded in `CODE0_LOG.md`). Commit: `47700c2`. What I changed from the first draft: RRF added one point per matching chunk, so long documents won on count, not quality; I added a per-asset seen set per list (one rank per file per list) and a unit test that proves it.
3. **Step 10 — server test completeness.** Task: audit coverage against the spec, add v8 coverage gates, make the suite deterministic. How it helped: new table-driven suites (`access`, `isolation`, `errors`, `upload`) and helpers. Verified independently: full runs (249 tests; the Step 10 log records three identical runs), plus reading each failure — two were test bugs (empty PATCH body answering 400 before the 404 check; `instanceof` across two `AppError` copies after `vi.resetModules()`), no production bug. Commit: `cdc0557`. Coverage: 93.42% lines was measured at Step 10 under vitest 3; the current figure is 92.04% under vitest 4 (12 Dec 2026). What I rejected from the first draft: two new tests failed for test reasons, not product reasons; I fixed the tests and changed no production code.
4. **Step 11 — client tests and hardening.** Task: 37 client tests plus a security/UX pass. How it helped: drafted the suites and the audit. Verified independently: fresh `npm ci` run; live cross-tenant calls (org B → 404 for asset, file, thumbnail); 2,000-chunk latency measurement re-run 12 Dec 2026 at 1,794 chunks: 68–165 ms per query ([docs/measurements.md](docs/measurements.md)). Commit: `75c4836`. What I changed from the first draft: my new env rule dropped `NODE_ENV`, which silently broke the test rate-limit skip; I restored it and pinned a 32-char test secret. Two suites also reached a real model download and timed out offline; they now inject the fake embedder like the search suite.
5. **Step 12 — documentation (this README).** Task:
   restructure docs into the required order with flows, ER
   summary and honest limitations. How it helped: draft
   structure and tables. Verified independently: every
   number and credential was read from the repo or
   re-measured (coverage 92.04% lines on 12 Dec 2026 after fixing the
   `@vitest/coverage-v8` hoisting so `npm run coverage`
   resolves from the root vitest; seed counts 22 docs +
   2 notes + 10 images; model sizes measured on disk in
   [docs/measurements.md](docs/measurements.md)). Coverage
   history: 93.42% was the Step 10 figure under vitest 3;
   92.04% is current. Commit: `6c6535b`.
   All screenshots and the demo GIF are present
   (capture script: `scripts/capture-media.mjs`).

## Known limitations

Top six only. Full list: [docs/limitations.md](docs/limitations.md).

- **In-Node brute-force cosine search** (no ANN index) — fine for ~10–20k vectors per org; upgrade path: MongoDB Atlas Vector Search with the same stored vectors.
- **Local disk storage** — files live under `server/uploads/<orgId>/…`; upgrade path: S3-compatible object storage.
- **In-process queue** — `p-queue` concurrency 1 inside the
  API process; unfinished assets are re-queued on boot, but
  two API instances would not share the queue.
- **No OCR** — text inside images or scanned PDFs is not
  searchable; CLIP matches visual concepts only. A PDF with
  no text layer fails with 422.
- **First use is slow** — models download on first upload or search (699 MB fp32; 180 MB with `MODEL_DTYPE=q8`, measured top-1 unchanged: [docs/model-benchmarks.md](docs/model-benchmarks.md)); set `WARM_MODELS_ON_BOOT=true` to pay at boot.
- **JWT in `localStorage`** (XSS tradeoff); no refresh tokens or logout denylist. `authenticate` reloads the user per request, so deletion and role changes take effect immediately.

## License

MIT — see [`LICENSE`](LICENSE). See `AGENTS.md` for the full scope, architecture and API contract.
