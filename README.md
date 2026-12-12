# VaultSearch

Enterprise semantic search vault: upload documents, notes and images, then find them
with natural language. MERN stack (MongoDB, Express, React, Node.js).

See `AGENTS.md` for the full scope, architecture and API contract.

## How to run

Requirements: Node.js 20+ and a running MongoDB (or use the connection string of your own instance).

1. Install dependencies from the repo root:

   ```bash
   npm install
   ```

2. Create the server env file and set your values:

   ```bash
   cp server/.env.example server/.env
   ```

   `JWT_SECRET` must be at least 16 characters (32 in production; the example placeholder is
   rejected). `MONGODB_URI` defaults to
   `mongodb://127.0.0.1:27017/vaultsearch`.

3. Start API and client together:

   ```bash
   npm run dev
   ```

   API: http://localhost:5000/api — client: http://localhost:5173

4. Check the API:

   ```bash
   curl http://localhost:5000/api/health
   ```

### No local MongoDB or port 5000 blocked?

- macOS AirPlay Receiver listens on port 5000. Either turn it off
  (System Settings → General → AirDrop & Handoff) or set `PORT=5050` in `server/.env`
  and `VITE_API_URL=http://localhost:5050/api` in `client/.env`.
- Without MongoDB installed, run `npm run dev:memory --workspace server`. It starts an
  ephemeral MongoDB on port 27017 (matching `MONGODB_URI`) via `mongodb-memory-server`
  and then boots the API. Data is discarded when the process exits.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start server and client with concurrently |
| `npm run dev --workspace server` | Start only the API |
| `npm run dev:memory --workspace server` | Start the API with an ephemeral MongoDB |
| `npm test` | Run all workspace tests |
| `npm run coverage --workspace server` | Server tests with v8 coverage; fails below 80% lines in `src/services` and `src/middleware` (75% overall) |
| `npm run lint` | Lint server and client |
| `npm run format` | Format with Prettier |
| `node server/scripts/smoke-embeddings.js` | Manual real-model check: embeds 3 sentences and 2 images, prints dims and similarity matrices |
| `node server/scripts/seed-demo.js` | Seed a demo org with 22 documents, 2 notes and 10 images, then ingest them. Add `--queries` for 5 sample searches, `--bulk=55` for a ~1k-chunk timing check |

## Testing

`npm test` runs the server and client suites.

Server: `npm test --workspace server` runs 249 deterministic tests (about 30 s): no network, no model
downloads, embeddings replaced by fakes (`searchDeps` is swapped in every suite that reaches search),
an in-memory MongoDB per file, and isolated data per test. Tables cover every protected route (401
without a token), every admin route (403 for a member), tenant isolation for every asset and search
endpoint, upload validation, ingestion states and recovery, search ranking and `q` bounds (0, 1, 300,
301), and the error shape. `GET /api/health` is public: with the database down it still answers
`200 {status:'ok', db:'down'}` — the status field describes the process, not the database — so a
load balancer keeps sending requests while Mongo reconnects.

Client: `npm test --workspace client` runs 37 tests (Vitest + Testing Library + jsdom) in
`client/src/tests/`: Login/Register validation and server errors, ProtectedRoute/AdminRoute
redirects, UploadDropzone type/size/progress, the Search page (debounce, states, URL sync, abort,
find-similar), `useAuthedObjectUrl` create/revoke, and the API modules. The API layer is mocked at
the module boundary, so no network is needed.

Security note: `npm audit` is kept to the advisories that need a major upgrade — `mongodb` via
mongoose 8 (the fix is mongoose 9) and `react-router` 6 (the fix is react-router-dom 7). Both are
deferred major bumps, not ignored bugs; `npm audit fix` non-breaking updates are applied.

## Known limitations

- JWTs live 8 h in `localStorage` (XSS tradeoff); there is no refresh token or logout denylist.
  However, `authenticate` reloads the user on every request, so deleting a user or changing their
  role takes effect immediately.
- The rate limiter uses an in-memory store per process: limits reset on restart and are not shared
  across instances. Acceptable for this single-instance MVP; use a shared store if scaled out.
  It is skipped when `NODE_ENV=test`.
- Email is globally unique (AGENTS.md section 5), so one person cannot belong to two
  organizations with the same address.
- Disk and database are not transactional: uploads/deletes go through `assetService`, but changing
  files directly on disk leaves Mongo rows (and their search entries) behind.
- The library tag filter (`GET /assets?tag=`) matches a single tag, matching the API contract;
  multi-tag selection is a client-side concern for now.
- Note bodies are returned only by `GET /assets/:id`, org-scoped, to keep list/search payloads
  lean. Files are never exposed via storage paths.
- Embedding models download from Hugging Face on first use (measured: 97 MB for MiniLM and
  1.4 GB for the fp32 CLIP text and vision graphs) and are cached in
  `node_modules/@huggingface/transformers/.cache`. The first upload or search after a fresh
  install is slow (about 90 s for MiniLM and 5 min for CLIP on a home connection); set
  `WARM_MODELS_ON_BOOT=true` to pay that cost at boot.
- No OCR: text inside images or scanned PDFs is not searchable. A PDF with no text layer fails
  with 422 `UNPROCESSABLE` instead of being marked ready with zero chunks.
