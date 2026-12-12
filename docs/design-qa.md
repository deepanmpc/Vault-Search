# Design decisions Q&A

Short answers from this codebase. File and function names are the proof. Read the code
before you quote an answer.

Contents:

- Component Q&A - auth, tenant isolation, upload validation, queue, embeddings, RRF, tests.
- Scale notes at 100x, and a 2-minute spoken walkthrough.

---

## Auth (`server/src/services/authService.js`, `server/src/middleware/auth.js`, `server/src/routes/auth.routes.js`)

1. **How does login work, and how do you stop account enumeration?**
   `login()` looks up the user by email, and unknown email and wrong password both return the same `401` with the same message. For an unknown email we still run a bcrypt compare against a dummy hash, so response time does not reveal whether the account exists. On success `signToken()` issues a JWT with `{sub, orgId, role}`.

2. **What happens if a user's token is still valid but the user was deleted or demoted?**
   `authenticate` verifies the JWT, then reloads the user from MongoDB and takes `orgId`/`role` from the database row. A deleted user gets `401` on every protected route; a role change applies at once. Cost: one indexed user lookup per authenticated request. There is no logout denylist — the tradeoff is documented in the README.

3. **How are brute-force attempts slowed down?**
   `authLimiter` in `auth.routes.js` allows 20 attempts per 15 minutes per IP on register and login, on top of the global 300 per 15 minutes in `app.js`. Both return the standard `RATE_LIMITED` 429 shape via `AppError`. The limiters skip when `NODE_ENV=test` so the suite (which registers many users) is not throttled; production keeps the strict values.

## Tenant isolation (`authService.toPublicUser`, `assetService.getById/list/remove`, `searchService.search`)

1. **Where does the tenant id come from, and what if the client sends its own?**
   Only from the JWT. `req.user.orgId` is set by `authenticate`; services filter every query with it. An `orgId` in the body or query is ignored (`validators` strip unknown fields and no service reads them). The isolation suite sends a forged `orgId` and still gets the caller's own empty vault.

2. **Why 404 and not 403 for another organization's asset?**
   `403` confirms the id exists. `getById` runs `findOne({ _id, orgId })`, so a foreign id simply does not match and the API answers `404 NOT_FOUND` — probing ids learns nothing. Tested for read, file, thumbnail, patch, delete, reprocess and similar, plus an empty library/stats/search for org B.

3. **How do you prove isolation?**
   `tests/integration/isolation.test.js` seeds org A with an asset and a text embedding, then runs every endpoint as org B and expects `404`, while org A still gets `200`. Access tests add the token gate (`401` without/with a bad token, `403` for a member on admin routes).

## Upload validation (`server/src/middleware/upload.js`, `storageService.js`, `assetService.createFromUpload`)

1. **What stops a renamed `.exe` or a path attack?**
   Both the extension and the MIME type must match an allow-list entry (`.png/.jpg/.jpeg/.webp/.pdf/.txt/.md`); a mismatch is `415 UNSUPPORTED_MEDIA_TYPE`. The file is stored under a random `randomUUID()` name inside the org folder — the client's original name is metadata only, never a path. `storageService.resolvePath` rejects anything that escapes `UPLOAD_DIR`.

2. **What happens to the file on disk if validation fails after multer saved it?**
   Nothing is left behind: the upload wrapper deletes the file when multer fails or the size cap trips, and the controller deletes it again if zod rejects the fields after the save. Tests count the directory to prove it is empty. Size over `MAX_FILE_MB` (default 10) is `413 PAYLOAD_TOO_LARGE`.

3. **How are files served if paths are private?**
   There is no `express.static` on uploads. `GET /assets/:id/file` and `/thumbnail` authenticate, check the org, then stream via `storageService.streamFile` with the right content type. `toPublicAsset` strips `storagePath`/`thumbnailPath` from every response and adds `fileUrl`/`thumbnailUrl` instead.

## Ingestion queue (`server/src/services/ingestionQueue.js`, `p-queue`)

1. **Why is the upload fast and what runs in the background?**
   `createFromUpload`/`createNote` save the row as `pending`, answer `202`, then `enqueueIngestion(assetId)` hands work to `processAsset`: mark `processing`, extract text (pdf-parse/fs) or thumbnail (sharp), chunk, embed, store `Embedding` rows, mark `ready` with `chunkCount`. The client polls status.

2. **How do retries, de-duplication and crash recovery work?**
   `enqueueIngestion` keeps an in-memory set of job keys (`full:<id>`, `meta:<id>`), so double uploads queue once. `processAsset` increments `attempts` on the row; attempts 1–2 re-enqueue after 1 s; attempt 3 sets `failed` with a safe message (unexpected errors become "Ingestion failed", never a stack or path). At boot `requeueUnfinished()` re-queues every `pending`/`processing` asset — proven live with `kill -9` mid-job in Step 5.

3. **What if the asset is deleted while it is processing?**
   The worker writes embeddings, then marks ready with `updateOne({ _id, orgId })`. If `matchedCount` is 0 the row is gone, so it deletes its own new embeddings and thumbnail. A test holds the embedding call open, deletes the asset, then releases it.

## Embeddings (`server/src/services/embeddingService.js`, `chunkingService.js`, `extractionService.js`, `imageService.js`)

1. **Which models, which dimensions, and how do they load?**
   `TEXT_MODEL = Xenova/all-MiniLM-L6-v2` (384-d, mean-pooled, normalised) and `CLIP_MODEL = Xenova/clip-vit-base-patch32` (512-d text and vision encoders loaded separately — the combined model refuses text-only input). `loadOnce()` caches the loading promise per model, so ten concurrent first calls share one download; `/api/health` reports `not_loaded → loading → ready`. No model code outside this file knows a model name.

