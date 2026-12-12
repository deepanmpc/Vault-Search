# API

Base `/api`. All routes except `POST /auth/register`, `POST /auth/login` and `GET /health` require `Authorization: Bearer <jwt>`. Every error uses one shape: `{ "error": { "code": "...", "message": "...", "details": [{ "path": "email", "message": "Invalid email" }] } }` with codes `VALIDATION_ERROR` 400 · `UNAUTHORIZED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `CONFLICT` 409 · `PAYLOAD_TOO_LARGE` 413 · `UNSUPPORTED_MEDIA_TYPE` 415 · `UNPROCESSABLE` 422 · `RATE_LIMITED` 429 · `INTERNAL_ERROR` 500 (no stack leak in production).

| Method & path | Auth | Success |
| --- | --- | --- |
| `POST /auth/register` | public | `201 {token,user,organization}` |
| `POST /auth/login` | public | `200 {token,user}` (same error for wrong email/password) |
| `GET /auth/me` | any | `200 {user,organization}` |
| `GET` / `POST /team` | admin | `200 {items}` / `201 {user}` |
| `DELETE /team/:userId` | admin | `204` (not self, not last admin) |
| `POST /assets/upload` | any | `202 {asset}` (multipart `file`, title?, description?, tags?) |
| `POST /assets/note` | any | `202 {asset}` |
| `GET /assets` | any | `200 {items,total,page,limit}` (type/status/tag/page/limit) |
| `GET /assets/:id` | any | `200 {asset}` (note body included for notes) |
| `GET /assets/:id/file` · `GET /assets/:id/thumbnail` | any | file stream, org-checked |
| `PATCH /assets/:id` | owner/admin | `200 {asset}` (re-embeds image metadata) |
| `DELETE /assets/:id` | owner/admin | `204` (embeddings + files removed) |
| `POST /assets/:id/reprocess` | owner/admin | `202 {asset}` (failed assets only) |
| `GET /search?q=&type=&tags=&limit=` | any | `200 {query,tookMs,total,results[]}` |
| `GET /search/similar/:assetId` | any | `200 {results}` |
| `GET /stats` | any | `200 {byType,byStatus,total}` |
| `GET /health` | public | `200 {status,db,models:{text,clip}}` |

The full contract (body schemas, result item shape, security rules) is in `AGENTS.md` section 6. Search result items carry `assetId, type, title, tags, snippet, score` (RRF points), `matchedBy` (e.g. `["semantic-image","keyword"]`), `thumbnailUrl` for images, and `createdAt`. JWT payload: `{ sub, orgId, role }`, expires in `JWT_EXPIRES_IN` (default `8h`). Rate limits: `/auth/*` 20 req / 15 min / IP (skipped in tests), global 300 req / 15 min.