- Ingestion uses `p-queue` with concurrency 1 inside the API process. Jobs are de-duplicated in an
  in-memory set and re-queued after a restart, but two API instances would not share the queue.
  Retries use a fixed 1 s delay, not exponential backoff.
- Search compares vectors in Node with no ANN index. Loading every vector for an org is fine to
  roughly 10–20k chunks; above that, move the comparison to Atlas Vector Search (same stored
  vectors). Measured on this machine with 1,794 chunks: 62–127 ms per query.
- Fusion thresholds (`MIN_TEXT_SCORE` 0.25, `MIN_CLIP_SCORE` 0.18) are starting values tuned on
  the demo data, not a large benchmark. Scores returned by the API are RRF points, not cosine.
- The client repeats the upload allow-list and the 10 MB cap in `client/src/utils/uploadRules.js`.
  If `MAX_FILE_MB` changes on the server, update that file too; the server still enforces its own
  value, so a stale client limit can only reject a file early, never accept a bad one.
- Library polling checks the current page every 2 s while an asset is pending or processing, then
  every 5 s after a minute. It stops when nothing on the page is active, so a job on another page
  or filter is not watched until that page is opened.
- Search state lives only in the URL (`?q=&type=&tags=&similar=`). Find-similar mode hides the type
  and tag filters because the endpoint accepts a limit only.
- A nonsense query can still return images: the CLIP score for the demo's simple shapes stays above
  `MIN_CLIP_SCORE`, so ranking looks wrong for text that has no meaning. A real corpus needs its own
  threshold.
- The global limiter allows 300 requests per 15 min per IP, and every image tile fetches its
  thumbnail. A long run of searches can hit `429`; tiles then show a placeholder glyph and do not
  retry.

## Status

Step 10 of 12: tested server. The client signs in, restores the session, shows a responsive app
shell, lets admins manage team members, uploads files, writes notes, watches processing, filters
the library, edits metadata and deletes assets, and now searches documents, notes and images by
meaning with type and tag filters and find-similar. The server suite (249 tests, coverage
gates) proves the API, tenant isolation and ingestion; client tests (37) are in step 11.

The API is complete through hybrid search. Uploads answer `202` with `status: pending`; a worker
extracts text, chunks it, embeds it and marks the asset `ready` (or `failed` after three attempts).
Search combines three ranked lists — semantic text, semantic image and keywords — with Reciprocal
Rank Fusion.

| Endpoint | What it does |
| --- | --- |
| `GET /api/search?q=&type=&tags=&limit=` | Hybrid search. `tags` is a comma list; results say which lists matched (`matchedBy`) |
| `GET /api/search/similar/:assetId` | Uses the asset's own vector: CLIP for images, first text chunk for documents and notes |

### Client setup

Copy `client/.env.example` to `client/.env` and set `VITE_API_URL` to the API base URL
(for example `http://localhost:5000/api`). The token lives in `localStorage` under
`vaultsearch.token`; a `401` clears it and sends the user to `/login`.

Uploads accept PNG, JPG, WEBP, PDF, TXT and MD up to 10 MB each. Files upload one at a time with
per-file progress. Protected previews and thumbnails are fetched as blobs with the JWT and shown
through object URLs, so no upload path is ever public.

Seed a demo workspace (models must be downloaded once):

```bash
node server/scripts/seed-demo.js --queries
node server/scripts/seed-demo.js --bulk=55 --queries   # ~1,800 chunks for timing
```

Uploaded files live under `server/uploads/<orgId>/<uuid>.<ext>` and are only reachable through
`GET /api/assets/:id/file` with a valid token. There is no static route for uploads.

## Screenshots to take

Take these at 1280×900 with the demo seed loaded, then save them under `docs/screenshots/`.

1. `login.png` — `/login` as a signed-out user, showing the split layout and the sign-in card.
2. `register.png` — `/register` with the organisation, name, email and password fields.
3. `team.png` — `/team` as an admin, with the member table and the add-member form.
4. `search-home.png` — `/` after sign-in, showing the search box and the example queries.
5. `member-blocked.png` — optional: a member who opens `/team` lands back on `/`.
6. `library-grid.png` — `/library` with stats, the dropzone and a grid of ready assets.
7. `library-list.png` — the same page in list view with a type filter and a tag filter applied.
8. `upload-progress.png` — three files in the queue, one uploading with a progress bar, plus a
   rejected `.exe` and a file over 10 MB.
9. `new-note.png` — the new-note dialog with title, body and tag chips.
10. `asset-detail-image.png` — `/assets/:id` for an image: preview, edit form and status panel.
11. `asset-detail-pdf.png` — a PDF asset with the inline viewer and the "open in a new tab" link.
12. `asset-failed.png` — a failed asset with its error message and the Reprocess button.
13. `search-results.png` — `/?q=invoice payment terms`: count and `tookMs`, highlighted snippets,
    type icons and the Meaning/Keyword badges.
14. `search-images.png` — `/?q=red circular logo&type=image` with the Images chip active and the
    authenticated thumbnail grid.
15. `search-similar.png` — `/search?similar=<id>` for an image, showing the "Similar to:" banner and
    its Clear button.
16. `search-empty.png` — a query with no matches, showing the "No matches" panel.
