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

   `JWT_SECRET` must be at least 16 characters. `MONGODB_URI` defaults to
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
| `npm run lint` | Lint server and client |
| `npm run format` | Format with Prettier |
| `node server/scripts/smoke-embeddings.js` | Manual real-model check: embeds 3 sentences and 2 images, prints dims and similarity matrices |
| `node server/scripts/seed-demo.js` | Seed a demo org with 22 documents, 2 notes and 10 images, then ingest them. Add `--queries` for 5 sample searches, `--bulk=55` for a ~1k-chunk timing check |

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

## Status

Step 6 of 12: hybrid search and find-similar. The frontend follows.

Uploads answer `202` with `status: pending`. A worker extracts text, chunks it, embeds it and marks
the asset `ready` (or `failed` after three attempts). Search combines three ranked lists —
semantic text, semantic image and keywords — with Reciprocal Rank Fusion.

| Endpoint | What it does |
| --- | --- |
| `GET /api/search?q=&type=&tags=&limit=` | Hybrid search. `tags` is a comma list; results say which lists matched (`matchedBy`) |
| `GET /api/search/similar/:assetId` | Uses the asset's own vector: CLIP for images, first text chunk for documents and notes |

Seed a demo workspace (models must be downloaded once):

```bash
node server/scripts/seed-demo.js --queries
node server/scripts/seed-demo.js --bulk=55 --queries   # ~1,800 chunks for timing
```

Uploaded files live under `server/uploads/<orgId>/<uuid>.<ext>` and are only reachable through
`GET /api/assets/:id/file` with a valid token. There is no static route for uploads.
