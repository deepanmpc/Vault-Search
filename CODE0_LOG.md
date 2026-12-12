# Code0 usage log

How the AI assistant Code0 was used. **Rule: only real entries.** Write what really happened, as work happens. Never invent an experience, a command result or a bug. If a line is not true, leave the placeholder.

Commit footers for Steps 1-10 say "Generated with Codebuff". Code0 is the tool name used in this log and in the README. The same verification rule applied to every step: read the code, run the tests, and check the live app before keeping any generated output.

Notes are written as work happens: what was asked, what the tool produced, what I verified
myself, and the outcome.

## Step 1 — Monorepo and Express foundation

**Asked:** scaffold npm workspaces (server, client), shared ESLint/Prettier config, zod env
validation, MongoDB connect helper, `AppError`/`asyncHandler`/`logger`, central error handler,
public `/api/health`, graceful shutdown, in-memory MongoDB test helper and one integration test.

**Produced:** the file set listed in AGENTS.md section 9 (config, middleware, routes, utils,
tests) plus a minimal Vite client so `npm run dev` runs both apps.

**Verified by me:** `npm install` at root, `npm run lint`, `npm test` (health 200, unknown route
404, malformed JSON 400), `npm run build --workspace client`, and a live run of `app` against an
in-memory MongoDB with `curl` on all three error cases. Port 5000 on this Mac is taken by macOS
AirPlay Receiver, so the live check used port 5055; no code change was needed for that.

**Outcome:** all checks green. No generated code was kept without reading it.

## Step 2 — Auth, multi-tenancy, RBAC

**Asked:** Organization/User models, zod auth schemas, `validate` middleware, `authService`
(register/login/members), JWT middleware, `requireRole`, auth and team routes, strict auth rate
limit, and the listed integration tests.

**Produced:** models, two validators, three middleware files, one service, two thin controllers,
two route modules, and 16 new integration tests.

**Verified by me:** `npm run lint` (green), `vitest run` (19 tests green), plus a live curl run on
port 5055 against in-memory MongoDB: register 201, /auth/me 200, duplicate email 409, member
created, member login 200, member on /team 403, no token on /team 401.

**Bugs found:** one missing test import (`User`), caught by lint. No production bug.

**Outcome:** all acceptance criteria met; port 5000 still blocked by macOS AirPlay on this machine.

## Step 3 — Assets: upload, notes, CRUD

**Asked:** Asset and Embedding models, storage service with traversal guard, multer upload with
MIME/extension allow-list, asset schemas, tenant-scoped asset service, routes and controllers, an
`enqueueIngestion` stub, and the listed integration tests.

**Produced:** two models, `storageService`, `upload` middleware, `asset.schemas`, `assetService`,
`ingestionQueue` stub, `asset.controller`, `asset.routes`, fixtures and 19 asset tests.

**Verified by me:** `npm run lint` green, `vitest run` 39/39 green, then a live curl run on port
5058: upload 202 with uuid file on disk, download 200 with correct headers, patch 200, reprocess
409, delete 204 with zero leftover files, `/uploads/x.txt` 404.

**Bugs found:** zod `.optional()` before `.transform()` made empty PATCH requests pass (caught by
the new test, fixed by moving `.optional()` last). Unauthenticated multipart requests can close
the client stream early; the auth check runs before multer by design.

**Outcome:** all acceptance criteria met. Note content is deliberately not returned by the API
(per the step prompt); flagged for step 8.

## Step 2 follow-up — Token revocation on role change / delete

**Asked:** close the gap where a deleted user's JWT still passed other routes because they trusted
the signed claims; a role change should also apply before the 8 h expiry.

**Produced:** `authenticate` now reloads the user from Mongo after verifying the JWT and takes
`orgId`/`role` from the DB row, so a missing user is a 401 on every protected route. Added one
integration test for delete-then-`/team` and one for promotion-then-`/team`.

**Verified by me:** `npm run lint` green, `npm test` green, and a live `dev:memory` health check on
port 5050. Documented the in-memory rate limiter and globally unique email in README limitations.

**Outcome:** deletion and role changes now revoke/apply immediately at the cost of one indexed
user lookup per authenticated request.

## Step 3 follow-up — Note body, multer 2.x, limits

**Asked:** decide how a note's body reaches the step 8 detail page, and update the stale multer 1.x
dependency. Also revisit the single-tag library filter and disk/DB cleanup boundary.

