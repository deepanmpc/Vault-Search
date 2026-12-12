# VaultSearch — architecture

How the system fits together, in diagrams and in words. If you can say the "Search in two minutes" section out loud, you can present this project.

## System map

```mermaid
flowchart LR
    subgraph Client["React client (Vite)"]
        Pages["Login · Register · Search · Library · AssetDetail · Team"]
        Ctx["AuthContext → axios (JWT, 401 handling)"]
        Pages --- Ctx
    end
    subgraph API["Express API"]
        MW["helmet · cors · rate-limit · auth · requireRole · validate(zod) · upload(multer) · errorHandler"]
        Routes["routes → thin controllers → services"]
        MW --- Routes
    end
    Client -- "REST /api/* (JSON, multipart)" --> API
    API -- "Mongoose" --> DB[("MongoDB: organizations, users, assets, embeddings")]
    API -- "disk" --> FS[("server/uploads/orgId/uuid.ext + thumbnails")]
    API -- "local models" --> Models["MiniLM 384-d · CLIP 512-d (Transformers.js)"]
```

## Ingestion flow

The upload answers immediately; all heavy work happens in the background queue.

```mermaid
sequenceDiagram
    participant U as User
    participant A as API
    participant Q as Ingestion queue
    participant E as Embedding models
    participant D as MongoDB
    U->>A: POST /assets/upload (multipart) or POST /assets/note
    A->>A: auth → MIME+extension+size check → random stored name
    A->>D: create Asset{status: pending}
    A-->>U: 202 {asset}
    A->>Q: enqueue(assetId) with dedupe key
    Q->>D: Asset{status: processing}
    alt document or note
        Q->>Q: extract text (pdf-parse / fs) → chunk 800 chars, 100 overlap
        Q->>E: MiniLM embed each chunk
        Q->>D: Embedding{modality: text, chunkIndex, text, vector[384]}
    else image
        Q->>Q: sharp thumbnail 320px webp (EXIF rotate, flatten alpha)
        Q->>E: CLIP vision embed image
        Q->>D: Embedding{modality: image, vector[512]}
        Q->>E: MiniLM embed "title + description + tags"
        Q->>D: Embedding{modality: text, vector[384]}
    end
    Q->>D: Asset{status: ready, chunkCount}
    Note over Q,D: on error: attempts++ → retry (3 tries) → status failed + safe errorMessage
    Note over Q,D: on boot: requeueUnfinished() re-queues pending/processing assets
```

## Search flow

```mermaid
sequenceDiagram
    participant U as User
    participant A as API / searchService
    participant E as Embedding models
    participant D as MongoDB
    U->>A: GET /api/search?q=invoice payment terms&type=&tags=
    A->>A: orgId comes from the JWT, never from the request
    A->>E: qText = MiniLM(q), qClip = CLIP text(q)
    A->>D: load org text vectors, org image vectors (asset-filtered), $text keyword hits
    A->>A: cosine top-K per list → thresholds → RRF fusion → group by asset (best chunk = snippet)
    A-->>U: {query, tookMs, total, results[] with matchedBy}
    U->>A: GET /api/search/similar/:assetId
    A->>E: use the asset's own vector (CLIP image, or first text chunk)
    A-->>U: ranked neighbours from the same org
```

## Data model (ER)

```mermaid
erDiagram
    Organization ||--o{ User : has
    Organization ||--o{ Asset : owns
    Organization ||--o{ Embedding : scopes
    User ||--o{ Asset : uploads
    Asset ||--o{ Embedding : "has vectors"

    Organization {
        ObjectId _id
        string name
        date createdAt
        date updatedAt
    }
    User {
        ObjectId _id
        ObjectId orgId FK
        string name
        string email UK "lowercase, unique"
        string passwordHash "select:false, never returned"
        string role "admin | member"
        date createdAt
        date updatedAt
    }
    Asset {
        ObjectId _id
        ObjectId orgId FK
        ObjectId ownerId FK
        string type "document | image | note"
        string title
        string description "optional, max 1000"
        string[] tags "lowercase, unique, max 10"
        string originalName
        string mimeType
        number sizeBytes
        string storagePath "relative, never exposed"
        string thumbnailPath "relative, never exposed"
        string noteContent "notes only, max 20000"
        string status "pending | processing | ready | failed"
        string errorMessage
        number attempts
        number chunkCount
        date createdAt
        date updatedAt
    }
    Embedding {
        ObjectId _id
        ObjectId orgId FK
        ObjectId assetId FK
        string modality "text | image"
        string model
        number dim "384 | 512"
        number chunkIndex "0 for images"
        string text "chunk text, text modality only"
        number[] vector "L2-normalised"
        date createdAt
        date updatedAt
    }
```

Indexes: Asset `{orgId, createdAt}`, `{orgId, type}`, `{orgId, tags}`, `{orgId, status}`; Embedding `{orgId, modality}`, `{assetId}`, plus a text index on `text` for the keyword list. Deleting an asset deletes its embeddings and files in one service function (`assetService.remove`).

