# Design decisions Q&A

Short answers from this codebase. File and function names are the proof. Read the code
before you quote an answer.

Contents:

- Component Q&A - auth, tenant isolation, upload validation, queue, embeddings, RRF, tests.
- Per-step notes - strong points, bugs found, and numbers for Steps 1 to 11.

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
   249 server tests in 19 files (about 30 s): 401/403 tables for every route, tenant isolation, token abuse, upload matrix, ingestion lifecycle and recovery, search ranking and `q` bounds (0/1/300/301), error shape, health with DB down. Coverage is 92.29% lines overall with gates at 80% (`src/services`, `src/middleware`) and 75% overall; `src/server.js` and `scripts/**` are excluded as entry points. Plus 37 client tests (auth forms, route guards, UploadDropzone, Search page, `useAuthedObjectUrl`, API modules) with the API mocked at `api/*`.

3. **Tell me about a real bug the tests found.**
   Two good stories. (a) Step 6: RRF added a point per matching chunk, so a long document outranked a better single match — fixed with a per-list seen set and a unit test. (b) Step 11: the `access` and `isolation` suites called real search (a real MiniLM download) and timed out at 20 s offline; swapping `searchDeps` for the fake made them pass in ~2 s and made the suite deterministic on a fresh machine.

---

## Per-step notes (Steps 1-11)

## Step 1 — Monorepo + Express foundation

### Strong points (say these)

1. **One repo, two workspaces, one command.**
   `npm workspaces` runs server and client from the root. One `npm install`, one `npm run lint`,
   one `npm run format`. The ESLint flat config sits at the root, with separate rule sets for
   Node code and for browser/JSX code.

2. **`app.js` builds the app, `server.js` owns the network.**
   `app.js` never calls `listen`. Tests import the app and SuperTest drives it without a port.
   `server.js` connects Mongo, listens, and handles shutdown. This split means no test waits on
   a real port.

3. **Config fails fast and is frozen.**
   `config/env.js` parses `process.env` with zod at import time. If a value is missing or wrong,
   the process prints every bad variable with its reason and exits with code 1. On success the
   object is `Object.freeze`d, so no later code can change config by accident.

4. **Dev `.env` wins locally, real env wins everywhere else.**
   This machine exports `PORT=0`. That is a valid request for a random port, so the API would
   never answer on 5000. I made `env.js` load `.env` with `override` only when `NODE_ENV` is
   development. In test and production the platform environment always wins. This is a real bug
   I found and fixed, not a guess.

5. **One error shape for every failure.**
   Every error returns `{ error: { code, message, details? } }` with the code list from the spec.
   The handler maps: zod → `VALIDATION_ERROR` 400, Mongoose `ValidationError`/`CastError` → 400,
   duplicate key 11000 → `CONFLICT` 409, multer `LIMIT_FILE_SIZE` → `PAYLOAD_TOO_LARGE` 413,
   bad JSON → `VALIDATION_ERROR` 400, unknown → `INTERNAL_ERROR` 500.

6. **No stack leak.**
   A stack trace is added only for `INTERNAL_ERROR` and only outside production. Expected errors
   are marked operational and never expose internals.

7. **Logs show bugs, not noise.**
   Only `INTERNAL_ERROR` logs a stack. A 404 or a broken JSON body does not fill the log. The
   logger is silent when `NODE_ENV=test`, so test output stays clean.

8. **Rate limit uses the same error format.**
   Global limit is 300 requests per 15 minutes per IP. The limiter calls the same `AppError`, so a
   blocked client gets 429 `RATE_LIMITED` in the standard shape, not an HTML page. Auth routes get
   a stricter 20/15 min limit in step 2 `(planned)`.

9. **Security baseline from day one.**
   helmet for headers, CORS open only for `CLIENT_ORIGIN`, JSON body capped at 1 MB. Uploads will
   never be served by `express.static`; files go through authenticated routes `(planned)`.

10. **Graceful shutdown.**
    On SIGINT/SIGTERM the server stops accepting connections, closes the Mongo connection, then
    exits 0. No open handles, so nodemon restarts and deploys do not hang.

11. **Health endpoint reports real state.**
    `GET /api/health` returns `{ status, db, models }`. `db` is read from the live Mongoose
    connection state, so a check catches a lost database. `models` shows whether the embedding
    models are loaded; step 4 will fill it.

12. **Database failures are loud but quick.**
    `connectDB` sets `serverSelectionTimeoutMS` to 10 s instead of the 30 s default, so a wrong
    URI fails in seconds. Connection events are logged.

13. **Any async throw reaches the error handler.**
    Express 4 does not catch rejected promises. `asyncHandler` wraps every async route, so
    controllers stay thin and do not repeat try/catch.

14. **Tests use an in-memory MongoDB.**
    `mongodb-memory-server` starts a real Mongo for the test run. No developer database is
    needed. `tests/helpers/db.js` gives start, stop and clear-collections helpers. Test files run
    one at a time because they share one connection.

15. **Client proxy removes CORS from daily work.**
    Vite proxies `/api` to the API on 127.0.0.1:5000. The browser sees one origin in development,
    and `VITE_API_URL` is the only place the API address lives.

### Real bugs I found and fixed (good story)

- **Ambient `PORT=0`.** Discovered by running the server and getting no listener. Fixed with the
  dev-only `.env` override, and tests set `PORT` explicitly.
- **ESLint did not see JSX usage.** Core `no-unused-vars` flagged `App` in `main.jsx` as unused.
  Added `eslint-plugin-react` and `react/jsx-uses-vars`, which is the correct fix.
- **Expected errors were logged as unhandled.** Malformed JSON logged a full stack. Fixed by
  logging only `INTERNAL_ERROR`.
- **Port 5000 was taken on macOS.** `lsof` showed `ControlCenter` (AirPlay Receiver) on 5000 and
  it answers 403. Not a code bug. For the live check I used another free port.

### Numbers to remember

| Thing | Value |
| --- | --- |
| Global rate limit | 300 requests / 15 min / IP |
| Auth rate limit (step 2) | 20 requests / 15 min / IP |
| JSON body cap | 1 MB |
| Mongo connect timeout | 10 s |
| JWT lifetime | 8 h |
| Tests at end of step 1 | 3 (health 200, 404 shape, malformed JSON 400) |

### Likely interview questions and short answers

- **Why zod for env and bodies?** One schema describes the rule, and the same library validates
  request bodies later. Error details come out structured, so the client can show the field.
- **Why a custom `AppError`?** It carries the API code, HTTP status and details together. The
  handler can then trust it and expose it; anything else is treated as a bug.
- **Why not `console.log`?** One logger controls levels and can go silent in tests. A lint rule
  blocks raw console calls, apart from the logger and env bootstrap.
- **How do you protect tenant data?** `orgId` comes only from the JWT, never from the request. A
  foreign id returns 404, not 403, so the API does not confirm that a record exists `(planned)`.
- **What would you change for scale?** In-Node cosine works to about 10–20k vectors per org. The
  upgrade path is Atlas Vector Search; it is documented as a limitation `(planned)`.

---

## Step 2 — Authentication, multi-tenancy, roles

### Strong points (say these)

1. **Register builds a tenant in one call.** It creates the Organization and its first User as
   `admin`, then returns `201 { token, user, organization }`. One request, one working account.