**Produced:** `toPublicAssetDetail` returns `noteContent` only for notes and only from
`GET /assets/:id` (org-scoped); lists and create responses stay lean. Upgraded multer from
1.4.5-lts to 2.5.0. Rate limiters now skip when `NODE_ENV=test`. Documented the single-tag filter,
the non-transactional disk/DB boundary and the note-body rule in README.

**Verified by me:** `npm run lint` green, `npm test` green (41 tests, including two new detail
tests). The first run failed because `assets.test.js` registers more users than the 20/15 min auth
limit allows; that is why the limiter is now skipped in tests, not loosened in production.

**Outcome:** detail page can render notes without leaking bodies into list payloads or storage
paths. Remaining audit advisories require major upgrades (Mongoose 9, zod 4, vitest 5) outside the
AGENTS.md pins, so they are not changed here.

## Step 4 — Extraction, chunking, embeddings

**Commit:** `aa83b8544722c09119058473d354af26d56202b4` (Steps 1-5 committed together; footer: Generated with Codebuff).

**Asked:** install `@huggingface/transformers`, `pdf-parse` and `sharp`; build extraction,
chunking, embedding and similarity services; a 320 px webp thumbnail helper; lazy model loading
with real status on `/api/health`; offline unit tests; and a manual real-model smoke script.

**Produced:** `extractionService`, `chunkingService`, `embeddingService`, `similarity`, `imageService`,
three new unit test files, `scripts/smoke-embeddings.js`, text/blank PDF and second image fixtures,
model status in `meta.routes`, and `WARM_MODELS_ON_BOOT` wiring in `server.js`.

**Verified by me:** read the installed package types instead of guessing. Transformers.js 4.3.2
exports `pipeline('feature-extraction', ...)` and the CLIP encoder classes; pdf-parse 2.4.5 uses a
`PDFParse` class with `getText()`/`destroy()`; sharp is 0.35.6. Then `npm run lint` green and
`vitest run` 68/68 green with no model download. The real-model smoke script downloaded MiniLM in
about 89 s and produced 384-d vectors with L2 norm `1.0000`.

**Bugs found:** pdf-parse v2 appends a `-- 1 of 1 --` marker unless `pageJoiner` is empty, so a
blank PDF looked non-empty. The chunker cut long units at the full window, leaving no room for the
overlap; it now cuts at `size - overlap`. ESLint rejected the regex with a null byte; replaced with
`replaceAll`. The repo's `sample.pdf` has no text layer, so I added a real text PDF fixture. The
combined `CLIPModel` refused text-only input (`Missing the following inputs: pixel_values`), so
the service now loads `CLIPTextModelWithProjection` and `CLIPVisionModelWithProjection` separately.

**Outcome:** extraction, chunking and embedding are tested and wired to health. The real-model
smoke script passes with 384-d text and 512-d CLIP vectors: the two cat sentences score 0.737
while the revenue sentence scores 0.042 / 0.081, and "a tiny blue square" scores higher on the
blue image (0.297) than on the red one (0.252). `GET /api/health` returned
`models: { text: 'not_loaded', clip: 'not_loaded' }` on a fresh process, which is correct before
the first embedding call. Not connected to the ingestion queue yet (step 5).

## Step 5 — Asynchronous ingestion

**Asked:** replace the queue stub with a real `p-queue` worker (concurrency 1, de-duplication,
retries, safe errors), keep upload at 202, re-embed image metadata on PATCH, add crash recovery
at boot and an org-scoped `/api/stats`, plus ingestion tests with a fake embedding service.

**Produced:** `services/ingestionQueue.js` (process, retry, metadata re-index, `requeueUnfinished`,
`ingestionIdle`, injectable `ingestionDeps`), `/api/stats` with `meta.controller` and an
`assetService.stats` aggregation, `server.js` boot requeue, webp thumbnail response fix, and
`tests/integration/ingestion.test.js` plus fake and polling helpers.

**Verified by me:** `npm run lint` green, `vitest run` 79/79 green offline. Then a live run against
an in-memory Mongo on port 27018 and the API on 5060: a 5-page PDF upload answered 202 in 8.8 ms
and was ready 913 ms later; a 296 KB text file answered 202 in 17 ms, was killed with `kill -9`
while `processing`, and after restart the log said `Boot recovery: 1 unfinished asset(s) requeued`
and the asset finished with 301 chunks; an image became ready with two embeddings and its
thumbnail returned 200 `image/webp`; `/api/stats` returned
`{byType:{document:3,image:1,note:0},...}` for the right org.

