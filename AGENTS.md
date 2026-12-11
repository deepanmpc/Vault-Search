# AGENTS.md — VaultSearch (Enterprise Semantic Search Vault)

> READ THIS FILE COMPLETELY BEFORE WRITING ANY CODE.
> It is the single source of truth for scope, architecture, data model, API, conventions and the build order.
> If a prompt conflicts with this file, stop and ask. Never silently deviate.

---
UI template https://bookmark-library.freebuff.site/
## 1. Mission

**VaultSearch** is a MERN web app where a company's team uploads documents, notes and images into a shared
workspace ("vault") and finds anything later using **natural language** — including **images found by describing them**
("whiteboard sketch of the payment flow", "red logo on a laptop").

**Problem it solves:** enterprise knowledge is scattered (PDFs, notes, screenshots, design images). Filename/keyword search
fails when people don't remember exact words. Semantic search (embeddings) finds by meaning.

**Origin of the idea:** a simplified, Node-native re-implementation of the author's "Search Wizard" (embedding-based
multi-modal file search). It is NOT a port of the Python code. Everything runs in Node.js.

### Evaluation context (this is an internship assessment — design decisions must serve it)
- Stack is mandatory: **MongoDB, Express.js, React.js, Node.js**. No Python services.
- Judged on: implementation, code quality, problem solving, AI-tool usage (Code0), functionality + tests, GitHub docs,
  and **the author's ability to explain every component**. So: simple, readable, well-commented code beats clever code.
- Anything you add must be explainable by a junior engineer in 2 minutes. Prefer fewer, well-built features.

---

## 2. Scope

### MVP (must ship)
1. Register creates an **organization** + first **admin**; admin adds members; login with JWT.
2. Upload **documents** (PDF, TXT, MD), **images** (PNG, JPG, WEBP) and create **notes**; tags + description.
3. Background **ingestion**: extract text → chunk → embed → store. Status: `pending → processing → ready | failed`.
4. **Hybrid search** (semantic text + semantic image + keyword) fused with Reciprocal Rank Fusion; filters by type/tags.
5. **Image search by text** (CLIP) and **"Find similar"** for any asset.
6. Library view (list, filter, view, edit metadata, delete, reprocess failed), asset detail with preview.
7. Validation + centralized error handling on every endpoint; org-level data isolation.
8. Automated tests for main workflows; README with limitations.

### Stretch (only after MVP is green and tested)
- Search by uploading an image (`POST /api/search/by-image`).
- Dashboard stats cards. Dark mode. Docker Compose. Deployment.

### Explicitly OUT of scope (do not build)
OCR, video/audio, OAuth/SSO, email invites, billing, real-time sockets, per-document ACLs, Redis/BullMQ, Python,
LLM answer generation / RAG chat, external vector DBs.

---

## 3. Tech stack (pin to these majors)

| Layer | Choice | Notes |
|---|---|---|
| Runtime | Node.js 20+ (ESM, `"type": "module"`) | plain JavaScript + JSDoc, no TypeScript |
| API | Express 4 | helmet, cors, express-rate-limit, morgan |
| DB | MongoDB 7 + Mongoose 8 | local or Atlas; **must work on plain local Mongo** |
| Validation | zod | one schema per route body/query |
| Auth | bcryptjs + jsonwebtoken | JWT in `Authorization: Bearer` |
| Uploads | multer (disk storage) | MIME + size validation |
| Extraction | pdf-parse (PDF), fs (txt/md) | |
| Images | sharp | thumbnails 320px |
| Embeddings | `@huggingface/transformers` (Transformers.js) running locally | no API keys needed |
| Text model | `Xenova/all-MiniLM-L6-v2` → 384-d | verify exact API for the installed version |
| Image/Text-to-image model | `Xenova/clip-vit-base-patch32` → 512-d | CLIP text encoder + CLIP vision encoder |
| Queue | `p-queue` (in-process, concurrency 1) | |
| Frontend | React 18 + Vite + React Router 6 + Axios | Tailwind CSS v3 for styling |
| Tests | Vitest + Supertest + mongodb-memory-server (server); Vitest + React Testing Library (client) | embedding service is **mocked** in tests |
| Lint/format | ESLint + Prettier | one config at repo root |