2. **No orphan organizations, without transactions.** A plain local MongoDB has no transactions,
   so registration creates the org first and wraps user creation in try/catch. If the user fails,
   the org is deleted. If a duplicate email slips past the check (a race), the error is mapped to
   `CONFLICT` 409 and the org is still removed. Tested by counting organizations after a duplicate.

3. **The password hash can never leak.** `passwordHash` is `select:false`, so normal queries do
   not fetch it. Login asks for it with `.select('+passwordHash')`. One mapper `toPublicUser`
   builds every response, so there is a single place that decides what leaves the API. A test
   asserts the raw response text does not contain the word `passwordHash`.

4. **Login does not reveal which emails exist.** A missing user still gets a bcrypt compare
   against a real dummy hash, so the timing is similar. Wrong password and unknown email return
   the same 401 and the same message. A test compares both messages byte for byte.

5. **The JWT payload is minimal: `sub`, `orgId`, `role`.** No name, no email, no permissions
   list. `orgId` inside the token is the only source of tenancy for every later query. A test
   asserts the payload keys are exactly `exp, iat, orgId, role, sub`.

6. **Auth middleware does no database work.** It verifies the signature, checks that the three
   claims exist, and sets `req.user = { id, orgId, role }`. That keeps every request fast and
   stateless, and later services just read `req.user.orgId`.

7. **401 and 403 mean different things.** 401 is "no token or bad token". 403 is "valid token,
   wrong role". `/team` is protected with one line, `router.use(authenticate, requireRole('admin'))`,
   so the whole module is admin-only by construction.

8. **Cross-org access returns 404, not 403.** The delete query filters by `_id` **and** `orgId`.
   Another org's user id simply does not match, so the API never confirms that a record exists in
   another tenant. Tested with two admins from two orgs.

9. **Deletion guards.** You cannot delete yourself, and you cannot delete the last admin. The
   admin count is checked only when the target is an admin, so the check costs one `countDocuments`
   and only in that case.

10. **A deleted user's token stops working.** The JWT stays valid for 8 h, but `/auth/me` loads the
    user from the database, so a removed account gets 401. Tested. The token itself is not
    revocable before `exp`, which is a documented limitation.

11. **One validation entry point.** `validate({ body, params, query })` parses with zod and
    replaces `req.body/params/query` with the parsed values. Controllers never see raw input.
    Details are `[{ path, message }]`, exactly the error format in the spec.

12. **Express 4 quirk handled.** `req.query` is a prototype getter in Express 4, so a plain
    `req.query = parsed` throws in ESM strict mode. `validate.js` sets it with
    `Object.defineProperty`. This is a real technical detail I can explain.

13. **The auth rate limit is only on the two public auth routes.** 20 attempts / 15 min / IP on
    register and login, plus the global 300. The block still returns the standard
    `RATE_LIMITED` 429 shape.

14. **Email rules are enforced twice.** zod lowercases and trims it, and the schema has
    `unique: true`, so the database rejects duplicates even if two requests race.

15. **Shared helpers for step 3.** `validators/common.js` already has the ObjectId schema and the
    tags normaliser (lowercase, trim, dedupe, max 10 tags, each ≤ 30 chars). Assets will reuse
    them, so the rule lives in one place.

### Real bugs found and fixed

- Missing `User` import in the auth test made one test fail with `User is not defined`. Lint
  caught it before the test run; fixed in one line.
- Express 4's `req.query` getter would break a plain assignment. Found while writing the
  validator and fixed with `defineProperty` before it could bite in later steps.

### Numbers to remember

| Thing | Value |
| --- | --- |
| Tests after step 2 | 19 (8 auth, 8 team, 3 health) |
| bcrypt rounds | 10 |
| Auth rate limit | 20 / 15 min / IP |
| JWT payload | `sub`, `orgId`, `role` |

### Likely interview questions and short answers

- **Why JWT and not sessions?** The API is stateless, so any instance can check a token without
  shared session storage. The tradeoff is no server-side revoke before `exp`.
- **Why not store the role in the database on every request?** That costs one query per request.
  The risk is a stale role in an old token for up to 8 h. Deleting a user is handled via `/me`.
- **Why check duplicate email in code and in the schema?** The code check gives a friendly 409;
  the unique index is the real guarantee under concurrency.
- **How is tenancy enforced?** Only from the JWT. No endpoint accepts `orgId` in the body or query.

---

## Step 3 — Assets: upload, notes, CRUD

### Strong points (say these)

1. **The stored filename is a random uuid.** Only the extension comes from the client. The
   original name is metadata, never a path. This removes a whole class of path attacks.

2. **Two path guards.** `resolvePath` resolves the stored relative path against `UPLOAD_DIR` and
   rejects anything that escapes the root. File streams use the absolute path from our own
   resolver, never a string from the request.

3. **MIME and extension must both match.** The allow-list is a map of extension to accepted MIME
   types (png, jpg, jpeg, webp, pdf, txt, md). A `.exe` renamed to `.png` fails, because
   `application/x-msdownload` is not accepted for `.png`. Error: 415 `UNSUPPORTED_MEDIA_TYPE`.

4. **No orphan files.** Multer writes to disk before the metadata is validated, so two cleanups
   exist: a wrapper deletes the file when multer fails or the size limit trips, and another
   wrapper deletes it when zod rejects the fields after the save. `Asset.create` failure also
   deletes the file. Tests count the directory to prove it is empty.

5. **Files are never static.** There is no `express.static` on uploads. Every byte goes through
   `GET /api/assets/:id/file`, which authenticates, checks the org, and streams with the right
   `Content-Type` and `Content-Disposition` (inline for images and PDFs, attachment for text).

6. **Tenant isolation is one filter away.** `findOne({ _id, orgId })` means another org's asset id
   is simply not found. Read, download, patch and delete all return 404 for org B. Tested.

7. **Owner or admin, nothing else.** A member gets 403 when changing another user's asset, while
   an admin can delete a member asset. Tested both directions.

8. **Delete cascades in one place.** `remove()` deletes embeddings, then the file, then the
   thumbnail, then the row. Files are deleted before the row so a failed unlink never leaves an
   unknown path behind. Tested with a real file on disk and a real embedding row.

9. **Reprocess is guarded, not free.** Only `failed` assets may go back to `pending`; anything
   else returns 409. A successful reprocess clears `errorMessage` and resets `attempts`, so the
   retry budget in step 5 starts fresh.

10. **The API mapper is the privacy gate.** `toPublicAsset` removes `storagePath`,
    `thumbnailPath` and `noteContent`, and adds `fileUrl` / `thumbnailUrl`. A test asserts the raw
    JSON never contains `storagePath`, and uploaded file type and size come back as metadata.

11. **Ingestion is already plugged in as a seam.** Asset creation calls `enqueueIngestion(asset)`.
    Right now it only logs. Step 5 replaces the body and nothing in upload or note code changes.

12. **Status helpers own the lifecycle.** `markProcessing`, `markReady` and `markFailed` live in
    `assetService`; `markFailed` increments `attempts` in the same update, so retry counting
    cannot drift.

13. **Pagination is bounded in the schema.** `page >= 1`, `limit` defaults to 20 and is capped at
    50, so a client cannot ask for a million rows. Filters (`type`, `status`, `tag`) are zod
    enums or short strings, not free text in the query.