**Bugs found:** deleting an asset during processing could leave its new embeddings behind; the
worker now checks `matchedCount` on the final update and deletes its own rows and thumbnail when
the asset is gone. The thumbnail controller sent `image/png` for webp files; fixed. The step 3
tests would have started real model downloads once uploads enqueued work; that suite now mocks the
queue to a no-op. Also noted that a normal SIGTERM waits for the current job, so the crash test
uses `kill -9`.

**Outcome:** uploads are fast, ingestion is reliable across failures and restarts, and the counts
are tenant-scoped. Search is next.

## Step 6 — Hybrid search and find-similar

**Commit:** `47700c2a54643373348c00e5cdfd96c753ab9a98` (footer: Generated with Codebuff).

**Asked:** search config constants, a search service with three ranked lists and RRF, type/tag
filters, keyword fallback, hydration, snippets, find-similar, validation, routes, a demo seed
script, fusion unit tests and search integration tests with fake embeddings.

**Produced:** `config/searchConfig.js`, `services/searchService.js` (search, similar,
`fuseRankedLists`, injectable `searchDeps`), `validators/search.schemas.js`,
`controllers/search.controller.js`, `routes/search.routes.js`, `scripts/seed-demo.js`,
`scripts/demo-data/` (22 documents including 2 PDFs, 10 generated images), six fusion unit tests
and twelve search integration tests.

**Verified by me:** `npm run lint` green, `vitest run` 97/97 green offline. Then a real-model seed
against in-memory Mongo: 89 assets, 1,794 chunks, zero failures, 25 s of ingestion. Five queries
with the real models: "invoice payment terms" (127 ms) put the invoice text and PDF first,
"how long are database backups kept" (89 ms) found the backup schedule, "password rotation
security policy" (66 ms) found the security policy, "red circular logo" (62 ms) put the red circle
image first, and "remote work from home policy" (67 ms) found the remote work policy.

**Bugs found:** RRF added a point for every chunk of the same asset in a list, so long documents
could outrank a better single match; fixed with a per-list seen set and a unit test. A seed run
failed with `PORT: Number must be greater than 0` because this shell exports `PORT=0` and
production mode keeps the real environment; reran with `PORT=5061`. The withdrawn attempt had left
working search files in the tree; I read and kept them, then fixed the ranking bug and added all
the missing tests.

**Outcome:** hybrid search and find-similar are complete, tenant-scoped and fast on demo data.
Thresholds stayed at the AGENTS starting values because the demo results were already sensible.
Frontend is next.

## Step 7 — React foundation

**Asked:** a Vite + React 18 client with react-router-dom 6, axios, Tailwind v3, a shared API
layer and auth API, `AuthContext` with `/auth/me` restore, the layout and route guards, five
components (`Spinner`, `EmptyState`, toast context, `ConfirmDialog`, `FormField`), the four pages
(login, register, team, not found) with placeholders for search and library, inline validation,
a11y basics and a screenshots-to-take list.

**Produced:** `client/vite.config.js`, `tailwind.config.js`, `postcss.config.js`,
`src/api/client.js`, `src/api/auth.js`, `src/context/AuthContext.jsx` with `authContext.js`,
`src/context/ToastContext.jsx` with `toastContext.js`, `useAuth`/`useToast` hooks,
`src/utils/validation.js`, `Brand`, `Spinner`, `EmptyState`, `FormField`, `ConfirmDialog`,
`ProtectedRoute`, `AdminRoute`, `AuthShell`, `Layout`, the four pages plus Search/Library
placeholders, and `App.jsx` routes.

**Verified by me:** `npm run lint` green, `npm run build --workspace client` green
(254.5 kB JS, 84.9 kB gzip). Then a live run: API on 5050 against in-memory Mongo, Vite on 5173.
Registered "Northwind Studio" and landed on `/` authenticated; a refresh restored the session and
showed the org name; added Grace Hopper on `/team`; a duplicate email showed
"A user with this email already exists" under the Email field with `aria-invalid`; logout returned
to `/login`; the member saw no Team link and opening `/team` redirected to `/`; empty login
fields showed both inline errors; opening `/library` signed out and signing in landed back on
`/library`.