If a package API differs from what you remember, **read the installed package's docs/types in node_modules** rather than guessing.

---

## 4. Architecture

```
┌──────────────────────────── React (Vite) ────────────────────────────┐
│ Login/Register · Search · Library · AssetDetail · Team(admin)        │
│ AuthContext → axios instance (attaches JWT, handles 401)             │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ REST /api/*  (JSON, multipart)
┌───────────────────────────────▼──────────────────────────────────────┐
│ Express app                                                          │
│ middleware: helmet · cors · rate-limit · auth · requireRole ·        │
│             validate(zod) · upload(multer) · errorHandler            │
│ routes → controllers (thin) → services (business logic)              │
│                                                                      │
│ services/                                                            │
│   authService  assetService  storageService  extractionService       │
│   chunkingService  embeddingService  ingestionQueue  searchService   │
└──────────────┬─────────────────────────────┬─────────────────────────┘
               │ Mongoose                    │ disk (server/uploads/<orgId>/…)
        ┌──────▼──────────────┐       ┌──────▼──────────┐
        │ MongoDB             │       │ files+thumbnails│
        │ users, organizations│       └─────────────────┘
        │ assets, embeddings  │
        └─────────────────────┘
```

### 4.1 Ingestion flow (async)
```
POST /api/assets/upload
  → multer saves file → create Asset{status:pending} → respond 202 immediately
  → ingestionQueue.add(assetId)
       status = processing
       if image:  sharp thumbnail
                  CLIP image embedding  → Embedding{modality:'image', dim:512}
                  MiniLM embedding of "title + description + tags" → Embedding{modality:'text'} (so text/keyword search also finds it)
       if document: extract text → chunk (800 chars, 100 overlap) → MiniLM embed each chunk → Embedding{modality:'text', chunkIndex}
       if note:   chunk note content (+title) the same way
       status = ready (chunkCount saved)   — on error: attempts++, retry up to 2, then status=failed + errorMessage
server start → requeue any asset left in pending/processing
```

### 4.2 Search flow
```
GET /api/search?q=...&type=&tags=&limit=
 1. validate; orgId comes ONLY from the JWT (never from the request)
 2. qText = MiniLM(q)  (384-d)        qClip = CLIP_text(q)  (512-d)
 3. Load org's text embeddings (modality=text) and image embeddings (modality=image) [filtered by type/tags via asset ids]
 4. Cosine similarity (vectors are L2-normalised → dot product). Take top K per list.
      list A: semantic-text   (threshold MIN_TEXT_SCORE)
      list B: semantic-image  (threshold MIN_CLIP_SCORE)
      list C: keyword         (Mongo $text on embeddings.text, org-scoped)
 5. Reciprocal Rank Fusion:  score(asset) = Σ 1 / (RRF_K + rank_in_list)   (RRF_K = 60)
    group by asset (keep best chunk as the snippet), sort desc, slice(limit)
 6. Return results with matchedBy: ['semantic-text','semantic-image','keyword']
```
Why RRF: the lists have incomparable score scales (MiniLM vs CLIP vs textScore). Rank-based fusion avoids calibrating them.
Why in-Node cosine: keeps plain MongoDB working; fine up to ~10–20k vectors/org. Documented limitation; upgrade path = Atlas Vector Search.

Constants live in `server/src/config/searchConfig.js`:
`TEXT_TOP_K=50, IMAGE_TOP_K=50, KEYWORD_TOP_K=50, RRF_K=60, MIN_TEXT_SCORE=0.25, MIN_CLIP_SCORE=0.18, DEFAULT_LIMIT=20, MAX_LIMIT=50`
(thresholds are starting values — tune with real sample data and note the result in README).

---

## 5. Data model (Mongoose)

All collections have `timestamps: true`. Every tenant-owned document has `orgId` (ObjectId, indexed).

### Organization
| field | type | notes |
|---|---|---|
| name | String, required, 2–80 | |

### User
| field | type | notes |
|---|---|---|
| orgId | ObjectId → Organization | required, indexed |
| name | String required 2–60 | |
| email | String required, lowercase, **unique** | |
| passwordHash | String required, `select:false` | bcrypt, 10 rounds |
| role | `'admin' \| 'member'` | default member |