14. **Tests use a throwaway upload folder.** Each test run gets a fresh temp directory, so test
    files never touch `server/uploads`. The suite is 39 tests after this step.

### Real bug found and fixed

- `.optional()` placed before `.transform()` in the tags schema made a missing field become `[]`.
  That broke the PATCH rule "at least one field" because `tags` always looked present. Fixed by
  moving `.optional()` last. The empty-PATCH test caught it.
- An unauthenticated multipart request can break the client stream if the server answers 401
  before the body is read. Auth runs before multer on purpose; the test sends no body to check
  the 401 path without that race.

### Numbers to remember

| Thing | Value |
| --- | --- |
| Tests after step 3 | 39 (19 new asset tests) |
| Allowed extensions | `.png .jpg .jpeg .webp .pdf .txt .md` |
| File size cap | `MAX_FILE_MB` (10 by default) |
| Page size | 20 default, 50 max |
| Status flow | pending → processing → ready / failed |

### Likely interview questions and short answers

- **Why store a relative path?** The upload root can move (dev, test temp dir, later object
  storage) without rewriting rows. It also makes the traversal check a single comparison.
- **Why 404 for another tenant's asset?** A 403 would confirm that the id exists. 404 keeps the
  vault private even to id probing.
- **Why not delete the file in the controller?** Cleanup must be idempotent and must also run
  when the database fails. One storage service gives one place to explain and test.
- **Why keep note content out of the API?** The step spec requires it. The client detail view in
  step 8 will need a decision here; it is listed as a known risk.

---

## Step 4 — Extraction, chunking, embeddings

### Strong points (say these)

1. **The embedding service is the only file that knows model names.**
   `TEXT_MODEL`, `CLIP_MODEL` and the dims live in one module. The rest of the API asks for
   `embedTexts`, `embedQueryForClip` or `embedImage` and never sees a Hugging Face string.
   Swapping a model later touches one file.

2. **Models load lazily and only once.**
   `loadOnce()` caches the loading promise, not just the result. Ten concurrent first requests
   share one download and one model instance. A test calls `embedTexts` three times at once and
   asserts the loader ran once.

3. **Model status is real, not hard-coded.**
   `getModelStatus()` moves through `not_loaded → loading → ready | error` and `/api/health`
   returns it. A failed download resets the promise, so the next request retries instead of
   staying broken until restart.

4. **Tests never download a model.**
   `modelLoader` is a small swappable object. Unit tests replace it with a fake pipeline that
   returns deterministic 384-d vectors. The suite runs offline and in about 10 seconds.

5. **One lazy promise per model, not one global lock.**
   MiniLM and CLIP load independently. Asking for a text embedding never waits for the CLIP
   download, and a text-only request never loads CLIP at all.

6. **Text embeddings are 384-d, mean-pooled and L2-normalised.**
   The pipeline call is `extractor(inputs, { pooling: 'mean', normalize: true })`. The smoke
   script prints the norm as `1.0000`, so I know the vectors are ready for cosine as a dot
   product.

7. **CLIP text and vision share one model.**
   `embedQueryForClip` runs the CLIP text encoder; `embedImage` runs the vision encoder. Both
   return 512-d vectors normalised in my own `l2Normalize`, because the CLIP path does not do it
   for me.

8. **sharp prepares pixels for CLIP.**
   Before inference the image is EXIF-rotated, flattened onto white and converted to raw sRGB.
   The code refuses anything that is not 3 channels. This prevents sideways phone photos and
   alpha-channel surprises.

9. **Extraction is defensive.**
   Null bytes are removed, line endings unified, spaces collapsed and the text capped at 200k
   characters. A PDF with no text layer throws `422 UNPROCESSABLE` ("scanned PDF?") instead of
   quietly indexing an empty document. OCR stays out of scope.

10. **Chunking is a pure function with no I/O.**
    Paragraphs first, then sentences, then a hard cut for long text. Chunks never exceed 800
    characters, never come back empty, and the last ~100 characters of one chunk start the next
    one on a word boundary. Overlap is shrunk automatically when the next sentence is long.

11. **Unicode-safe cuts.**
    A hard cut never lands between the two halves of an emoji. The test checks 300 emoji with a
    51-character window and asserts every chunk is `toWellFormed()`.

12. **Similarity is small and honest.**
    `dot`, `cosine` and `topK` use `Float32Array` internally. `cosine` returns 0 for a zero
    vector instead of `NaN`, and `topK` returns new objects so the caller's list is untouched.

13. **pdf-parse v2 API, not v1 memory.**
    The installed major is v2, which exports a `PDFParse` class. I read the package types and used
    `new PDFParse({ data })`, `getText()` and `destroy()` in a `finally`. I did not copy the old
    `pdf(buffer)` snippet.

14. **Health and warm-up are separate controls.**
    Health only reads status, so it never triggers a download. `WARM_MODELS_ON_BOOT=true` loads
    both models at boot; failures are logged and retried by the next request.

### Real bugs found and fixed

- **pdf-parse v2 adds a page marker.** A blank PDF returned `"-- 1 of 1 --"`, so extraction never
  saw empty text. Fixed with `getText({ pageJoiner: '' })`, which the package types document.
- **Overlap disappeared for long unbroken text.** The chunker cut long units at the full window,
  leaving no room for the overlap. It now cuts them at `size - overlap`, so the overlap always
  fits.
- **No-space overlap returned empty.** The word-boundary trim dropped the whole tail when there
  was no space. It now keeps the raw tail in that case.
- **ESLint rejected the null-byte regex** (`no-control-regex`). Replaced with `replaceAll('\u0000', '')`.
- **The sample PDF in the repo has no text layer.** My first PDF test asserted text that was not
  there. I added a small text PDF fixture and kept the blank one for the 422 test. Honest fixture,
  honest test.

### Numbers to remember

| Thing | Value |
| --- | --- |
| Tests after step 4 | 68 (27 new unit tests) |
| Text model | `Xenova/all-MiniLM-L6-v2`, 384-d |
| CLIP model | `Xenova/clip-vit-base-patch32`, 512-d |
| Chunk size / overlap | 800 / 100 characters |
| Extraction cap | 200,000 characters |
| Thumbnail | 320 px inside, webp |
| Model cache | `node_modules/@huggingface/transformers/.cache` |
| Download size (Step 4 note) | MiniLM 97 MB; CLIP recorded as 1.4 GB at the time. Measured cache today: CLIP 595 MB (text 242 MB + vision 335 MB) — see CODE0_LOG.md Step 12 entry |
| Download time (this machine) | MiniLM ~89 s, CLIP ~5 min |
| Smoke: cat vs kitten vs revenue | 0.737 vs 0.042 / 0.081 |
| Smoke: "a tiny blue square" | blue image 0.297, tiny image 0.252 |

### Likely interview questions and short answers

- **Why lazy loading?** The models are hundreds of MB. Loading them at import time would slow
  boot, tests and every route that does not embed. Lazy loading keeps the API usable immediately.
- **Why a shared promise instead of a boolean?** A boolean lets two callers both start a download
  before either sets it. A promise makes the second caller wait on the same work.
- **Why mean pooling?** MiniLM is trained for sentence embeddings with mean pooling. Using the
  CLS token would give a different, worse vector for this model.
