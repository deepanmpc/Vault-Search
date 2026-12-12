# Setup and running

Prerequisites:

- **Node.js 20+** and npm.
- **MongoDB:** a local MongoDB 7, an Atlas connection string, or none — `npm run dev:memory --workspace server` starts an ephemeral MongoDB via `mongodb-memory-server` (data is discarded on exit).

First-run model download: the embedding models download from Hugging Face on first use and are cached in `node_modules/@huggingface/transformers/.cache`. Measured on disk here (December 2026, fresh caches): fp32 = 699.1 MB total (MiniLM model 90.4 MB, CLIP text graph 254.1 MB, CLIP vision graph 351.7 MB, rest tokenizer/config files); q8 (`MODEL_DTYPE=q8`) = 179.5 MB total. Cold load including download measured 34 s (MiniLM) + 134 s (CLIP) for fp32 vs 10 s + 35 s for q8; your connection decides the real wait. `/api/health` shows `models: {text, clip}` progress (`not_loaded → loading → ready`). Set `WARM_MODELS_ON_BOOT=true` to pay this cost at boot instead of on the first upload or search. Full measured table and quality comparison: [docs/model-benchmarks.md](model-benchmarks.md).

Install and configure:

```bash
npm install
npm run setup
```

`npm run setup` creates `server/.env` and `client/.env` from the examples
if they are missing and generates a random `JWT_SECRET` for the server.
It never overwrites a file that already exists. Measured sizes, coverage
and search latency: [docs/measurements.md](measurements.md).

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
| `MODEL_DTYPE` | no | Unset = library default (fp32). `q8` = quantized lite download (180 MB measured, top-1 quality unchanged on seeded queries). `fp32`/`fp16`/`q4` also accepted. Switching dtype on a live vault needs asset reprocessing |

`client/.env` needs `VITE_API_URL` (API base URL, e.g. `http://localhost:5000/api`). If `MAX_FILE_MB` changes on the server, update the matching client cap in `client/src/utils/uploadRules.js` too; the server always enforces its own value.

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