### Asset
| field | type | notes |
|---|---|---|
| orgId, ownerId | ObjectId | required |
| type | `'document' \| 'image' \| 'note'` | |
| title | String required 1–150 | defaults to original filename |
| description | String ≤ 1000 | optional |
| tags | [String] | lowercase, trimmed, unique, max 10, each ≤ 30 |
| originalName, mimeType, sizeBytes | | for uploads |
| storagePath, thumbnailPath | String | relative to UPLOAD_DIR; **never exposed in API responses** |
| noteContent | String ≤ 20000 | notes only |
| status | `'pending'\|'processing'\|'ready'\|'failed'` | default pending |
| errorMessage | String | |
| attempts | Number | default 0 |
| chunkCount | Number | default 0 |

Indexes: `{orgId:1, createdAt:-1}`, `{orgId:1, type:1}`, `{orgId:1, tags:1}`, `{orgId:1, status:1}`.

### Embedding
| field | type | notes |
|---|---|---|
| orgId, assetId | ObjectId | required, indexed |
| modality | `'text' \| 'image'` | |
| model | String | e.g. `Xenova/all-MiniLM-L6-v2` |
| dim | Number | 384 or 512 |
| chunkIndex | Number | 0 for images |
| text | String | chunk text (text modality only) |
| vector | [Number] | L2-normalised |

Indexes: `{orgId:1, modality:1}`, `{assetId:1}`, text index on `{text:'text'}`.
Deleting an asset deletes its embeddings and files (use a service function, not scattered code).

---

## 6. REST API contract

Base `/api`. All routes except `/auth/register`, `/auth/login`, `/health` require `Authorization: Bearer <jwt>`.
JWT payload: `{ sub: userId, orgId, role }`, expires `JWT_EXPIRES_IN` (default `8h`).

### Error format (every error, always)
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Human readable", "details": [ { "path": "email", "message": "Invalid email" } ] } }
```
Codes → HTTP: `VALIDATION_ERROR` 400 · `UNAUTHORIZED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `CONFLICT` 409 ·
`PAYLOAD_TOO_LARGE` 413 · `UNSUPPORTED_MEDIA_TYPE` 415 · `RATE_LIMITED` 429 · `INTERNAL_ERROR` 500 (no stack leak in production).