- **Why chunk at all?** One vector for a long document blurs many topics. Chunks give search a
  smaller unit to match and a useful snippet to show.
- **Why normalise?** Cosine with unit vectors is a dot product, which is the cheapest comparison
  and matches the search step.
- **Why not download models in tests?** Tests must be fast, offline and deterministic. A fake
  loader tests my logic (status, caching, shapes) without testing Hugging Face's download.

---

## Step 5 — Asynchronous ingestion

### Strong points (say these)

1. **Upload stays fast.** The route saves the file and the row, answers `202 pending`, and only
   then adds a job. A live 5-page PDF upload answered in 8.8 ms and became `ready` 913 ms later.

2. **One worker, by design.** The queue runs with `concurrency: 1` because embedding is CPU-bound.
   Two jobs at once would make every upload slower, not faster.

3. **De-duplication uses job keys.** `full:<assetId>` and `meta:<assetId>` are separate keys in a
   `Set`. Uploading twice or patching twice cannot queue the same work twice. A test asserts the
   second enqueue returns `false`.

4. **Retries are counted on the row, not in memory.** `attempts` increments on every failure.
   Attempts 1 and 2 re-enqueue after 1 s; attempt 3 sets `failed`. The counter survives a restart.

5. **Error messages are safe.** Only my `AppError` messages reach `errorMessage`. Any unexpected
   error becomes `"Ingestion failed"`, so a stack or a disk path never reaches the client.

6. **Delete during processing leaves no orphans.** The worker writes embeddings first, then marks
   the asset ready with `updateOne({ _id, orgId })`. If `matchedCount` is 0, the row was deleted,
   so it deletes the new embeddings and thumbnail again. A test holds the embedding call open,
   deletes the asset, then releases it.

7. **Crash recovery is one query at boot.** `requeueUnfinished()` finds every asset in `pending`
   or `processing` across all orgs and queues it. Proven live: I killed the API with `kill -9`
   mid-job, restarted it, the log said `Boot recovery: 1 unfinished asset(s) requeued`, and the
   asset finished with 301 chunks.

8. **Image metadata has two vectors for two jobs.** The CLIP vector finds the picture by sight;
   the MiniLM vector of title, description and tags lets keyword-style text search find it too.

9. **PATCH on an image re-embeds only the text.** `reindexImageMetadata` deletes and inserts the
   `text` row and leaves the `image` row untouched. Tested by comparing embedding ids.

10. **Stats are aggregated in the database.** One `$match` on the tenant `orgId` plus `$group`
    per dimension, and zero-filled keys, so the client always gets the same shape. Another org's
    rows are invisible; a test creates two orgs to prove it.

11. **The test suite injects fakes.** `ingestionDeps` holds the four expensive functions.
    Ingestion tests swap in deterministic 384/512-d vectors, so 11 async tests run offline in
    under two seconds. The step 3 HTTP suite replaces the whole queue with a no-op.

12. **Recovery logs counts even when zero.** `Boot recovery: 0 unfinished asset(s) requeued` is a
    useful normal line; silence would be ambiguous.

### Real bugs found and fixed

- **Deleting mid-job could leave embeddings.** The old `markReady` helper ignored whether the row
  still existed. The worker now checks `matchedCount` and removes its new rows and thumbnail if the
  asset vanished.
- **The thumbnail route said `image/png` for a `.webp` file.** The thumbnail service writes webp;
  the controller now sends `image/webp` and a `.webp` filename.
- **The step 3 tests would have started real model downloads.** Uploads now enqueue work, so
  `assets.test.js` mocks `ingestionQueue` to a no-op. Ingestion has its own suite with fakes.
- **`kill -9` test setup:** a normal stop let the running job finish before exit, so I had to hard
  kill the process to prove crash recovery. That is a property of Node's graceful shutdown, not a
  queue bug, but it is why the live check uses `kill -9`.

### Numbers to remember

| Thing | Value |
| --- | --- |
| Tests after step 5 | 79 (11 new ingestion/stats tests) |
| Queue | `p-queue`, concurrency 1 |
| Retries | 3 attempts total, 1 s delay (25 ms in tests) |
| Text embed batch | 16 chunks per call |
| Live 5-page PDF upload | 202 in 8.8 ms, ready in 913 ms |
| Live crash recovery | 301 chunks after a `kill -9` and restart |
| Live image | ready, thumbnail 200 `image/webp` |

### Likely interview questions and short answers

- **Why not do the work in the request?** Embedding takes seconds and models are CPU-heavy. A slow
  request would time out and the upload would look broken. 202 plus a status field is the honest
  answer.
- **Why de-duplicate?** A user can upload and reprocess quickly; without a key check the same
  asset would be embedded twice and produce duplicate rows and wasted CPU.
- **Why store `attempts` in Mongo?** An in-memory counter resets on every restart, so a broken
  file could retry forever. The row is the durable record.
- **How do you avoid orphan embeddings when an asset is deleted?** The final status update is an
  atomic match on `_id` and `orgId`. If it matches nothing, the worker removes the rows it just
  wrote. Delete also removes embeddings first.
- **What happens with two API instances?** Each has its own queue, so the same job could run twice.
  The final write replaces embeddings, which keeps the result correct; a shared queue is the
  scaling step, documented as a limitation.

---

## Step 6 — Hybrid search and find-similar

### Strong points (say these)

1. **Three ranked lists, one fused answer.** Semantic text (MiniLM), semantic image (CLIP) and
   keyword (`$text` on the chunk text) have scores on different scales. RRF uses only the rank:
   `1 / (60 + rank)`. No threshold calibration between models is needed.

2. **An asset gets one rank per list.** My first version added a point for every matching chunk,
   so a long document with ten hits beat a better single match. `fuseRankedLists` now keeps a
   `Set` per list and counts the asset once at its best rank. A unit test checks the exact score.

3. **Filters run in the database first.** With `type` or `tags`, `candidateAssetIds` builds one
   query on ready assets, then every embedding query is limited to those ids. With `type=document`
   the CLIP encoder is never called; a spy in the test proves it.

4. **The keyword leg can fail without failing the search.** If the text index is missing or the
   query has no tokens, the error is logged and the leg returns `[]`. The two semantic legs still
   answer.

5. **One vector conversion per request.** Each Mongo row becomes a `Float32Array` once in
   `toItems`. `topK` then compares typed arrays, so 1,794 chunks stay fast.

6. **One hydration query.** Fused ids go into a single `Asset.find({ _id: { $in }, orgId,
   status: 'ready' })`. Pending or failed assets disappear there even if stale embeddings exist.
   Tenant isolation is in the same filter.

7. **Snippets are short and clean.** The best chunk is collapsed to single spaces, cut at a word
   boundary and capped at 220 characters with an ellipsis. Images use their description or title.

8. **Find-similar reuses stored vectors.** An image compares its CLIP vector with other images.
   A document or note compares its first chunk with every text vector. Nothing is re-embedded.
   A missing asset is 404, an asset that is not ready is 409.

9. **Thresholds stayed at the starting values.** On the demo data `MIN_TEXT_SCORE` 0.25 and
   `MIN_CLIP_SCORE` 0.18 kept the relevant hits and dropped unrelated chunks. I recorded the
   results before deciding not to change them.