## How search works (say it in two minutes)

1. **Turn words and pictures into numbers.** Two local models convert text and images into lists of numbers called vectors. MiniLM makes a 384-number vector for text; CLIP makes a 512-number vector for both images and text, so a sentence and a picture can be compared. Similar meanings get similar vectors.
2. **Store one vector per chunk.** A document is cut into pieces of about 800 characters with a small overlap between pieces. Each piece gets its own vector. An image gets one CLIP vector, plus one MiniLM vector built from its title, description and tags — so text search can also find it.
3. **Ask for three ranked lists, not one score.** The question is embedded with both models. The server compares it with every stored vector of the user's organization and keeps the best matches from each list: (a) meaning of text, (b) meaning of images, (c) keyword match from MongoDB's text index. Weak matches are dropped by thresholds.
4. **Fuse by rank, not by raw score.** The three lists use different scales, so raw scores cannot be added. Reciprocal Rank Fusion only uses position: first place earns `1/(60+1)`, second `1/(60+2)`, and so on, summed across lists. An asset that matches many chunks in one list still earns one rank per list.
5. **Group by asset and explain the match.** Chunks of the same document merge into one result; the best chunk becomes the highlighted snippet. Each result says which lists matched (`matchedBy`), and the response carries the total count and search time (`tookMs`).
6. **Everything is scoped to one organization.** The `orgId` comes only from the login token. Another organization's data is invisible — its ids answer `404`.

### Why these choices

| Choice | Reason | Trade-off |
| --- | --- | --- |
| Local Transformers.js models | No API keys, no Python service, works offline after first download | Large first download (fp32 cache 667 MB measured; `MODEL_DTYPE=q8` about 180 MB: [measurements](measurements.md)) and CPU-bound embedding |
| p-queue with concurrency 1 | Embedding is CPU-bound; one job at a time is fastest; dedupe keys stop double work | One queue per process; boot requeue covers restarts |
| RRF fusion | Rank needs no calibration between MiniLM, CLIP and keyword scores | Thresholds still matter per list (0.25 text, 0.18 image) |
| In-Node cosine scan | Plain local MongoDB keeps working; ~30–40 ms at 2,000 chunks measured | Brute force; beyond ~10–20k vectors/org move to Atlas Vector Search |
| Deterministic fakes in tests | Hash-based vectors make ranking and lifecycle tests exact and offline | Tests prove our code, not the real model's quality (the smoke script covers that by hand) |

## Data model

Four collections, all with timestamps; every tenant-owned document has an indexed `orgId`:

- **Organization** — `name`.
- **User** — `orgId`, `name`, unique lowercase `email`, `passwordHash` (`select:false`, bcrypt 10 rounds), `role` (`admin`|`member`).
- **Asset** — `orgId`, `ownerId`, `type` (`document`|`image`|`note`), `title`, `description`, `tags` (lowercase, unique, max 10), upload metadata, `storagePath`/`thumbnailPath` (never sent by the API), `noteContent` (notes only, returned only by `GET /assets/:id`), `status`, `attempts`, `chunkCount`.
- **Embedding** — `orgId`, `assetId`, `modality` (`text`|`image`), `model`, `dim` (384 or 512), `chunkIndex`, chunk `text` (text only), L2-normalised `vector`.

## Key design decisions and trade-offs

- **Tenant id only from the JWT.** Every tenant query filters by `orgId` from the token; cross-org access returns `404`, not `403`, so probing ids learns nothing. Cost: one indexed user lookup per authenticated request — this buys immediate revocation on delete/role change.
- **Local models, in-process queue, in-Node cosine.** Everything runs on one local MongoDB with no API keys. The cost is a large first model download, CPU-bound embedding with a single worker, and brute-force search that is fine to roughly 10–20k vectors per org (measured: about 30–40 ms per query at 2,000 chunks; 62–127 ms at 1,794 demo chunks).
- **RRF instead of score blending.** Rank fusion needs no calibration between MiniLM, CLIP and keyword scores. Constants live in `server/src/config/searchConfig.js` (`TEXT_TOP_K=50, IMAGE_TOP_K=50, KEYWORD_TOP_K=50, RRF_K=60, MIN_TEXT_SCORE=0.25, MIN_CLIP_SCORE=0.18, DEFAULT_LIMIT=20, MAX_LIMIT=50`); thresholds are starting values tuned on the demo data.
- **Files are never public.** Random stored names, MIME + extension allow-list, traversal guard in `storageService.resolvePath`, and every byte served through an authenticated, org-checked route.
- **Deterministic tests.** Embeddings are replaced by a hash-based fake in three injectable seams (`modelLoader`, `ingestionDeps`, `searchDeps`); the delete-during-processing race, boot requeue and retry budget are all tested offline.