**Bugs found:** Chromium refused the API on port 5061 with `ERR_UNSAFE_PORT` while `curl`
answered, so the live check moved to 5050. React Router printed its two v7 future-flag warnings;
they are warnings only and v6 APIs are correct for this step. The reference screenshots were a
marketing site; I reused the palette, cards and green accent without copying its content.

**Outcome:** the client has routing, a real session, guarded admin pages and one consistent API
error path. Search and library are honest placeholders for steps 8 and 9.

## Step 8 — Asset management UI

**Asked:** an asset API module with upload progress, note creation, list/get/update/delete,
reprocess and stats; `UploadDropzone`, `StatusBadge`, `TagInput` and `AssetCard`; a polling hook
with 2 s cadence and 5 s backoff; a Library page with stats, filters, grid/list, pagination, note
modal, uploads, empty/loading/error states; an AssetDetail page with authenticated previews,
metadata edit, status panel, delete and Find similar; an authenticated blob-URL hook; optimistic
delete only.

**Produced:** `src/api/assets.js`, `hooks/useAuthedObjectUrl.js`, `hooks/usePollAssets.js`,
`hooks/useDebounce.js`, `utils/format.js`, `utils/uploadRules.js`, `components/StatusBadge.jsx`,
`TagInput.jsx`, `AssetCard.jsx`, `UploadDropzone.jsx`, `Modal.jsx`, rewritten `pages/Library.jsx`,
new `pages/AssetDetail.jsx`, the `/assets/:id` route, textarea support in `FormField`, note and
metadata validators, and an inline SVG favicon.

**Verified by me:** `npm run lint` green, `npm run build --workspace client` green
(285.2 kB JS, 92.7 kB gzip). Live run: API on 5050 with in-memory Mongo, Vite on 5173. Dropped a
PNG, a PDF and a TXT together; all three uploaded sequentially and turned ready without a reload.
A 273-chunk note showed Pending 102 ms after the drop, then Ready. `.exe` and a 12 MB PNG were
rejected in the browser, and `curl` got 415 and 413 when it bypassed the UI. Created a note with
inline errors first, then saved it. Edited an image's tags to `branding, blue`; they survived a
reload and matched the API. Type and tag filters, grid/list, delete (card gone, API and file 404,
stats down by one), delete with the API stopped (card restored), a failed PDF with its error and
Reprocess button, and Find similar → `/search?similar=<id>` all worked. A fresh reload logged no
console errors, only the two React Router future-flag warnings.

**Bugs found:** a pasted `release, search` became one tag with a comma because only the comma key
split it; `addTag` now splits the whole string. The hidden file input was a second tab stop; it is
now `tabIndex={-1}` and `aria-hidden`. The missing favicon caused two 404 console errors per load;
an inline SVG favicon fixed it. The PDF `<object>` was blank in this packaged Chromium even though
the blob loaded, so the viewer now has an "Open the PDF in a new tab" link. `1 chunks` became
`1 chunk`.

**Outcome:** the library is a working vault: upload, note, filter, watch, edit and delete, with
protected media and honest loading, empty and error states. Search UI is the last client step.

## Step 9 — Search UI

**Asked:** a search API module with `AbortController`, URL-held search state with a 350 ms debounce,
and a Search page with an autofocus box (`/` shortcut, Esc clears), type chips, a tag filter,
text result cards with highlighted snippets and matched-by badges, an image grid, result count and
`tookMs`, all states, the find-similar banner, a zero-asset CTA and keyboard/responsive polish.

**Produced:** `src/api/search.js`, `utils/format.js` (`formatRelative`), `components/Highlight.jsx`,
`SearchResultCard.jsx`, `ImageResultGrid.jsx`, a rewritten `pages/Search.jsx`, the `/search` route,
and a cancel pass-through in `api/client.js`.

**Verified by me:** `npm run lint` green, `npm run build --workspace client` green (300.0 kB JS,
96.7 kB gzip). Live run: in-memory Mongo on 27018, API on 5050, Vite on 5173, seeded with 34
assets. Typed and clicked through the page: URL after debounce, refresh restoring 14 results in
59 ms, image query putting `red circle logo` first, find-similar on an image (9 results) and on a
document (4 related documents), type and tag chips, Esc and the `/` shortcut, a no-match query, the
empty-vault CTA for a fresh org, a result opening `/assets/:id`, and a 360 px view. I also called
`search()` twice in one tick from the page: the first rejected with `ERR_CANCELED` and the second
resolved.