10. **The demo seed is reproducible.** `scripts/seed-demo.js` creates one org, 22 documents
    (including two PDFs), 2 notes and 10 generated images, then waits for ingestion. `--bulk=55`
    adds long synthetic documents for a 1k-chunk check: 1,794 chunks in 25 s.

11. **The tests use controlled vectors.** A search test can set the query vector and asset vector
    directly, so cosine ranking is exact. `searchDeps` replaces the two model calls; no download
    and no timing flake.

12. **Measured latency at 1.8k chunks: 62–127 ms.** That includes one MiniLM query embedding, one
    CLIP text embedding, loading the org vectors and hydration.

### Real bugs found and fixed

- **RRF counted every chunk of one asset separately.** A 300-chunk bulk document could collect
  many points in one list. Fixed with a per-list seen set; the unit test asserts one point at
  rank 1 even when the same asset appears again at rank 3.
- **A stale search file from a withdrawn attempt still existed.** I read it, kept the working
  parts, fixed the ranking bug and added the missing tests instead of rewriting blindly.
- **An earlier seed run failed with `PORT: Number must be greater than 0`.** This shell exports
  `PORT=0`, and in production mode the real environment wins. Running with a free `PORT` value fixed the
  live seed; it is an environment quirk, not a code bug.

### Sample queries on the seeded data (real models)

| Query | Top result | Time |
| --- | --- | --- |
| invoice payment terms | invoice payment terms (txt, then the same-named PDF) | 127 ms |
| how long are database backups kept | backup schedule | 89 ms |
| password rotation security policy | security policy | 66 ms |
| red circular logo | red circle logo (image) | 62 ms |
| remote work from home policy | remote work policy | 67 ms |

### Numbers to remember

| Thing | Value |
| --- | --- |
| Tests after step 6 | 97 (6 fusion unit tests, 12 search integration tests) |
| Lists fused | semantic-text, semantic-image, keyword |
| RRF constant | 60 |
| Top K per list | 50 |
| Thresholds | text 0.25, image 0.18 |
| Demo seed | 89 assets, 1,794 chunks, 25 s ingestion |
| Query latency | 62–127 ms at 1,794 chunks |

### Likely interview questions and short answers

- **Why RRF and not a weighted score sum?** MiniLM cosine, CLIP cosine and Mongo textScore are not
  comparable. RRF uses only positions, so it needs no per-model calibration.
- **Why not trust the vector score for the final ranking?** The final score answers "how many
  lists liked this, and how high", which is exactly what hybrid search wants. The raw cosine is
  still used as the gate and inside `similar`.
- **Why load all vectors in Node?** It keeps plain MongoDB working and avoids a vector database
  for this MVP. The limit is roughly 10–20k chunks per org; the upgrade path is Atlas Vector
  Search with the same stored vectors.
- **How is tenancy enforced in search?** Every query includes the `orgId` from the token. A test
  with two orgs proves the other org sees zero results.
- **Why can a keyword-only result appear above a semantic one?** Each list contributes points by
  rank. A keyword hit at rank 1 and a semantic hit at rank 5 can beat a lone semantic hit at rank
  1. That is the point of fusion.

---

## Step 7 — React foundation

### Strong points (say these)

1. **One API layer, one error shape.** `api/client.js` adds the token, turns every failure into
   `ApiError {code, message, details}` and on `401` clears the token before it sends the user to
   `/login`. Pages never parse Axios errors.

2. **Session restore happens once, at the top.** `AuthContext` reads the token, calls `/auth/me`
   and keeps `loading` true until the answer arrives. `ProtectedRoute` shows a spinner instead of
   flashing the login page on a refresh.

3. **The intended path survives the login round trip.** `ProtectedRoute` redirects with
   `state.from`, and `Login` sends the user back there after a successful sign-in. Tested live:
   opening `/library` signed out, signing in, and landing on `/library`.

4. **Role checks are server truth, not only UI.** `AdminRoute` hides `/team` from members, but the
   API still rejects member writes. The client hide is convenience; the server is the guard.

5. **Field errors land under the field.** `validation.js` mirrors the server rules for a fast
   first pass, and `mapServerErrors` puts server `details` on the matching input. A duplicate
   email from the API appears under the email field, not only in a toast.

6. **Pending states block double submits.** Every form disables its button and shows a spinner
   while the request runs; dialogs also refuse to close while a delete is in flight.

7. **Polling-free auth.** There is no background `/me` loop. Login stores the user it got back;
   a refresh calls `/me` once. The organization name appears after that refresh because login
   answers with user and token only.

8. **Accessibility is built into the primitives.** `FormField` wires `htmlFor`, `aria-invalid`
   and `aria-describedby`; the toast container is a live region; `ConfirmDialog` uses a native
   `<dialog>` so Escape and focus work without a focus-trap library.

9. **Tokens are centralised in Tailwind.** Buttons, inputs, cards and links are `.btn-*`,
   `.input`, `.card` and `.link` in `index.css`, so step 8 can add screens without new one-off
   styles.

10. **The shell adapts instead of duplicating.** One `Layout` renders a desktop nav and a mobile
    menu; both read the same `isAdmin` flag.

### Real bugs found and fixed

- **Vite proxied nothing after the switch to `VITE_API_URL`.** The old proxy could hide a wrong
  base URL; removing it forced the real cross-origin path to be tested.
- **Port 5061 is on Chromium's unsafe-port list.** The browser refused the API with
  `ERR_UNSAFE_PORT` while `curl` was fine. Moved the live check to another free port; no code change.
- **The design reference was a marketing page, not an app shell.** I kept the palette, rounded
  cards and accent colour, and used the split auth layout only where it helped the sign-in flow.

### Live checks (in-memory Mongo, API on a free local port, Vite on 5173)

| Check | Result |
| --- | --- |
| Register a new org | landed on `/` signed in as admin |
| Refresh the page | session restored through `/auth/me`, org name in the menu |
| Add a member on `/team` | appeared in the table with role Member |
| Duplicate email on the add form | inline server error under Email, field marked invalid |
| Log out | back to `/login`, token cleared |
| Member opens `/team` | redirected to `/`; Team link hidden |
| Signed-out `/library` → sign in | landed on `/library` |

### Numbers to remember

| Thing | Value |
| --- | --- |
| Production client build | 254.5 kB JS (84.9 kB gzip), 21.4 kB CSS |
| Routes | `/login`, `/register`, `/` , `/library`, `/team` (admin), `*` |
| Client dependencies | React 18, react-router-dom 6, axios 1.22, Tailwind 3.4 |

### Likely interview questions and short answers

- **Why keep auth state in React context and not Redux?** The client has one small piece of global
  state (the session) and one ephemeral one (toasts). Context plus hooks is less code.
- **Why does the 401 handler dispatch an event?** The Axios module must not import React context.
  An event lets `AuthContext` own the state change while the interceptor stays a plain module.
- **Why not store the JWT in a cookie?** The API is a separate origin and the brief uses a bearer
  token. `localStorage` is the documented XSS tradeoff; the README lists it as a limitation.
- **Why mirror validation on the client?** It saves a round trip for obvious mistakes. The server
  still validates everything, because the client can be bypassed.
