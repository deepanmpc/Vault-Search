# Testing

```bash
npm test                              # server + client
npm test --workspace server           # 249 server tests, about 30 s
npm test --workspace client           # 37 client tests
npm run coverage --workspace server   # v8 coverage with gates
npm run lint                          # ESLint, whole repo
npm run build                         # client production build
```

Server (19 files, 249 tests): deterministic and offline — embeddings replaced by fakes (`searchDeps` is swapped in every suite that reaches search), an in-memory MongoDB per file, isolated data per test. Coverage: **92.04% lines overall** (measured 12 Dec 2026; see [measurements.md](measurements.md)) (`src/server.js` and `scripts/**` excluded as entry points), with gates that fail the run below 80% lines in `src/services` and `src/middleware` (75% overall). Covered: every protected route without a token (401), every admin route as a member (403), tenant isolation for every asset/search endpoint (all 404), token abuse (expired/tampered/wrong secret/no subject), upload validation (type, size, MIME spoofing, zero-byte), notes and metadata edits, ingestion lifecycle (pending → ready, retries → failed, stuck-processing recovery, delete during processing), search ranking (fusion unit tests with known lists), `q` bounds (0, 1, 300, 301), combined filters, find-similar edge cases, error shape and mapping, health with the database down, chunking (incl. Unicode-safe cuts), similarity, validators and storage traversal guard.

Client (6 files, 37 tests, Vitest + Testing Library + jsdom, API mocked at the `api/*` module boundary): Login/Register validation and server-error display, success redirect; ProtectedRoute/AdminRoute redirects (a member never sees Team); UploadDropzone type/size rejection, acceptance and progress; Search page debounce, loading → results → empty → error, URL sync, abort of stale requests, find-similar banner; `useAuthedObjectUrl` create/revoke.

Manual smoke script (not part of CI): `node server/scripts/smoke-embeddings.js` runs the real models once and prints vector dimensions and similarity scores.

Production dependency check (what CI reviewers run): `npm run audit:prod` runs `npm audit --omit=dev`. See `docs/limitations.md` for the current advisories on main and the upgrade branch.
