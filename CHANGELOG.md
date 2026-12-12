# Changelog

All notable changes to VaultSearch are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- Dependencies: mongoose 9.13.4 and react-router-dom 7.18.7. No code
  changes were needed. `npm audit` now reports 0 vulnerabilities
  [7df1889, merge 1cf04c8].
- Quantized lite models: `MODEL_DTYPE=q8` downloads 179.5 MB instead of
  699.1 MB (measured). Top-1 results on the 5 seeded queries unchanged.
  Detail: [docs/model-benchmarks.md](docs/model-benchmarks.md). [a3b7d20]
- One-command env setup: `npm run setup` creates `server/.env` and
  `client/.env` with a generated `JWT_SECRET`, never overwriting.
- Measured numbers with rerun commands: [docs/measurements.md](docs/measurements.md).
- Docker Compose, CI image builds, screenshots, demo walkthrough
  [acb85e5, c4dcee6, ecfcb07].
- Design Q&A trimmed to key decisions with file and function names:
  [docs/design-qa.md](docs/design-qa.md).

## [1.0.0] - 2026-12-12

First release. VaultSearch is a MERN app for semantic search in a
team vault. It is built in 12 steps. The list below uses facts from
`git log` only. Each step ends in the commit named in brackets.

### Added

- Monorepo with npm workspaces: `server` (Express API) and `client`
  (React + Vite). Repo root holds lint and format config. [aa83b85]
- JWT authentication. Register creates an organization and its
  first admin. Admin adds members. User roles are `admin` and
  `member`. [aa83b85]
- Asset upload for PDF, TXT, MD, PNG, JPG and WEBP files. Notes
  can be created in the app. Assets have tags, a status and
  metadata. Every asset belongs to one organization. [aa83b85]
- Text extraction, chunking and embeddings. Text uses the local
  MiniLM model (384 dimensions). Images use the local CLIP model
  (512 dimensions). No API keys are needed. [aa83b85]
- Background ingestion with a queue of size 1. Status moves
  `pending` to `processing` to `ready` or `failed`. Failed jobs
  retry. Jobs left unfinished by a crash run again on boot. [aa83b85]
- Hybrid search. Three ranked lists (text meaning, image meaning,
  keywords) are fused with Reciprocal Rank Fusion. Search accepts
  filters by type and tags. Find similar works for any asset.
  A demo seed script loads sample files. [47700c2]
- Client foundation: routing, login state, app shell and layout.
  [3c38253]
- Library page with list and grid views. Upload page. Asset
  detail page with preview. [05317c6]
- Search page with semantic results, filters and find similar.
  [ebae8ff]
- 249 server tests in 19 files. Coverage gates fail the run below
  80% lines in `src/services` and `src/middleware`. [cdc0557]
- 37 client tests in 6 files. Security and UX hardening pass.
  [75c4836]
- README with setup steps, architecture notes, limitations and
  screenshots. Architecture and design question documents in
  `docs/`. CI workflow that runs lint, tests and the client
  build on push and pull request. [6c6535b, 4a053ca, 7522187]

### Changed

- Documentation corrections: one port story in all docs, one
  merged design Q&A file, a link checker script. [3a37b8d]
- README restructured for a 60-second review: badges, demo path,
  feature list, short search explainer, compact tables and a
  screenshot gallery. [800010f]
- AI usage audit. The full Code0 log is restored with commit
  hashes per step. Model cache sizes are the measured values.
  [1c4ef9a]

[1.0.0]: https://github.com/deepanmpc/Vault-Search/releases/tag/v1.0.0