- **What breaks if two tabs are open?** Logging out in one clears the shared token; the other tab
  notices on its next request and redirects. There is no live cross-tab event.
- **Why placeholders for search and library?** They reserve the routes and nav so steps 8 and 9
  only replace page content, not routing or layout.

---

## Step 8 — Asset management UI

### Strong points (say these)

1. **Protected media never becomes a public URL.** `<img src>` cannot send an Authorization header,
   so `useAuthedObjectUrl` fetches the file with Axios as a blob, creates an object URL and revokes
   it on cleanup. Thumbnails, image previews, PDFs and text files all use the same hook.

2. **Uploads run one at a time with per-file state.** `UploadDropzone` keeps a queue and a single
   worker, so three dropped files show three progress bars instead of competing for bandwidth.
   A rejected file gets its own error and never enters the queue.

3. **The client repeats the server's file rules.** `uploadRules.js` has the same extension → MIME
   map and 10 MB cap as multer. A bad file is rejected before the request; the server still checks
   it again. I verified both paths: the browser refused `.exe` and a 12 MB PNG, and `curl` got
   `415` and `413` when it bypassed the UI.

4. **Polling is scoped and self-stopping.** `usePollAssets` repeats the current list request every
   2 s while a visible asset is pending or processing, slows to 5 s after a minute, and stops when
   nothing is active. It clears its timer on unmount. A failed background poll does not replace a
   readable page with an error.

5. **Only delete is optimistic.** The card disappears at once, but the previous list and total are
   kept in a snapshot. If the request fails, both are restored. I tested the rollback by stopping
   the API mid-delete: the card came back and the row stayed in Mongo.

6. **Status is not colour alone.** `StatusBadge` pairs each state with a word, a glyph and a
   colour, so pending, processing, ready and failed stay distinguishable without colour vision.

7. **Tags are normalised in one component.** `TagInput` lowercases, trims, de-duplicates, splits a
   pasted `one, two` into two chips, and enforces the same 10 tags × 30 characters as zod.
   Backspace removes the last chip; Enter or comma adds one.

8. **The detail page previews each type properly.** Images use the full file, PDFs use an
   `<object>` with a new-tab link, text documents are read from the blob, and notes render their
   stored body. The edit form saves title, description and tags and keeps the note body that the
   PATCH response omits.

9. **Filters and counts are server-side.** Type, status and tag go to `GET /assets`; the tag input
   is debounced so typing does not fire a request per key. Stats come from `/stats` and refresh
   when the last job settles.

10. **The note dialog is a real form.** Native `<dialog>` gives focus trapping and Escape; empty
    submits show inline errors; the title field takes focus; the dialog refuses to close while the
    save is in flight.

### Real bugs found and fixed

- **A pasted `release, search` became one tag with a comma.** The keydown handler split on comma,
  but a paste never fires a comma key. `addTag` now splits the whole string, so paste and typing
  behave the same.
- **The hidden file input was a second tab stop.** The accessibility tree showed both "Choose
  Files" and "Choose files". The input is now `tabIndex={-1}` and `aria-hidden`, and the visible
  button is the only keyboard path.
- **Two 404 console errors on every page load.** There was no favicon, so the browser asked for
  `/favicon.ico`. An inline SVG favicon removed the errors; a fresh reload now logs only the two
  React Router future-flag warnings.
- **The PDF preview was blank in the packaged browser.** The blob and `<object>` were correct, but
  this Chromium build does not paint the PDF plugin. I added an "Open the PDF in a new tab" link
  under the viewer; the inline viewer still works in normal browsers.
- **`1 chunks` read badly.** The card now says `1 chunk` and `273 chunks`.

### Live checks (in-memory Mongo, API on a free local port, Vite on 5173)

| Check | Result |
| --- | --- |
| Drop PNG + PDF + TXT together | three queue rows, then three cards; all reached ready without a refresh |
| Pending → ready | card showed Pending 102 ms after the drop, then Ready with 273 chunks |
| `.exe` and 12 MB PNG in the browser | rejected with clear per-file messages, no request sent |
| Same files through `curl` | `415 UNSUPPORTED_MEDIA_TYPE`, `413 PAYLOAD_TOO_LARGE` |
| New note with empty fields | inline Title and Content errors; saved note appeared as pending then ready |
| Edit image tags | `branding`, `blue` saved, survived a reload and matched the API response |
| Type + tag filters | image filter returned one card; adding `branding` kept it |
| Grid / list toggle | both render; list shows type, date and chunk count |
| Delete | card removed at once, `GET /assets/:id` and `/file` both 404, stats dropped by one |
| Delete with API stopped | card restored from the snapshot; asset still in Mongo |
| Failed PDF | error "No extractable text (scanned PDF?)" plus Reprocess; reprocess ran and failed again |
| Find similar | navigated to `/search?similar=<id>` |

### Numbers to remember

| Thing | Value |
| --- | --- |
| Production client build | 285.2 kB JS (92.7 kB gzip), 26.9 kB CSS |
| Poll cadence | 2 s, then 5 s after 60 s |
| Client file cap | 10 MB, same as `MAX_FILE_MB` |
| Long note ingestion | 273 chunks, ready in a few seconds |
| Failed PDF | failed 4.3 s after upload |

### Likely interview questions and short answers

- **Why not put the JWT in the image URL?** Tokens in URLs leak through logs, history and referrers.
  A blob fetch keeps the header where it belongs and the object URL is local to the page.
- **Why revoke object URLs?** Each one pins the blob in memory until revoked. A grid of thumbnails
  would grow with every navigation.
- **Why upload sequentially?** It keeps progress honest and avoids saturating a small connection.
  Parallel uploads are a later optimisation, not a correctness need.
- **Why polling instead of WebSockets?** Sockets are out of scope, and the job is short. Two
  seconds is fast enough for a status badge, and the backoff stops a stuck job from costing
  requests forever.
- **Why is delete the only optimistic action?** Removing a card is reversible with a snapshot.
  Editing metadata or creating a note changes server state the client cannot predict, so those
  wait for the response.
- **What happens if the user leaves the page during an upload?** The request continues, but the
  queue UI is gone. The asset still appears in the library when it finishes; a global upload
  manager would be the next step.
- **Why duplicate the file rules on the client?** Fast feedback, not security. The server repeats
  every check because the browser can be bypassed.

---

## Step 9 — Search UI

### Strong points (say these)

1. **The URL is the only search state.** `?q=&type=&tags=&similar=` holds the query, the type chip,
   the tag and find-similar. Opening a copied link or pressing refresh rebuilds the same page; back
   and forward move through queries. The input follows the URL, not the other way round.

2. **Debounce and abort are two different jobs.** A 350 ms debounce stops a request per keystroke.
   `AbortController` stops the answer that is already in flight: each call to `search()` or
   `similar()` aborts the previous one of its kind, and the page ignores any late resolution with a
   request-id ref. The API wrapper re-throws a cancel untouched, so a cancel never becomes a toast.

3. **A settled-value guard protects the URL from a stale debounce.** The debounced value is only
   pushed when it equals what is in the box. Without that, opening `?similar=<id>` with text still
   in the box let the pending debounce write `?q=...` back and wipe the similar search. That was a
   real bug I found live and fixed.