### Endpoints
| Method & path | Auth | Body / query | Success |
|---|---|---|---|
| POST `/auth/register` | public | `{orgName,name,email,password}` (password ≥ 8, letter+digit) | 201 `{token,user,organization}` |
| POST `/auth/login` | public | `{email,password}` | 200 `{token,user}` (same error for wrong email/password) |
| GET `/auth/me` | any | – | 200 `{user,organization}` |
| GET `/team` | admin | – | 200 `{items:[user]}` |
| POST `/team` | admin | `{name,email,password,role?}` | 201 `{user}` |
| DELETE `/team/:userId` | admin | – | 204 (cannot delete self or last admin) |
| POST `/assets/upload` | any | multipart: `file`, `title?`, `description?`, `tags?` (comma string) | 202 `{asset}` |
| POST `/assets/note` | any | `{title,content,tags?}` | 202 `{asset}` |
| GET `/assets` | any | `type,status,tag,page=1,limit=20` | 200 `{items,total,page,limit}` |
| GET `/assets/:id` | any | – | 200 `{asset}` |
| GET `/assets/:id/file` | any | – | file stream (auth'd, org-checked) |
| GET `/assets/:id/thumbnail` | any | – | image stream |
| PATCH `/assets/:id` | owner/admin | `{title?,description?,tags?}` | 200 `{asset}` (re-embeds metadata for images) |
| DELETE `/assets/:id` | owner/admin | – | 204 |
| POST `/assets/:id/reprocess` | owner/admin | – | 202 `{asset}` (only if failed) |
| GET `/search` | any | `q (1–300), type?, tags?, limit?` | 200 `{query,tookMs,total,results:[…]}` |
| GET `/search/similar/:assetId` | any | `limit?` | 200 `{results}` |
| POST `/search/by-image` *(stretch)* | any | multipart `file` | 200 `{results}` |
| GET `/stats` | any | – | 200 `{byType,byStatus,total}` |
| GET `/health` | public | – | 200 `{status,db,models:{text,clip}}` |

Search result item:
```json
{ "assetId":"…","type":"image","title":"…","tags":["…"],"snippet":"…","score":0.0328,
  "matchedBy":["semantic-image","keyword"],"thumbnailUrl":"/api/assets/<id>/thumbnail","createdAt":"…" }
```

---

## 7. Security & validation rules (non-negotiable)
- **Tenant isolation:** every DB query on tenant data includes `orgId` taken from the JWT. Accessing another org's id → `404` (not 403).
- Passwords: bcrypt; never returned; `passwordHash` has `select:false`.
- Upload: allow-list MIME **and** check extension; `MAX_FILE_MB` (default 10); randomised stored filenames (uuid); never trust `originalname` for paths.
- Files are served only through authenticated endpoints (no `express.static` on uploads).
- Rate limit: `/auth/*` 20 req / 15 min / IP; global 300 req / 15 min.
- helmet on; CORS only for `CLIENT_ORIGIN`; JSON body limit 1 MB.
- Validate **all** inputs with zod (body, params as ObjectId, query). Sanitize tags.
- Never log passwords/tokens. Use `AppError` for expected errors; unexpected errors → 500 with generic message.

---

## 8. Environment variables

`server/.env.example`
```
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/vaultsearch
JWT_SECRET=change-me-to-a-long-random-string
JWT_EXPIRES_IN=8h
CLIENT_ORIGIN=http://localhost:5173
UPLOAD_DIR=./uploads
MAX_FILE_MB=10
WARM_MODELS_ON_BOOT=false
```
`client/.env.example`: `VITE_API_URL=http://localhost:5000/api`
`config/env.js` validates env with zod at startup and fails fast with a clear message.

---

## 9. Repository layout

```
vaultsearch/
├─ AGENTS.md · README.md · CODE0_LOG.md · .gitignore · .prettierrc · eslint.config.js
├─ package.json                    # npm workspaces: server, client; scripts: dev, test, lint
├─ docs/ architecture.md · screenshots/
├─ server/
│  ├─ package.json · .env.example · uploads/ (gitignored, keep .gitkeep)
│  ├─ src/
│  │  ├─ app.js                    # builds express app, NO listen() (tests import this)
│  │  ├─ server.js                 # connect DB, requeue unfinished assets, listen
│  │  ├─ config/    env.js · db.js · searchConfig.js
│  │  ├─ models/    Organization.js · User.js · Asset.js · Embedding.js
│  │  ├─ middleware/ auth.js · requireRole.js · validate.js · upload.js · errorHandler.js · notFound.js
│  │  ├─ routes/    index.js · auth.routes.js · team.routes.js · asset.routes.js · search.routes.js · meta.routes.js
│  │  ├─ controllers/ (thin: parse → call service → respond)
│  │  ├─ services/  authService · assetService · storageService · extractionService · chunkingService
│  │  │             embeddingService · ingestionQueue · searchService · similarity.js
│  │  ├─ validators/ auth.schemas.js · asset.schemas.js · search.schemas.js · common.js
│  │  └─ utils/     AppError.js · asyncHandler.js · logger.js
│  └─ tests/ unit/ · integration/ · helpers/ (db, auth, fakeEmbedding) · fixtures/ (sample.pdf, sample.txt, tiny.png)
└─ client/
   ├─ package.json · index.html · vite.config.js · tailwind.config.js · postcss.config.js · .env.example
   └─ src/ main.jsx · App.jsx · api/ (client.js, auth.js, assets.js, search.js) · context/AuthContext.jsx
      · components/ (Layout, ProtectedRoute, SearchBar, ResultCard, ImageGrid, UploadDropzone, StatusBadge, TagInput, ConfirmDialog, Toast, Spinner, EmptyState)
      · pages/ (Login, Register, Search, Library, AssetDetail, Team, NotFound) · hooks/ (useDebounce, usePollAsset) · tests/
```

---

## 10. Coding conventions
- ESM imports with explicit `.js` extensions on the server. `async/await` only. No `var`. No default-exporting anonymous functions.
- Controllers contain **no** business logic. Services contain **no** `req/res`.
- Wrap async handlers with `asyncHandler`. Throw `new AppError(code, status, message, details?)`.
- Every file starts with a 1–3 line comment: what it is and why it exists. Non-obvious lines get a **why** comment (not a what comment).
- Functions ≤ ~40 lines. Name things by domain (`ingestAsset`, `fuseRankedLists`), not `handleData`.
- No dead code, no commented-out code, no `console.log` (use `logger`).
- Client: function components + hooks; API calls only inside `src/api/*`; no fetch logic inside components; every list has loading, empty and error states.
- Commits: Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `refactor:`), one commit per prompt step at minimum.

