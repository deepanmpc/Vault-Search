# Code0 usage log

How the AI assistant (Code0 / Freebuff) was used. **Rule: only real entries.** Write what really happened, as work happens. Never invent an experience, a command result or a bug. If a line is not true, leave the placeholder.

## How to fill this in

For each activity (3–5 entries total), copy the blank template below, delete the guidance text in brackets, and keep the headings. Suggested activities: one implementation step, one test step, one bug fix, one documentation step, one hardening/review step.

### Blank entry — copy this

#### Activity N — `<short title>`

- **Date:** `<YYYY-MM-DD>`
- **Task:** `<what you were trying to achieve>`
- **Prompt summary (what I asked):** `<the instruction in your own words; paste the real prompt if short>`
- **What Code0 produced:** `<files changed; what the code does>`
- **What I verified myself:** `<commands run and their real results, tests run, code I read, live checks>`
- **Bugs/issues found in its output and how I fixed them:** `<real bug or "none found"; how it was caught and fixed>`
- **Final outcome:** `<files/commits; acceptance result>`

---

## Example of a good entry (same shape, filled from Step 6 of this repo)

#### Activity — Hybrid search API (Step 6)

- **Date:** 2026-12-11
- **Task:** Add `GET /api/search` (hybrid: semantic text + semantic image + keyword) and `GET /api/search/similar/:assetId`, fused with Reciprocal Rank Fusion.
- **Prompt summary (what I asked):** Search config constants, a search service with three ranked lists and RRF, type/tag filters, keyword fallback, result hydration and snippets, find-similar, validation, routes, a demo seed script, fusion unit tests and search integration tests with fake embeddings.
- **What Code0 produced:** `config/searchConfig.js`, `services/searchService.js` (search, similar, `fuseRankedLists`, injectable `searchDeps`), `validators/search.schemas.js`, `controllers/search.controller.js`, `routes/search.routes.js`, `scripts/seed-demo.js` plus demo data (22 documents, 10 generated images), 6 fusion unit tests and 12 search integration tests.
- **What I verified myself:** `npm run lint` green; `vitest run` 97/97 green offline. Then a real-model seed against in-memory MongoDB: 89 assets, 1,794 chunks, zero failures, 25 s ingestion. Five queries with the real models all ranked sensibly (invoice terms → invoice text/PDF first, 127 ms; red circular logo → red circle image first, 62 ms). I read `fuseRankedLists` line by line before keeping it.
- **Bugs/issues found in its output and how I fixed them:** RRF added one point per matching chunk, so a long document could outrank a better single match. I added a per-list seen set (one rank per asset per list) and a unit test that proves it. A seed run also failed with `PORT: Number must be greater than 0` because this shell exports `PORT=0`; reran with an explicit port.
- **Final outcome:** Hybrid search and find-similar complete, tenant-scoped and fast on demo data. Thresholds kept at the starting values (0.25 text / 0.18 image) because demo results were already sensible. Committed as part of Step 6.

---

## Entries (author: delete the guidance, fill in your real activities)

#### Activity 1 — `<title>`

- **Date:** `<YYYY-MM-DD>`
- **Task:** `<...>`
- **Prompt summary (what I asked):** `<...>`
- **What Code0 produced:** `<...>`
- **What I verified myself:** `<...>`
- **Bugs/issues found in its output and how I fixed them:** `<...>`
- **Final outcome:** `<files/commits>`

#### Activity 2 — `<title>`

- **Date:** `<YYYY-MM-DD>`
- **Task:** `<...>`
- **Prompt summary (what I asked):** `<...>`
- **What Code0 produced:** `<...>`
- **What I verified myself:** `<...>`
- **Bugs/issues found in its output and how I fixed them:** `<...>`
- **Final outcome:** `<files/commits>`

#### Activity 3 — `<title>`

- **Date:** `<YYYY-MM-DD>`
- **Task:** `<...>`
- **Prompt summary (what I asked):** `<...>`
- **What Code0 produced:** `<...>`
- **What I verified myself:** `<...>`
- **Bugs/issues found in its output and how I fixed them:** `<...>`
- **Final outcome:** `<files/commits>`

#### Activity 4 — `<title>` (optional)

- **Date:** `<YYYY-MM-DD>`
- **Task:** `<...>`
- **Prompt summary (what I asked):** `<...>`
- **What Code0 produced:** `<...>`
- **What I verified myself:** `<...>`
- **Bugs/issues found in its output and how I fixed them:** `<...>`
- **Final outcome:** `<files/commits>`

#### Activity 5 — `<title>` (optional)

- **Date:** `<YYYY-MM-DD>`
- **Task:** `<...>`
- **Prompt summary (what I asked):** `<...>`
- **What Code0 produced:** `<...>`
- **What I verified myself:** `<...>`
- **Bugs/issues found in its output and how I fixed them:** `<...>`
- **Final outcome:** `<files/commits>`