**Bugs found:** `/search` was not a route, so every find-similar link reached Not Found; the route
now exists next to the index. Opening a similar link with text in the box let the pending debounce
write `?q=` back and wipe the similar search; the pusher now runs only on a settled value. A
nonsense query returns abstract images because `MIN_CLIP_SCORE` is low for the demo shapes, which is
a step 6 threshold and is documented, not changed here. My own run hit the global 300 request /
15 min limit on thumbnails; tiles fall back to a glyph. Keyboard shortcuts could not be sent by the
automated browser (it had no window focus), so `/` and Esc were checked with synthetic keydown
events on the real handlers.

**Outcome:** the client is feature complete through search: shareable URL state, no stale answers,
order-preserving mixed results, protected thumbnails and find-similar with an honest scope.

## Step 10 — Server test completeness

**Commit:** `cdc0557ef2a94de3a5ec7bb7f88ad7705a3b7a05` (footer: Generated with Codebuff). Coverage note: 93.42% lines measured here under vitest 3; current figure is 92.04% under vitest 4 (12 Dec 2026; see docs/measurements.md).

**Asked:** audit the server suite against AGENTS.md section 11 and the step checklist (auth token
abuse, table-driven RBAC and tenant isolation, upload matrix, ingestion lifecycle, search ranking
and `q` bounds, error shape, health with db down), add v8 coverage with thresholds, fix any bug
found test-first, and make the suite deterministic and order-independent.

**Produced:** `tests/helpers/auth.js` gains `createOrgAndLogin()` and `authedRequest()`; new suites
`access`, `isolation`, `errors`, `health-down`, `upload`, `unit/errorHandler`, `unit/storageService`
and `unit/validators`; additions to `search` (q/limit/tag bounds, combined filters, similar edge
cases) and `ingestion` (zero-byte file, safe error message, stuck-processing recovery). Coverage is
`@vitest/coverage-v8` with `npm run coverage`; thresholds are 80% lines for `src/services` and
`src/middleware`, 75% overall, with `src/server.js` and `scripts/**` excluded as entry points.

**Verified by me:** `npm run lint` green, `npm run coverage --workspace server` green (249 tests,
93.42% lines overall), and `npm test --workspace server` three times in a row — identical results
each run (19 files, 249 tests, about 30 s). `GET /api/health` with mongoose disconnected answers
`200 {status:'ok', db:'down'}`, which is the documented behaviour.

**Bugs found:** none in production code. Two test bugs were found and fixed instead: the isolation
PATCH sent an empty body, so validation answered 400 before the org check could answer 404; and the
error-handler unit test compared `instanceof` across two copies of `AppError` after
`vi.resetModules()`, so a mapped AppError read as a generic 500. One earlier malformed upload test
body (two tests sharing one body) was restored by reading the file. Details and numbers are in the
Step 10 section of `docs/interview-notes.md`.

**Outcome:** the suite proves the security gates, tenant isolation, ingestion lifecycle and search
boundaries deterministically, and fails below the coverage floor. No production behaviour changed.

## Step 11 — Client tests and final hardening

**Commit:** `75c4836e05b5972a81b69f0cde47b8aea0749c60` (no generated-by footer in the commit body).

**Asked:** client tests (auth forms, route guards, UploadDropzone, Search page, `useAuthedObjectUrl`),
then a hardening pass (security, tenant isolation, large inputs, failure modes, UX at 360px,
2,000-chunk search latency, dead code/prettier), acceptance from a fresh `npm ci`, and a bug-bash table.

**Produced:** 37 client tests in `client/src/tests/` (Vitest + RTL + jsdom; API mocked at the module
boundary). A production JWT rule in `env.js` (min 32 chars in production, example placeholder
rejected). Dependency upgrades within current majors (mongoose 8, zod 4, vitest 4,
mongodb-memory-server 12, react-router-dom 6.30.x) and the unused `uuid` dependency removed.
Prettier applied; no stray `console.log` in `src` (the env bootstrap uses `console.error` on purpose).