## 11. Testing strategy
- **Server:** Vitest + Supertest against `app` with `mongodb-memory-server`. `embeddingService` is replaced with a deterministic fake
  (hash of text → fixed-length normalised vector; image → vector from file bytes) so tests are fast and need no model download.
- Must cover: register/login/me, tenant isolation, RBAC (member cannot hit `/team`), upload validation (type/size), note creation,
  ingestion state transitions (pending→ready, failure→failed), delete cascades (embeddings + files), search ranking (fusion unit test with known lists),
  validation errors shape, `/health`.
- **Unit:** `chunkingService`, `similarity` (cosine), `fuseRankedLists` (RRF), `validators`.
- **Client:** Vitest + RTL for Login form validation, ProtectedRoute redirect, Search page (loading/empty/results), UploadDropzone rejects bad files.
- Real-model smoke test is a **manual** script `server/scripts/smoke-search.js` (not part of CI) documented in README.

## 12. Definition of Done (applies to every step)
1. Code runs; `npm run lint` and `npm test` pass.
2. Acceptance criteria in the step prompt are met and demonstrated with the listed verification commands.
3. No TODOs left without an entry in the "Known limitations" list.
4. You end your reply with the **Step Report** (see PROMPTS.md): files changed, how to verify, decisions made, risks, and a 5-line "explain it to the author" summary.
5. One Conventional Commit is made.

## 13. Known limitations to document in README (keep this list honest)
- In-Node brute-force cosine search (no ANN index) — fine for ~10–20k vectors per org; upgrade path: MongoDB Atlas Vector Search.
- Local disk storage — upgrade path: S3-compatible object storage.
- In-process queue — jobs are re-queued on restart but there is no distributed worker.
- No OCR: text inside images/scanned PDFs is not searchable; CLIP matches visual concepts only.
- First search/upload after boot is slower due to model load (set `WARM_MODELS_ON_BOOT=true`).
- JWT stored in `localStorage` (XSS tradeoff); no refresh tokens.
- Similarity thresholds are heuristic and tuned on a small sample.

## 14. Build order (12 steps) and 72-hour budget

| # | Step | Depends on | Budget |
|---|---|---|---|
| 1 | Bootstrap monorepo + Express foundation | – | 3h |
| 2 | Auth, organizations, RBAC, team | 1 | 4h |
| 3 | Assets: upload, notes, CRUD, storage | 2 | 5h |
| 4 | Extraction, chunking, embedding services | 3 | 6h |
| 5 | Ingestion queue and status lifecycle | 4 | 4h |
| 6 | Search API (hybrid + RRF + similar) | 5 | 6h |
| 7 | Frontend foundation (routing, auth, layout) | 2 | 4h |
| 8 | Frontend: Library, upload, detail | 3, 7 | 6h |
| 9 | Frontend: Search UI | 6, 7 | 5h |
| 10 | Backend tests | 6 | 5h |
| 11 | Frontend tests + hardening/bug bash | 9, 10 | 5h |
| 12 | Docs, CODE0_LOG, screenshots, submission | all | 4h |

Total ≈ 57h of effort inside the 72h window → keep ~15h buffer. Do not start stretch goals before step 11 is done.

## 15. AI-tool (Code0) usage rules for this repo
- Use Code0 for implementation work in each step and keep notes **as you go** in `CODE0_LOG.md`
  (what you asked, what it produced, what you verified yourself, final outcome). Log only what really happened.
- Never accept code you cannot explain. If a generated block is unclear, ask for a simpler version or rewrite it by hand.
- Always run the code and the tests yourself; record at least one real bug found and fixed.
