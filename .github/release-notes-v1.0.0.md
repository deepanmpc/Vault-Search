## VaultSearch v1.0.0

Semantic search for a team vault. Find documents, notes and images
by meaning, not by filename. Everything runs in Node.js. No API
keys and no external vector database are needed.

### Highlights

- **Search by meaning.** Text uses the local MiniLM model.
  Images use the local CLIP model, so you can find an image from
  a description, such as "red circular logo".
- **Hybrid ranking.** Three ranked lists (text meaning, image
  meaning, keywords) are fused with Reciprocal Rank Fusion.
  Filters by type and tags. Find similar for any asset.
- **Team vaults.** Register creates an organization and its
  first admin. Each organization sees only its own data.
- **Background ingestion.** Uploads answer at once. Extraction,
  chunking and embedding run in a queue. The Library page
  updates itself.
- **Tested.** 249 server tests and 37 client tests. Coverage
  gates fail the run below 80% lines in services and middleware
  (92.04% lines overall, measured 12 Dec 2026; 93.42% was the Step 10 figure
  under vitest 3). Tests run offline with fake embeddings.
- **One error shape.** Every endpoint returns the same error
  format: `{error:{code,message,details}}`.

### How to run

You need Node.js 20+ and npm.

```bash
git clone https://github.com/deepanmpc/Vault-Search.git
cd Vault-Search
npm install
cp server/.env.example server/.env
cp client/.env.example client/.env
```

Set a real `JWT_SECRET` in `server/.env`. The example value is
rejected on purpose. Then start the API and the client:

```bash
# Terminal 1 — API on an in-memory MongoDB (no local MongoDB needed)
npm run dev:memory --workspace server

# Terminal 2 — client
npm run dev --workspace client
```

Open http://localhost:5173. Seed demo data (22 documents,
2 notes, 10 images; password `Demo1234`):

```bash
node server/scripts/seed-demo.js --queries
```

On first use the models download once (fp32 cache 667 MB
measured; `MODEL_DTYPE=q8` about 180 MB). See the README and `docs/setup.md` for the
full setup, including the normal path with a local MongoDB.

### Known limitations

- In-Node brute-force cosine search (no ANN index). Fine for
  about 10–20k vectors per organization. Upgrade path: Atlas
  Vector Search.
- Local disk storage. Upgrade path: S3-compatible storage.
- In-process queue. Unfinished assets re-run on boot, but two
  API instances do not share the queue.
- No OCR. Text in images or scanned PDFs is not searchable.
  A PDF with no text layer fails with 422.
- First use is slow. Set `WARM_MODELS_ON_BOOT=true` to load
  models at boot instead of on first upload or search.
- JWT in `localStorage` (XSS tradeoff). No refresh tokens.

Full list: `docs/limitations.md`. Full change history:
`CHANGELOG.md`.