2. **How is text prepared before embedding?**
   `extractionService` removes null bytes, unifies line endings, collapses spaces and caps at 200,000 characters; a PDF with no text layer throws `422 UNPROCESSABLE`. `chunkingService` cuts paragraphs → sentences → hard cuts at 800 characters with 100 overlap on a word boundary, never empty and Unicode-safe (a cut never splits an emoji).

3. **How is an image prepared, and why does it get two vectors?**
   `imageService` EXIF-rotates, flattens alpha onto white and converts to raw sRGB before CLIP vision embedding (sideways phone photos would otherwise miss). The image row (`modality: image`, 512-d) finds it by sight; a MiniLM vector of title + description + tags (`modality: text`) lets text/keyword search find it too, and `reindexImageMetadata` refreshes only that row on PATCH.

## Search and RRF (`server/src/services/searchService.js`, `similarity.js`, `config/searchConfig.js`)

1. **How does one query become ranked results?**
   `search()` embeds the query with MiniLM and CLIP (`searchDeps`), loads only the caller's org vectors (asset-filtered by type/tags), runs cosine top-K per list via `similarity.topK`, applies thresholds (`MIN_TEXT_SCORE 0.25`, `MIN_CLIP_SCORE 0.18`), adds MongoDB `$text` keyword hits, then `fuseRankedLists` groups by asset — one rank per asset per list — keeps the best chunk as the snippet, sorts, and slices to `limit`. The response carries `tookMs`, `total` and per-result `matchedBy`.

2. **Why RRF instead of adding up the three scores?**
   MiniLM cosine, CLIP cosine and MongoDB textScore live on different scales; adding them would need calibration we do not have. RRF uses only rank: each list contributes `1/(60 + rank)`. A unit test with known lists proves the order, and a second test proves a ten-chunk document earns the same single rank as a one-chunk document in that list.

3. **How fast is it, and how does find-similar work?**
   The vectors are L2-normalised, so cosine is a dot product over `Float32Array`s; only `assetId text vector` fields are selected. Measured: ~30–40 ms per query at 2,000 seeded chunks (Step 11) and 62–127 ms over the 1,794-chunk demo seed (Step 6). Beyond ~10–20k vectors per org the documented upgrade is Atlas Vector Search. `similar()` reuses the asset's own stored vector — CLIP for images, the first text chunk for documents/notes.

## Tests (`server/tests/`, `client/src/tests/`)

1. **How do server tests run with no model download and no database install?**
   `tests/setup.js` pins a full test environment; `tests/helpers/db.js` starts a `mongodb-memory-server` per file; `tests/helpers/fakeEmbedding.js` is a hash-based fake (same text → same normalised 384/512-d vector). Three seams are swapped per suite: `modelLoader` (unit), `ingestionDeps` (ingestion), `searchDeps` (search). Vitest runs files one at a time (`fileParallelism: false`).

2. **What does the suite prove, and what numbers should I quote?**
   249 server tests in 19 files (about 30 s): 401/403 tables for every route, tenant isolation, token abuse, upload matrix, ingestion lifecycle and recovery, search ranking and `q` bounds (0/1/300/301), error shape, health with DB down. Coverage is 92.04% lines overall (measured 12 Dec 2026; see [measurements](measurements.md)) with gates at 80% (`src/services`, `src/middleware`) and 75% overall; `src/server.js` and `scripts/**` are excluded as entry points. Plus 37 client tests (auth forms, route guards, UploadDropzone, Search page, `useAuthedObjectUrl`, API modules) with the API mocked at `api/*`.

3. **Tell me about a real bug the tests found.**
   Two good stories. (a) Step 6: RRF added a point per matching chunk, so a long document outranked a better single match — fixed with a per-list seen set and a unit test. (b) Step 11: the `access` and `isolation` suites called real search (a real MiniLM download) and timed out at 20 s offline; swapping `searchDeps` for the fake made them pass in ~2 s and made the suite deterministic on a fresh machine.

---

## Scale: what changes at 100x

1. **Search.** In-Node cosine scan loads every vector of the org per query
   (`searchService.search`). At 100x, move vectors to Atlas Vector Search
   (same stored vectors, `$vectorSearch` with an `orgId` filter) and keep
   RRF on the server for the three lists.
2. **Jobs.** `ingestionQueue` is one `p-queue` in-process. At 100x, use a
   shared job queue with workers, so a second API instance does not run
   its own copy of every job.
3. **Files.** Uploads live on local disk (`storageService`). At 100x, move
   them to S3-compatible object storage and serve files through signed
   URLs or the same org-checked route.
4. **Rate limits.** Limits are per-process memory (`app.js`). At 100x,
   share the counter store (for example Redis) so limits hold across
   instances and survive restarts.
5. **Observability.** Logs are plain lines (`utils/logger.js`). At 100x,
   add request ids, structured logs and metrics (search `tookMs` percentiles,
   queue depth, failed ingestions) so a slow search is visible, not guessed.

## Two-minute walkthrough

Problem: a team forgets filenames, not meaning, so keyword search fails.
Architecture: React client, Express API, MongoDB, local MiniLM and CLIP
models; uploads answer 202 and a background queue extracts, chunks and
embeds. Search fuses three ranked lists (text meaning, image meaning,
keywords) with Reciprocal Rank Fusion, so no score calibration is needed.
Hard bug: on the seeded demo run, RRF added one point per chunk, so long
documents outranked better single matches; fixed with a per-list seen set
in `fuseRankedLists` plus a unit test, then verified with five real-model
queries. Next: Atlas Vector Search, a shared job queue, object storage,
shared rate-limit store, and structured observability.