**Verified by me:** fresh `npm ci`, then `npm test` (249 server + 37 client), `npm run lint` and
`npm run build --workspace client` all pass. Live ad-hoc API on an in-memory MongoDB: org B got 404
for org A's asset, file and thumbnail; a 300-char query returned 200; a 20,000-char note with 10 tags
returned 202 and 20,001 chars returned 400; a 10 MB file returned 202; 50 sequential note creates all
returned 202. Helmet `nosniff`/`SAMEORIGIN` present; CORS echoes only the configured client origin;
cross-tenant 404 keeps the standard `{error:{code,message}}` shape. Search over 2,000 seeded chunks
took about 30–40 ms per query (`tookMs` 30–40), so no hot-path change was made. The login page at
360px shows no horizontal overflow.

**Bugs found:** see the bug-bash table in `docs/interview-notes.md` (Step 11). Real findings: the
production JWT rule first broke the test setup (fixed by restoring `NODE_ENV` to the schema and a
32-char test secret); two server suites (access, isolation) reached real search and thus a real model
download outside `search.test.js`, which timed out after 20 s on a machine without the cache — they
now swap `searchDeps` like the search suite; and six `npm audit` advisories remain, all requiring
major upgrades (mongoose 9 for `mongodb`, react-router-dom 7, nodemon/minimatch dev-only).

## Step 12 and later — Documentation, screenshots, and doc-repair tasks

**Date basis:** commit dates in git history (all 2026-12-12). The per-step entries above were written step by step and carried no dates; dates here come from the commits that added them.

**Asked:** restructure the README and docs in the required order with flows, an ER summary and honest limitations; capture screenshots with the demo seed; then repair documentation correctness (one port story, merged design Q&A, link checker), restructure the README for a 60-second review, and audit the AI-usage claims against commits, tests and re-measured numbers.

**Produced:** top-level README with architecture diagrams, data model and limitations; `docs/architecture.md`, `docs/design-qa.md` (merged from the two interview-notes files, renamed via a temporary name); `docs/setup.md`, `docs/api.md`, `docs/testing.md`, `docs/limitations.md` (long text moved out of the README); `scripts/check-links.mjs`; CI workflow `.github/workflows/ci.yml`; 10 screenshots under `docs/screenshots/`; and this log restored with the full per-step entries. Commits: `6c6535b` (Step 12 docs), `4a053ca` and `7522187` (screenshot embeds), `3a37b8d` (I1), `800010f` (I2).

**Verified by me:** every number and credential was read from the repo or re-measured (`npm test`: 249 server + 37 client tests; `npm run coverage --workspace server`: 92.04% lines overall (12 Dec 2026); seed counts 22 documents + 2 notes + 10 images from `server/scripts/demo-data/` and `seed-demo.js`; model cache sizes measured on disk, see below). Coverage history: 93.42% lines was measured at Step 10 under vitest 3 (`cdc0557`); 92.04% is the current figure under vitest 4 (12 Dec 2026). The earlier "@vitest/coverage-v8 hoisting" fix moved the package to root devDependencies in `6c6535b` so `npm run coverage` resolves from the root vitest; coverage config and thresholds did not change.

**Bugs found:** told the opposite way round in the first draft of these notes: the Step 12 commit replaced this 336-line log with a template plus one example, while the README still pointed readers to "the full log in CODE0_LOG.md". Fixed by restoring the per-step entries above and adding this entry. Model size: the cached CLIP graphs on disk measure 595 MB in total (text graph 242 MB + vision graph 335 MB; MiniLM cache 97 MB, model file 86 MB). Any larger first-download figure in older notes describes the download before caching or quantisation was settled, not the cache on disk today; the README now states the measured cache sizes.

**Outcome:** documentation claims match the code, tests and git history. Still open by the author: 7 missing screenshots and the demo GIF/video (marked TODO in `docs/screenshots/README.md` and the README), and filling any future log entries as work happens.

---

## Blank entry — copy this

#### Activity N — `<short title>`

- **Date:** `<YYYY-MM-DD>`
- **Task:** `<what you were trying to achieve>`
- **Prompt summary (what I asked):** `<the instruction in your own words; paste the real prompt if short>`
- **What Code0 produced:** `<files changed; what the code does>`
- **What I verified myself:** `<commands run and their real results, tests run, code I read, live checks>`
- **Bugs/issues found in its output and how I fixed them:** `<real bug or "none found"; how it was caught and fixed>`
- **Final outcome:** `<files/commits; acceptance result>`