4. **Ranking order is kept, images are grouped only where they run together.** Result blocks are
   built in order: consecutive images form one grid, every other result is its own card. So a mixed
   answer reads `card, grid, card, grid` exactly as the server ranked it, and a type filter produces
   one grid because every result is an image.

5. **Highlighting is safe by construction.** The snippet is split on an escaped word pattern and
   matches are wrapped in `<mark>`. There is no HTML string and no `dangerouslySetInnerHTML`, so a
   document title cannot inject markup.

6. **Find-similar is honest about its scope.** The banner names the seed asset, fetched in parallel
   with the results, and a deleted seed shows a message instead of an empty page. Type and tag chips
   are hidden in this mode because the endpoint accepts only a limit.

7. **Badges explain the ranking.** `matchedBy` values become words: Meaning, Image match, Keyword.
   A card says why it is there instead of showing a score nobody can read. Dates are relative.

8. **Every state is designed.** Suggestions before the first search, skeletons while loading, a
   result count with `tookMs`, a no-match panel, an error panel with retry, and a `Go to the
   library` CTA when `/stats` says the vault is empty.

9. **Keyboard and small screens.** The box focuses on load, `/` focuses it from anywhere except a
   text field, Esc clears, chips are `aria-pressed`, and the layout holds at 360 px with two image
   columns.

10. **Pending assets are simply absent.** Search only hydrates `status: ready` rows, so a search
    during ingestion returns what is ready. The page does not poll; the next search sees the new
    asset.

### Real bugs found and fixed

- **`/search` was a 404.** Only the index route rendered the page, so every Find-similar link from
  the library and the detail page landed on Not Found. Added `/search` next to `/`.
- **A stale debounce overwrote a find-similar link.** Opening `?similar=<id>` with text still in the
  box pushed `?q=<old text>` a moment later and wiped the similar search. The pusher now runs only
  on a settled debounced value and compares that value with the box.
- **A nonsense query returned ten images.** `MIN_CLIP_SCORE` 0.18 is low for the demo's simple
  shapes; `zzqqxx` matched abstract images with cosine just above it. This is a ranking threshold
  from step 6, not a UI bug, so it is documented rather than changed here.
- **The 300 requests / 15 min limit can empty a thumbnail grid.** My automated run hit `429` on
  thumbnails after many searches. Tiles fall back to a glyph, but they do not retry. The limiter is
  the project's step 1 setting; the fallback is now a known edge.

### Live checks (in-memory Mongo on 27018, API on a free local port, Vite on 5173)

| Check | Result |
| --- | --- |
| Example chip / typing | URL became `?q=invoice+payment+terms` after the debounce, 14 results |
| Refresh and back | same 14 results and the same text in the box, `14 results in 59 ms` |
| Image query | `red circular logo` put `red circle logo` first, 11 results, 49 ms |
| Find similar on an image | `/search?similar=<id>`, banner "Similar to: red circle logo", 9 image results, 29 ms |
| Find similar on a document | `/search?similar=<id>`, 4 related documents, 10 ms; the box cleared itself |
| Type chip | Documents → 4 results, all `Document`; Images → 1 grid with 10 tiles |
| Tag filter | `finance` → 3 results, every card tagged `finance` |
| Esc | cleared `q` and `tags`, the suggestion list came back, nothing bounced back after 500 ms |
| `/` shortcut | focused `#search-input` from the body |
| Empty result | `zzqqxx` + Documents → "No matches" panel with Clear filters |
| Empty vault | a new org saw "Your vault is empty" and no suggestions, only the library CTA |
| Result click | `/assets/<id>` opened the detail page |
| Abort | two `search()` calls in one tick → first rejected `ERR_CANCELED`, second resolved 14 |
| 360 px view | no horizontal overflow, chips wrap, two image columns |

### Numbers to remember

| Thing | Value |
| --- | --- |
| Production client build | 300.0 kB JS (96.7 kB gzip), 29.2 kB CSS |
| Warm search | 8–59 ms over 34 ready assets |
| Similar | 10–29 ms |
| Debounce | 350 ms, same as the library tag filter |
| First search after boot | about 1 s, because the CLIP text model loads |

### Likely interview questions and short answers

- **Why the URL instead of component state?** Shareable and survivable: refresh, back and a pasted
  link all rebuild the same answer, and there is one source of truth to debug.
- **Why both debounce and abort?** They solve different races. The debounce removes requests the
  user did not mean; the abort removes answers that are already on the wire when they do mean a new
  one.
- **How do you stop a stale answer from winning?** Each request takes the next id from a ref; only
  the newest id may write state, and a cancel is ignored before that check.
- **Why not group all results by type?** The fused ranking is the product. Grouping would hide that
  an image beat a document for "red circular logo". Only the explicit type filter groups.
- **Why hide the type chips in similar mode?** The endpoint takes a limit and nothing else. A chip
  that silently does nothing is worse than no chip.
- **How is highlighting safe?** Split with an escaped regex and wrap in `<mark>`; no innerHTML.
- **Why is the seed title fetched separately?** The similar endpoint returns results only. The title
  comes from `/assets/:id` in parallel, and a missing asset does not block the results.

---

## Step 10 — Server test completeness

### Strong points (say these)

1. **The route list is a test, not just documentation.** `access.test.js` holds one table of every
   route behind `authenticate` and one table of every admin route. A new route that forgets a
   guard fails here: 401 without a token, 403 for a member. Adding a protected route means adding
   one table row.

2. **Token attacks are tested like an attacker.** Expired token (signed with past `exp`), wrong
   secret, tampered payload (role forged, original signature kept), no subject, empty `Bearer`,
   wrong scheme, three fake segments. All 401. A control test proves a normal token still works, so
   the failures are for the right reason.

3. **Tenant isolation is table-driven too.** `isolation.test.js` lists read, file, thumbnail,
   patch, delete, reprocess and similar for org B against org A's asset: all 404 `NOT_FOUND`.
   Empty list, zeroed stats and empty search for org B; an `orgId` in the query or body is ignored
   because the tenant id comes only from the token.

4. **Upload validation is a matrix, with file cleanup proved.** Double extension `x.png.exe`,
   MIME/extension mismatch, no extension, unknown type: 415 and no file on disk. A zero-byte file
   is accepted at the HTTP layer and fails in ingestion with "No extractable text" — two layers, two
   contracts, each tested where it belongs.

5. **Ingestion states are proven end to end.** Success to `ready` with 384-d chunks, three attempts
   then `failed` with a safe message (an internal error never reaches `errorMessage`), reprocess
   back to `ready`, delete during processing leaves no embeddings, and boot recovery requeues both
   `pending` and stuck `processing` assets. Duplicate enqueue is refused.

6. **Deterministic by construction.** Fake embeddings are a hash of the text, so the same input
   always gives the same vector. Tests poll with `waitForStatus`, never fixed sleeps. No network,
   no model download, throwaway upload folders, collections cleared between tests. Three runs in a
   row gave identical results: 19 files, 249 tests, about 30 s.

7. **Every error has one shape.** `errors.test.js` walks 400/401/403/404/409/415 and asserts
   `{ error: { code, message, details? } }` with no extra keys. `errorHandler.test.js` covers the
   library mappings HTTP tests cannot reach, including production hiding the stack and the message
   while non-production keeps the stack for debugging.

