# Docker

Run the whole app with Docker. You need Docker with the Compose plugin.

- Client: `http://localhost:5173`
- API: `http://localhost:5000/api`

## Quick start

```bash
cp .env.docker.example .env.docker
# Set a real JWT_SECRET in .env.docker (see below).
docker compose up --build
```

The placeholder secret in `.env.docker.example` fails validation on purpose.
The server will not start with it. Generate a real one:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# or
openssl rand -hex 32
```

Then register a workspace in the browser, upload a file, and search.

## Services

| Service | Image / build | Port on your machine | Notes |
| --- | --- | --- | --- |
| `mongo` | `mongo:7` | inside Docker only | Data in the `mongo-data` volume. Healthcheck uses `mongosh ping`. |
| `server` | `server/Dockerfile` | `5000` | Depends on healthy Mongo. Env comes from `.env.docker`. Volumes: `uploads`, `model-cache`. |
| `client` | `client/Dockerfile` | `5173` | Vite build served by nginx with SPA fallback to `index.html`. |

Volumes: `mongo-data`, `uploads`, `model-cache`. They survive
`docker compose down`. Remove them with `docker compose down -v`
(this deletes the database and all uploads).

## The model cache, and the size trade-off

Transformers.js v4 has **no** `TRANSFORMERS_CACHE` or `HF_HOME` environment
variable. The documented way to choose the cache folder is to set
`env.cacheDir` in code before the first model load
([library docs](https://huggingface.co/docs/transformers.js/api/env)).

VaultSearch does not change its app code for Docker, so three facts hold:

1. Without `PREFETCH_MODELS`, the running server downloads both models on
   first use (first upload or search) into the default cache inside
   `node_modules/@huggingface/transformers/.cache`. The image creates that
   folder writable for the non-root user. It is a container layer, not the
   `model-cache` volume, so a recreated container downloads them again.
   The first request is slow — measured locally, about 691 MB takes minutes
   on a normal connection. `/api/health` shows `models` progress
   (`not_loaded → loading → ready`).
2. With `PREFETCH_MODELS=true` at build time, a build stage downloads both
   models into the cache and the runtime stage copies them in. The image
   grows by about 690 MB, but the first request is fast and works offline.
   Build it with:

   ```bash
   docker compose build --build-arg PREFETCH_MODELS=true server
   ```

   Or prefetch on your machine, without a rebuild:

   ```bash
   npm run models:download --workspace server
   ```

   This downloads the same two models the app loads, with a progress log.
   In Docker it writes to `MODEL_CACHE_DIR` (`/app/model-cache`) when set.

So: default = small image, slow first request, re-download after recreate.
`PREFETCH_MODELS=true` = image about 690 MB bigger, fast first request.

## Ports and CORS

The client image bakes `VITE_API_URL=http://localhost:5000/api` at build time.
The browser runs on your machine, not inside Docker, so `localhost` is correct
here. `CLIENT_ORIGIN=http://localhost:5173` in `.env.docker` matches it.
If you serve the client from another host, rebuild the client with that
host's API URL and set `CLIENT_ORIGIN` to the client origin.

## Alpine, and why the server uses Debian slim

`server/Dockerfile` uses `node:20-slim` (Debian, glibc), not Alpine.
ONNX Runtime Node ships glibc binaries only. On Alpine (musl) it fails to
load with `Error loading shared library ld-linux-x86-64.so.2`. This is a
known Transformers.js issue; the fix in that issue was to use `node:slim`.
Sharp 0.35 ships prebuilt glibc/musl binaries, but ONNX Runtime decides it.

## Healthcheck

The server image has a `HEALTHCHECK` that calls `/api/health`.
`/api/health` returns `200` even when Mongo is briefly down, so Docker
reports healthy while the database reconnects. Compose still waits for
Mongo to be healthy before it starts the server.

## Troubleshooting

- **`JWT_SECRET must not be the example placeholder`** — you copied the
  example file and did not set a real secret. Generate one (see above) and
  put it in `.env.docker`.
- **First search or upload takes minutes** — the models are downloading.
  This happens once per container. Prefetch them if you rebuild often.
- **`RATE_LIMITED` (429)** — the API allows 300 requests per 15 minutes.
  Wait, or restart the server service (`docker compose restart server`).
  Restarting does not clear the model download if the default cache was used.
- **Register an existing email** — a previous run left data in `mongo-data`.
  Use a new email, or `docker compose down -v` and start again.
- **Port already in use** — something else uses 5000 or 5173 on your machine
  (on macOS, AirPlay uses 5000). Stop it, or change the host side of the
  port mapping in `docker-compose.yml` (and `VITE_API_URL` / `CLIENT_ORIGIN`).
- **Client loads but API calls fail** — check `VITE_API_URL` was set at build
  time (`docker compose build --build-arg VITE_API_URL=... client` is not how
  Compose passes it; the value is in `docker-compose.yml`). Rebuild the client
  after you change it. Vite bakes the value into the static files.
- **Images build but the server exits at once** — read `docker compose logs server`.
  Validation errors list every bad variable. Missing `MONGODB_URI` or a short
  `JWT_SECRET` are the usual causes.

## Measured on this machine (December 2026)

Reported honestly from a real local run; your numbers will differ.

- Image sizes: see the I6 report. The server image is reported with and
  without prefetched models.
- First start: `docker compose up --build` from a cold cache takes minutes,
  mostly model download on first use, not container start. Container start
  itself is seconds.
- Flow tested: register → upload a PDF → search "invoice payment terms"
  and "red circular logo". See the task report for exact results.