8. **Health with the database down is documented behaviour.** `GET /api/health` answers
   `200 {status:'ok', db:'down'}` without a connection. `status` describes the process, so a load
   balancer keeps sending traffic while Mongo reconnects; `db` says the truth.

9. **Coverage gates, not vanity numbers.** v8 thresholds: 80% lines in `src/services` and
   `src/middleware`, 75% overall. Measured: 93.42% overall after excluding `server.js` and
   `scripts/**`, which are entry points the suite never imports. `npm run coverage` fails the run
   below a threshold.

10. **Validators are unit-tested as pure functions.** Tag normalisation edges (missing stays
    `undefined` so an empty PATCH still fails), password rules, ObjectId shape, and the exact
    `q`/`limit`/`page` bounds — without HTTP or a database.

### Real bugs found and fixed

- **No production bug was found in this step.** The suite passed production code as written; the
  only failures were in the new tests themselves.

- **PATCH with an empty body cannot prove tenant isolation.** Validation runs before the
  controller, so org B's empty PATCH returned 400, not 404. The test now sends a valid body and
  asserts the real 404. The API order (validate, then org check) is correct; the test was wrong.

- **`instanceof AppError` breaks after module reset.** The error-handler test rebuilt handlers
  with `vi.resetModules()` after stubbing `NODE_ENV`, which gave the handler a fresh `AppError`
  class; an error built from the stale class fell through to a generic 500. The test now builds
  errors from the fresh class. In production there is one module graph, so this cannot happen.

- **A malformed upload test body.** An earlier edit left two tests sharing one body; I restored
  the two-files-in-one-field case and added the zero-byte case. Caught by reading the file, not by
  a failing run.

### Numbers to remember

| Thing | Value |
| --- | --- |
| Server tests after step 10 | 249 in 19 files (was 97) |
| Suite runtime | about 30 s, three identical runs |
| Coverage | 93.42% lines overall (scripts and `server.js` excluded) |
| Thresholds | 80% lines `src/services` + `src/middleware`; 75% overall |
| Min `q` length | 1 (`?q=` and blanks are 400); max 300 |
| Health, db down | 200 `{status:'ok', db:'down'}` |

### Likely interview questions and short answers

- **How do you know a new route is protected?** It joins the table in `access.test.js`, so the
  401/403 cases run against it immediately. The table is the checklist.
- **Why 404 and not 403 across tenants?** 403 confirms the id exists. 404 says nothing, so probing
  ids learns nothing.
- **Why poll with `waitForStatus` instead of sleeping?** A sleep is a guess: too short flakes, too
  long wastes time. Polling waits for the state, with a timeout that fails loudly.
- **Why fake embeddings instead of the real model?** The model is hundreds of MB and downloads from
  the network. A hash-based fake tests my pipeline (chunking, storage, status) deterministically.
- **Why exclude scripts from coverage?** `seed-demo.js` and `server.js` run once by hand; the suite
  never imports them. Counting them would punish the score for code tests should not execute.
- **What does the coverage gate protect?** It fails when someone adds untested service or
  middleware code. It is a floor, not a target — the tables above are the real protection.

---

## Step 11 — Client tests and final hardening

### What was added

- **Client tests (37)** in `client/src/tests/`: auth-form validation and server-error mapping,
  ProtectedRoute/AdminRoute redirects (a member never sees Team), UploadDropzone type/size rejection
  and progress, Search page debounce/states/URL-sync/stale-abort/find-similar, `useAuthedObjectUrl`
  create-and-revoke, and the API modules. The API is mocked at the module boundary (`vi.mock`), so
  the suite needs no network and no server.
- **Production JWT rule** in `server/src/config/env.js`: at least 32 characters when
  `NODE_ENV=production`, and the `.env.example` placeholder is rejected everywhere.
- **Upgrades within current majors:** mongoose 8, zod 4, vitest 4 (server and client share one
  major), `@vitest/coverage-v8` 4, mongodb-memory-server 12, react-router-dom 6.30.x. The unused
  `uuid` dependency was removed (the code uses `node:crypto` `randomUUID`).

### Bug-bash table

| Finding | Severity | Fix / commit |
| --- | --- | --- |
| No production JWT length rule; the example placeholder would boot as a secret | Medium | `env.js`: 32-char minimum in production + placeholder rejected; a too-short production secret exits before listen |
| My env edit dropped `NODE_ENV` from the schema, so rate-limit `skip` never fired in tests (429s) | High (test-only) | Restored `NODE_ENV`; pinned the test secret to 32 chars in `tests/setup.js` |
| `access` and `isolation` suites called real search (real MiniLM download) and timed out at 20 s offline | High (test-only) | Both suites now swap `searchDeps` for the fake embedder, like `search.test.js` |
| Test helpers read `response.body.organization.id` with no status check, so a 429 read as "cannot read id of undefined" | Low (test-only) | `createOrgAndLogin`/`setupAdmin` assert 201 with the body in the message |
| 6 `npm audit` advisories left: `mongodb` critical via mongoose 8, `react-router` high, `nodemon`/`minimatch` moderate (dev-only) | Medium | Deferred major bumps (mongoose 9, react-router-dom 7); non-breaking `audit fix` applied. Documented in README |
| Unused `uuid` dependency | Low | Removed from `server/package.json` |

### Verified live (ad-hoc in-memory API, then stopped)

- Tenant isolation: org B received **404** for org A's asset, file and thumbnail; search stayed scoped.
- Large inputs: 300-char query → 200; 20,000-char note + 10 tags → 202; 20,001 chars → 400;
  10 MB file → 202; 50 sequential creates → all 202.
- Headers/CORS: Helmet `x-content-type-options: nosniff` and `x-frame-options: SAMEORIGIN`;
  `Access-Control-Allow-Origin` is only the configured client origin.
- Performance: 2,000 seeded text chunks, three searches: server `tookMs` 40 / 33 / 30 (wall 45 / 35 /
  31 ms). No hot-path optimisation was needed; the cosine scan already selects only
  `assetId text vector`.
- UX: login page at 360px has no horizontal overflow (scrollWidth == clientWidth == 360).
- Fresh-clone acceptance: `rm -rf node_modules && npm ci`, then `npm test` (249 server + 37 client),
  `npm run lint`, `npm run build --workspace client` — all pass.

### Not re-run live here

Kill-server-mid-upload, corrupt PDF, zero-byte file and EXIF rotation are covered by the server
suites (`upload`, `ingestion`, `imageService` units) rather than a manual browser run; a real
two-browser-profile test was replaced by direct API cross-tenant calls with two org tokens, which
test the same server rule more precisely.

### Likely interview questions and short answers

- **Why mock at the API-module boundary instead of MSW?** The components already funnel every call
  through `api/*`; mocking that boundary tests the real UI wiring with no server and no network.
- **Why is the production secret rule in the schema, not at boot checks elsewhere?** One place
  validates the whole environment; a bad secret fails fast with every other missing variable.
- **Why leave audit findings open?** The remaining fixes are breaking majors (mongoose 9,
  react-router-dom 7). I applied everything non-breaking and recorded the rest with their upgrade
  path instead of forcing a breaking change at the end of a step.
- **What did the 2,000-chunk timing prove?** Search is ~30 ms at that size, so the simple full-scan
  cosine is fine here; an ANN index would be complexity without a measured problem.


---
