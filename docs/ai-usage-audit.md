# AI usage audit (I3)

Status: **resolved 2026-12-12**. The author answered the section 1
questions (one tool: Code0; measured cache sizes; restore the log;
coverage/date fixes approved). README and CODE0_LOG.md were then
updated per section 6, with the model-size fix using the measured
cache numbers. This audit file is kept as the record of the check;
it is not linked from the README.

Audit date: 2026-12-12. Code checked at commit `800010f`, then the
approved fixes were applied on top of it (see Status above).
("docs: restructure README for a 60-second review").

How to read the marks:

- **Evidenced** — a commit, file, test or log line in this repo proves it.
- **[NEEDS AUTHOR]** — no evidence in the repo. The author must confirm or the claim comes out.
- Rule from the task: honesty over polish. If something cannot be evidenced, it comes out.

---

## 1. Tool naming — author must answer (do not guess)

### Every place a tool is named

| Place | Text | What it implies |
|---|---|---|
| `README.md:216` | "built with an AI coding assistant (Code0 / Freebuff) across 12 steps" | Two names. A reviewer can read this as two different tools. |
| `README.md:218` | Heading "Code0 tasks" | Only Code0 is named here. |
| `README.md:220` | "Five concrete tasks (full detail in `CODE0_LOG.md`)" | No tool named. |
| `CODE0_LOG.md:1` | Title "Code0 usage log" | Only Code0. |
| `CODE0_LOG.md:3` | "How the AI assistant (Code0 / Freebuff) was used." | Two names again. |
| `CODE0_LOG.md:16, 44, 54, 64, 74, 84` | Template field "What Code0 produced:" | Only Code0. |
| `CODE0_LOG.md:30` | Example entry: "What Code0 produced: …" (Step 6) | Only Code0. |
| `AGENTS.md:8` | "UI template https://bookmark-library.freebuff.site/" | Freebuff is a website URL, not a coding tool claim. |
| `AGENTS.md:23, 348, 352-353` | "AI-tool usage (Code0)", "Use Code0 for implementation work in each step" | This is the brief's rule. It is not evidence that it happened. |

No other tool is named anywhere in README, CODE0_LOG.md or docs.
Search terms checked: Code0, Freebuff, Claude, ChatGPT, Copilot,
Cursor, GPT, "AI assistant", "coding assistant". Only Code0 and
Freebuff appear.

### What commit messages prove — and what they do not

Every code commit carries a generated-by footer:

| Commit | Step(s) in subject | Footer in commit body |
|---|---|---|
| `aa83b85` | Initial API through ingestion (Steps 1-5) | "Generated with Codebuff" + Co-Authored-By Codebuff |
| `47700c2` | Step 6 search | "Generated with Codebuff" + Co-Authored-By Codebuff |
| `3c38253` | Step 7 client foundation | "Generated with Codebuff" + Co-Authored-By Codebuff |
| `05317c6` | Step 8 library/upload/detail | "Generated with Codebuff" + Co-Authored-By Codebuff |
| `ebae8ff` | Step 9 search UI | Co-Authored-By Codebuff; "Generated with Codebuff" |
| `cdc0557` | Step 10 server tests | "Generated with Codebuff" + Co-Authored-By Codebuff |
| `75c4836` | Step 11 client tests + hardening | **No footer.** Body has no Codebuff line. |
| `6c6535b` | Step 12 docs + log template | **No footer.** Body is empty. |
| `4a053ca`, `7522187` | Screenshot embeds (after Step 12) | No footer checked; docs only. |
| `3a37b8d` (I1), `800010f` (I2) | Doc correctness / restructure | No footer. These are post-Step-12 doc tasks. |

Facts:

1. The footer says **Codebuff**, a third name. README and CODE0_LOG.md
   never say Codebuff. So the public text and the commit history do
   not match word for word.
2. Steps 11 and 12 commits have **no** generated-by footer. That does
   not prove a human wrote them by hand. It also does not prove a
   tool wrote them. The repo cannot tell.
3. "Code0" and "Freebuff" — are they the same product, a product and
   its maker, or two different tools? The repo does not say. Only the
   author knows.

### Questions for the author (answer before any README edit)

1. Which steps were genuinely done in Code0? List step numbers 1-12.
2. Which steps were done in another tool? Name the tool per step.
   If Codebuff is that other tool, say so.
3. Which steps were done by hand, with no AI tool?
4. What is the relation of the three names?
   Is "Code0" the tool, "Freebuff" the app you used to reach it, and
   "Codebuff" the name in commit footers — or are some of these
   different tools?
5. For the five README tasks (Steps 4, 6, 10, 11, 12): which tool
   produced the first draft of each?
6. Did you write any of the five yourself and only ask the tool to
   review or check? If yes, which parts?

### Proposed final wording (only after your answer)

The final text must state exactly what you confirm, no more. One of
these shapes, picked by your answer — not by me:

- If one tool did everything: "This project was built with [one named
  tool] across 12 steps in AGENTS.md section 14." Then one sentence
  says what the commit footers show, so a reviewer who checks `git log`
  is not confused.
- If tools differ by step: "Steps [n-n] were built with [tool A].
  Steps [n-n] were built with [tool B]. Both were checked the same
  way: …" Then the five tasks name the tool for each task.
- If hand-written parts exist: name them the same way.

I will not pick a shape until you answer. Guessing here would create
exactly the inconsistency this audit exists to remove.

---

## 2. Evidence for each of the 5 Code0 tasks

Note on steps 1-5: they were committed together in one commit,
`aa83b85` ("feat: initial VaultSearch API through background
ingestion", 81 files). So "Step 4" as its own commit does not exist.
Step 4 evidence is file-level inside `aa83b85`, plus the per-step log
entries that were added step by step (see section 5).

### Task 1 — Step 4: embedding service against the real library

README claim (README.md:221): produced `extractionService`,
`chunkingService`, `embeddingService`, `similarity`, `imageService`
and offline unit tests; author read installed package types
(pdf-parse v2 is a `PDFParse` class; combined CLIP refuses text-only
input, so encoders load separately); ran the real-model smoke script
(384-d/512-d vectors). Outcome: lazy once-only loading, real status
on `/api/health`.

Evidence found:

- Files exist: `server/src/services/extractionService.js`,
  `chunkingService.js`, `embeddingService.js`, `similarity.js`,
  `imageService.js`. All landed in `aa83b85`.
- `extractionService.js:5,26,30` — imports `PDFParse`, constructs it,
  calls `getText({ pageJoiner: '' })`. The comment at lines 28-29 says
  the empty pageJoiner removes the "-- 1 of 1 --" marker. This matches
  the "read the types, not memory" claim in code.
- `embeddingService.js:6-7,35-36` — imports and loads
  `CLIPTextModelWithProjection` and `CLIPVisionModelWithProjection`
  separately. Matches the "combined CLIP refuses text-only input" claim.
- `embeddingService.js:43` `loadOnce(kind)` caches the loading
  promise. Line 61 `getModelStatus()`. Line 79: MiniLM called with
  `{ pooling: 'mean', normalize: true }`.
- Unit tests exist today: `server/tests/unit/extraction.test.js`,
  `chunking.test.js`, `embeddingService.test.js`, `similarity.test.js`
  (part of the 19 files / 249 tests run in section 3).
- Smoke script exists: `server/scripts/smoke-embeddings.js`.
  I re-ran it in this audit (section 3). It printed 384-d text,
  512-d CLIP text and vision, norm 1.0000.
- Per-step log: CODE0_LOG.md at `75c4836` (pre-template), "Step 4"
  section — Asked / Produced / Verified by me / Bugs found /
  Outcome, written with numbers (89 s download, 68/68 tests, scores
  0.737 / 0.042 / 0.081 / 0.297 / 0.252). Sample scores were reproduced
  exactly by my re-run (section 3).

Verdict: **Evidenced**, except the tool attribution (section 1) and
the "downloaded models in about 89 s / 5 min" timing, which is a
one-time event I cannot re-measure (section 3).

### Task 2 — Step 6: hybrid search + RRF

README claim (README.md:222): three ranked lists with rank fusion,
filters, find-similar, demo seed; seed run found a real bug (RRF
added a point per chunk, long documents outranked better matches);
fixed with a per-list seen set and a unit test; five real-model
queries checked end to end.

Evidence found:

- Commit `47700c2` adds `searchConfig.js`, `searchService.js`,
  `search.controller.js`, `search.routes.js`, `search.schemas.js`,
  `seed-demo.js`, demo data, `fuseRankedLists.test.js`,
  `search.test.js`. Footer: Codebuff (section 1).
- Fix is in code today: `searchService.js:30,34-35` builds a
  `seenInList` Set per list and skips an asset already counted.
- Unit test proves it: `fuseRankedLists.test.js:34` — "counts an
  asset once per list, at its best rank". Six tests in that file
  (lines 8, 19, 34, 51, 63, 74).
- Search integration tests at Step 6: the log says 12. Today the file
  has 19 tests — Step 10 added bounds/filter tests (lines 267-350).
  So "12 at Step 6, 19 now" is consistent, not a mismatch.
- Demo data today: 22 files in `server/scripts/demo-data/docs/`
  (2 are PDFs), 10 images. Matches "22 documents, 10 images".
  Notes: `seed-demo.js:44` defines 2 notes. Total 34 assets, which
  matches README "Try it in 3 minutes".
- Log entry: CODE0_LOG.md at `75c4836`, "Step 6" section, with five
  query times (127 / 89 / 66 / 62 / 67 ms) and "89 assets,
  1,794 chunks, 25 s". The current README "Example entry" in
  CODE0_LOG.md:22-36 is a copy of this, dated 2026-12-11.

Verdict: **Evidenced** for code, fix, tests and seed counts. The
five query times and "1,794 chunks in 25 s" are one-time Step 6
measurements. I did not re-run the full real-model seed in this
audit (it needs a live API + database and takes minutes), so those
numbers stay **[NEEDS AUTHOR to re-confirm or drop]** — see section 3.

### Task 3 — Step 10: server test completeness

README claim (README.md:223): audit coverage, add v8 gates, make the
suite deterministic; new suites `access`, `isolation`, `errors`,
`upload`; three identical full runs (249 tests); two failures were
test bugs (empty PATCH body → 400 before 404; `instanceof` across two
`AppError` copies after `vi.resetModules()`), no production bug.

Evidence found:

- Commit `cdc0557` ("test(server): comprehensive integration and
  unit coverage") adds exactly those suites: `access.test.js`,
  `isolation.test.js`, `errors.test.js`, `health-down.test.js`,
  `upload.test.js`, `unit/errorHandler.test.js`,
  `unit/storageService.test.js`, `unit/validators.test.js`, plus
  additions to `search.test.js` and `ingestion.test.js`.
- Commit body states the two test bugs in the same words as README
  and the log. Footer: Codebuff.
- Config today: `server/vitest.config.js:11-22` — v8 provider,
  excludes `src/server.js`, `scripts/**`, `tests/**`, `coverage/**`;
  thresholds 80% lines for `src/services/**` and `src/middleware/**`,
  75% overall. Matches README claim.
- Log entry: CODE0_LOG.md at `75c4836`, "Step 10" section.
- My re-run today: 19 files, 249 tests, all pass (section 3).
  "Three identical runs" is a Step 10 event; I ran the suite once
  today, not three times. **[NEEDS AUTHOR]** only for the count
  "three", or drop the word.

Verdict: **Evidenced**, with the coverage-number problem in section 3
and the "three runs" note above.

### Task 4 — Step 11: client tests and hardening

README claim (README.md:224): 37 client tests + security/UX pass;
fresh `npm ci`; live cross-tenant calls (org B → 404 for asset,
file, thumbnail); 2,000-chunk latency ~30-40 ms; bugs in the
generated work fixed (env edit dropped `NODE_ENV` → rate-limit skip
broke; two suites reached a real model download and timed out →
now swap `searchDeps`).

Evidence found:

- Commit `75c4836` adds `client/src/tests/` (6 files),
  `client/vitest.config.js`, and edits `server/src/config/env.js`,
  two server suites, and dependency versions. **No Codebuff footer**
  (section 1). This is the weakest attribution of the five tasks.
- Code today confirms both fixes:
  - `env.js` schema includes `NODE_ENV` with default
    `development`, and the production secret rule (min 32 chars,
    example placeholder rejected) is in the schema.
  - Search suites inject the fake: `searchDeps` seam exists in
    `searchService` and is swapped in tests (README Testing
    section); `docs/testing.md:12` says the same.
- `docs/design-qa.md` Step 11 section (lines ~1115-1155) records the
  bug-bash table, the live checks (404s, 20,000-char note → 202,
  20,001 → 400, 10 MB file → 202, 50 creates → 202, helmet headers,
  360px no overflow) and the timing: "2,000 seeded text chunks,
  three searches: server `tookMs` 40 / 33 / 30 (wall 45 / 35 /
  31 ms)". That supports "~30-40 ms" as a range, not a re-measure.
- Log entry: CODE0_LOG.md at `75c4836`, "Step 11" section. Same
  numbers.
- My re-run today: client 6 files / 37 tests pass (section 3).

Verdict: work is **Evidenced** in the repo. Tool attribution is
**[NEEDS AUTHOR]** — the commit itself carries no generated-by
footer, so the repo cannot prove which tool (if any) drafted it.
The 30-40 ms figure is a recorded Step 11 measurement (tookMs
40/33/30), not re-measured here; see section 3.

### Task 5 — Step 12: documentation (this README)

README claim (README.md:225-235): restructure docs; every number
read from the repo or re-measured; cleanup later task removed
stale TODOs; anything left for the author is marked TODO
(screenshots, demo link, publishing).

Evidence found:

- Commit `6c6535b` rewrites README, adds `docs/architecture.md`,
  `docs/INTERVIEW_NOTES.md`, screenshots, LICENSE, CI workflow,
  and replaces CODE0_LOG.md (377 lines changed — see section 5).
  No Codebuff footer; empty body.
- The same commit moved `@vitest/coverage-v8` from server
  devDependencies to root devDependencies and added the root
  `build` script. This matches the "fixing the hoisting" part of
  the claim.
- Numbers in that README version came from the audits above.
  The coverage mismatch (93.42% vs 92.29%) was introduced here —
  see section 3.
- Screenshots: 10 PNGs added in `6c6535b`, embedded in `4a053ca`
  and `7522187`. README still lists 7 missing screenshots and a
  missing demo GIF (TODO lines kept for I5). So "screenshots
  marked TODO" is accurate: 10 captured, 7 still TODO.

Verdict: **Evidenced** as work inside `6c6535b` and follow-ups.
Tool attribution **[NEEDS AUTHOR]** (no footer). The sentence
"anything the author must still do is marked TODO" is true for
screenshots/demo, but the bigger open item — the empty CODE0_LOG
template itself — is not marked TODO in README. See section 5.

---

## 3. Claims check — numbers re-measured in this audit

Re-run commands used today (2026-12-12, commit `800010f`):

- `npm test` → server 19 files / 249 tests pass; client 6 files /
  37 tests pass. Exit 0.
- `npm run coverage --workspace server` →
  `All files | 89.81 | 83.52 | 87.56 | 92.29` (statements /
  branches / functions / lines). Lines = **92.29%**.
- `node server/scripts/smoke-embeddings.js` → ran with the cached
  models. Output: text dims 384, norm 1.0000; CLIP text dims 512;
  CLIP vision dims 512; similarity matrix cat/kitten 0.737,
  cat/revenue 0.042, kitten/revenue 0.081; "a tiny blue square"
  → tiny.png 0.252, blue.png 0.297. Status before `not_loaded`,
  after `ready`.
- Cache sizes: MiniLM folder 97M (`model.onnx` 86M); CLIP folder
  595M (text_model.onnx 242M + vision_model.onnx 335M);
  total cache 693M.
- Seed counts by disk: 22 doc files (2 PDFs), 10 images,
  2 notes in `seed-demo.js:44`.

| Claim | Where stated | Re-measure today | Verdict |
|---|---|---|---|
| 249 server tests | README tasks 3, 4, 5; CODE0 example; design-qa | 249 pass, 19 files | **Matches** |
| 37 client tests | README task 4 | 37 pass, 6 files | **Matches** |
| 92.29% lines overall | README:171, README task 5, testing.md, design-qa:85 | 92.29% lines (89.81% statements) | **Matches today** — but see history note below |
| 93.42% lines (Step 10) | Log at `cdc0557`/`75c4836`, commit body, design-qa Step 10 | Not today's number | **Historical mismatch, explainable** — see below |
| Seed: 22 docs + 2 notes + 10 images = 34 assets | README Try-it, task 5, CODE0 example | 22 files (2 PDF), 10 images, 2 notes | **Matches** |
| Latency 30-40 ms at 2,000 chunks | README task 4, design-qa:77, Step 11 section | Recorded tookMs 40/33/30, wall 45/35/31 (design-qa:1128) | **Consistent, not re-measured** [NEEDS AUTHOR if exactness matters] |
| Step 6 queries 62-127 ms; seed 1,794 chunks / 25 s | CODE0 example, design-qa Step 6 table | Not re-run (needs live seed) | **[NEEDS AUTHOR]** re-confirm or soften to "measured at Step 6" |
| MiniLM 97 MB | README setup, limitations | Folder 97M, model.onnx 86M | **Matches** (folder size) |
| CLIP 1.4 GB | README setup, limitations | Folder 595M; two onnx files 242M + 335M | **Mismatch** — see below |
| Model download times (~90 s, ~5 min) | Log Step 4, design-qa | One-time event; cache stamps 16:21-16:24 today | **[NEEDS AUTHOR]** cannot re-measure without deleting the cache |
| Smoke scores (0.737 etc.) | Log Step 4 outcome, design-qa | Reproduced exactly (0.737 / 0.042 / 0.081 / 0.297 / 0.252) | **Matches** |
| 97 tests after Step 6 (not in README now) | CODE0 example "97/97 green" | Historical; today 249 | **OK as history**, but the example entry has no date context in current CODE0_LOG — see section 5 |

### The coverage story (93.42% → 92.29%) — both numbers are real, at different times

1. Step 10 commit `cdc0557` measured **93.42%** lines. Its commit
   body and log entry say so. Excludes were already
   `src/server.js`, `scripts/**`, `tests/**`, `coverage/**`.
2. Step 11 commit `75c4836` changed no coverage config and no
   `src` files except `env.js` rules. It upgraded vitest 3 → 4 and
   `@vitest/coverage-v8` 3 → 4 (`server/package.json` diff).
3. Step 12 commit `6c6535b` moved `@vitest/coverage-v8` to root
   devDependencies. Its README states **92.29%**.
4. Today I measure **92.29% lines** (and 89.81% statements).

So 92.29% is the current, correct number. 93.42% was correct at
Step 10 under the older vitest major. Neither doc explains the
change. A reviewer who finds both numbers sees an inconsistency
where there is really a version change.

Fix (after approval): keep 92.29% as the current figure. In the
Step 10 task or log, add one clause: "93.42% was measured at
Step 10 (vitest 3); 92.29% is the current figure (vitest 4)."
Or drop 93.42% from public text entirely. Do not leave both
numbers unexplained.

### The CLIP size claim (1.4 GB) — mismatch

README says CLIP is 1.4 GB (setup + limitations). Disk today:
CLIP cache folder 595M total; text_model.onnx 242M;
vision_model.onnx 335M. 242 + 335 = 577M. Nothing on disk is
1.4 GB.

Possible truth: 1.4 GB may have been the size of a different
download (fp32 graphs for both encoders before quantisation, or
a first download that was later replaced), or a misread of the
HF cache. The repo cannot prove which. **[NEEDS AUTHOR]**

Options (your pick):

1. Re-download CLIP with an empty cache and measure. Slow and
   network-dependent.
2. Change the claim to what disk proves: "CLIP cache 595 MB
   (text 242 MB + vision 335 MB); MiniLM cache 97 MB."
3. Delete the size claim and keep only "models download on
   first use; sizes are large".

Do not keep "1.4 GB" unexplained next to a 595M cache.

### Latency claims — what is proved and what is not

- 30-40 ms: design-qa Step 11 gives tookMs 40/33/30 for three
  searches at 2,000 chunks. That supports "about 30-40 ms" as a
  recorded measurement. It is not a benchmark I re-ran.
- 62-127 ms at 1,794 chunks, and the five Step 6 query times:
  recorded in the Step 6 log and design-qa table. Not re-run here.
- "25 s ingestion" for the seed: recorded in Step 6 log. Not
  re-run here.

These are honest historical measurements **if** they are labelled
as such. Current README task 4 says "2,000-chunk latency
measurement (~30–40 ms)" with no date. Acceptable, but if you want
full safety, add "(measured at Step 11)" and the seed numbers
in CODE0_LOG get "(Step 6, in-memory Mongo)". No new claim is
created by adding the date — the date is already in the log
history.

---

## 4. Understanding signal — "What I rejected or changed, and why"

Rule: only add a sentence where the real log supports it. Each
sentence below is copied or trimmed from an existing log entry or
commit body. Nothing new is invented. Wording is a proposal;
you approve or edit.

### Task 1 (Step 4)
Supported. Log "Step 4 / Bugs found" (at `75c4836`):
"the combined `CLIPModel` refused text-only input … so the service
now loads `CLIPTextModelWithProjection` and
`CLIPVisionModelWithProjection` separately" and the pdf-parse
marker fix (`pageJoiner: ''`).

Proposed sentence:
> What I changed from the first draft: the combined CLIP model
> refused text-only input, so I loaded the text and vision
> encoders separately. I also set pdf-parse `pageJoiner: ''`,
> because v2 adds a "-- 1 of 1 --" marker that made a blank PDF
> look non-empty.

### Task 2 (Step 6)
Supported. Log "Step 6 / Bugs found":
"RRF added a point for every chunk of the same asset in a list,
so long documents could outrank a better single match; fixed
with a per-list seen set and a unit test." Also: "The withdrawn
attempt had left working search files in the tree; I read and
kept them, then fixed the ranking bug."

Proposed sentence:
> What I changed from the first draft: RRF added one point per
> matching chunk, so long documents won on count, not quality.
> I added a per-asset seen set per list (one rank per file per
> list) and a unit test that proves it.

### Task 3 (Step 10)
Supported. Log "Step 10 / Bugs found" and commit `cdc0557` body:
"none in production code. Two test bugs were found and fixed
instead: the isolation PATCH sent an empty body, so validation
answered 400 before the org check could answer 404; and the
error-handler unit test compared `instanceof` across two copies
of `AppError` after `vi.resetModules()`."

Proposed sentence:
> What I rejected from the first draft: two new tests failed for
> test reasons, not product reasons — an empty PATCH body hit
> validation (400) before the org check (404), and an
> `instanceof` check compared two copies of `AppError` after a
> module reset. I fixed the tests; no production code changed.

### Task 4 (Step 11)
Supported. Log "Step 11 / Bugs found":
"the production JWT rule first broke the test setup (fixed by
restoring `NODE_ENV` …); two server suites (access, isolation)
reached real search and thus a real model download … timed out
after 20 s … now swap `searchDeps` like the search suite".
Design-qa Step 11 bug-bash table says the same.

Proposed sentence:
> What I changed from the first draft: my new env rule dropped
> `NODE_ENV`, which silently broke the test rate-limit skip. I
> restored it and pinned a 32-char test secret. Two suites also
> reached a real model download and timed out offline; they now
> inject the fake embedder like the search suite.

### Task 5 (Step 12)
Supported, but weaker. Log history: at `6c6535b` the 336-line
per-step log was replaced by a template + one example. The
per-step entries still exist in git history (`75c4836` and
earlier). There is no log sentence of the form "I rejected X
from the AI draft because Y" for Step 12 itself.

What the repo does support: the decision to keep TODO lines for
missing screenshots/demo instead of claiming they existed, and
publishing only after checking numbers. But that is judgement
recorded in README, not a rejected AI draft.

Proposed sentence (only if true):
> What I changed from the first draft: [NEEDS AUTHOR] — the Step 12
> log entry was replaced by a template in `6c6535b`; no rejected-
> draft sentence survives in the repo. If you remember a concrete
> rejection (a draft number you corrected, a section you cut),
> add it with the commit that proves it. Otherwise leave this
> task without the sentence. Do not invent one.

---

## 5. Consistency: README vs CODE0_LOG.md

### The big problem: CODE0_LOG.md today is a template, not a log

- At `75c4836`, CODE0_LOG.md had full per-step entries for
  Steps 1-11 (336 lines: Asked / Produced / Verified by me /
  Bugs found / Outcome per step).
- At `6c6535b` (Step 12), it was replaced by: instructions, a
  blank template, **one** filled example (Step 6), and five
  empty placeholders (Activities 1-5). 87 lines.
- README task 5 and the README intro say "The full, honest log …
  is in CODE0_LOG.md" and "(full detail in CODE0_LOG.md)".
  **That is false today.** The full detail is in git history
  (`75c4836:CODE0_LOG.md`) and in `docs/design-qa.md`, not in the
  current file.
- README task 5 also says "Anything the author must still do is
  marked TODO (screenshots, demo link, publishing)". The empty
  Activities 1-5 are not marked TODO in README. They are the
  largest open author item.

Fix options (your pick, after section 1 answers):

1. **Restore** the per-step entries from `75c4836` into
   CODE0_LOG.md, keep the template guidance at the top, and add
   the missing Step 12 entry. This makes README true again.
2. **Keep the template** and change README to say the log is in
   git history + design-qa. Weak. A reviewer on GitHub will not
   dig through history unless told the exact commit.
3. **Fill the five Activities** from the five README tasks, with
   commit hashes. More work, best result.

Recommendation: option 1 or 3. Option 2 admits the log is missing.

### Other inconsistencies

| Item | README says | CODE0_LOG.md (current) says | Verdict |
|---|---|---|---|
| Tool name | "Code0 / Freebuff" (216) | "Code0 / Freebuff" (line 3), "Code0" in fields | Same words, both unexplained. See section 1. |
| Number of tasks | 5 tasks (Steps 4, 6, 10, 11, 12) | 1 example (Step 6) + 5 blank | **Mismatch.** README promises five; log shows one. |
| Step 6 outcome | "fixed with a per-list seen set and a unit test" | Same, with file names and test counts | **Consistent.** |
| Step 6 date | No date in README | Example dated 2026-12-11 (line 24) | Commit `47700c2` is dated 2026-12-12 (+0530). One-day difference. [NEEDS AUTHOR: was the work done on the 11th and committed on the 12th, or is the date wrong?] |
| Step 10 coverage | 92.29% (task 5) | No Step 10 entry today; history says 93.42% | **Mismatch if history is read.** Fix per section 3. |
| Step 10 bugs | Two test bugs named | History matches word for word | **Consistent** (in history). |
| Step 11 bugs | NODE_ENV + model-download timeouts | History matches; design-qa matches | **Consistent** (in history). |
| Step 11 commit footer | Implied Code0 work | Commit has no footer | **Unproven.** See section 1. |
| Step 12 claim | "every number … read from the repo or re-measured" | Template replaces the real log in the same commit | **Risky.** The commit that claims re-measurement also deleted the evidence log. Restore it (option 1). |
| Dates in old log | — | Pre-`6c6535b` log has **no dates at all** (checked: no `Date:` fields, no YYYY-MM-DD) | New template requires dates. Old entries cannot be dated from the log itself. Commit dates exist (all 2026-12-12). If restored, date each entry by its commit date and say so, or leave dates out and label them "Step N (commit `hash`, 2026-12-12)". |
| "12 steps" | "across 12 steps" | Template suggests 3-5 activities | Not false, but README's five tasks are a subset. Say "five detailed tasks below; the full log covers Steps 1-12" only if the full log is restored. |

### Bug descriptions — do they match everywhere?

Yes, where the text exists. The three bug stories (RRF per-chunk
points; empty-PATCH 400-before-404 + AppError `instanceof`; env
`NODE_ENV` drop + real-download timeouts) are worded the same way
in README, the Step 6/10/11 log entries in history, the
`cdc0557` and `75c4836` commit bodies, and `docs/design-qa.md`.
No contradiction found in bug facts. The problem is only that
current CODE0_LOG.md no longer contains the Step 10 and 11
versions.

---

## 6. Proposed fixes (need your answers + approval first)

No edit below is made until you answer section 1 and approve.

1. **Tool naming.** Rewrite README:216 and CODE0_LOG.md:3 with the
   exact attribution you confirm. Name the tool per task in the
   five task headings if tools differ by step. Add one sentence
   that explains the Codebuff commit footers, so `git log` and
   the text agree.
2. **Restore the log.** Put the per-step entries from `75c4836`
   back into CODE0_LOG.md (option 1 in section 5), keep the
   template guidance, and add a Step 12 entry. Add commit-hash
   links per entry: Step 4 → `aa83b85`, Step 6 → `47700c2`,
   Step 10 → `cdc0557`, Step 11 → `75c4836`, Step 12 → `6c6535b`.
3. **Coverage.** Keep 92.29% as current. Add the one-clause
   explanation for 93.42% (Step 10, vitest 3) or remove 93.42%.
4. **CLIP size.** Replace "1.4 GB" with the measured cache sizes
   (MiniLM 97M folder / 86M model; CLIP 595M folder, 242M + 335M),
   or re-measure with an empty cache. Do not keep 1.4 GB as-is.
5. **Latency labels.** Add "(measured at Step 11)" / "(Step 6)"
   to the timing claims, using dates already in the repo.
6. **Understanding sentences.** Add the four supported sentences
   from section 4 (Tasks 1-4). Task 5 gets one only if you supply
   a true, evidenced rejection.
7. **Dangling claims to confirm or cut:**
   - "checked five real-model queries end to end" (Step 6) —
     supported by the Step 6 log table in history. Keep only if
     the log is restored.
   - "three identical full runs" (Step 10) — one run proved
     today; if you cannot evidence three, change to "full runs".
   - Step 6 example date 2026-12-11 vs commit 2026-12-12 —
     fix to the true date.
   - README "full detail in CODE0_LOG.md" — true only after fix 2.

Everything above is documentation only. No runtime change.

---

## Appendix: evidence index

Commits:

- `aa83b85` — Steps 1-5 (81 files, footer Codebuff)
- `47700c2` — Step 6 (44 files, footer Codebuff)
- `3c38253` — Step 7 (36 files, footer Codebuff)
- `05317c6` — Step 8 (21 files, footer Codebuff)
- `ebae8ff` — Step 9 (11 files, footer Codebuff)
- `cdc0557` — Step 10 (17 files, footer Codebuff)
- `75c4836` — Step 11 (50 files, **no footer**)
- `6c6535b` — Step 12 docs (22 files, **no footer**; log replaced)
- `4a053ca`, `7522187` — screenshot embeds
- `3a37b8d` — I1 doc fixes
- `800010f` — I2 README restructure (current HEAD)

Files and lines cited:

- `server/src/services/extractionService.js:5,26,28-30`
- `server/src/services/embeddingService.js:6-7,35-36,43,61,79`
- `server/src/services/searchService.js:30,34-35`
- `server/tests/unit/fuseRankedLists.test.js:34` (6 tests: 8, 19, 34, 51, 63, 74)
- `server/tests/integration/search.test.js` (19 tests today; 12 at Step 6)
- `server/vitest.config.js:11-22` (v8, excludes, thresholds)
- `server/scripts/demo-data/docs/` (22 files, 2 PDFs),
  `server/scripts/demo-data/images/` (10 files)
- `server/scripts/seed-demo.js:44` (2 notes), `:19` password
- `server/scripts/smoke-embeddings.js` (re-run in section 3)
- `docs/design-qa.md` Step 11 section (~lines 1115-1155),
  line 77, lines 85, 631, 637, 655-659, 670-671
- `CODE0_LOG.md` at `75c4836` (336 lines, Steps 1-11) —
  the restored-log source if you approve fix 2
- `CODE0_LOG.md` at HEAD (87 lines: template + Step 6 example
  dated 2026-12-11 + 5 empty Activities)

Commands re-run for this audit:

- `npm test` → 249 + 37 pass
- `npm run coverage --workspace server` → 92.29% lines
- `node server/scripts/smoke-embeddings.js` → dims and scores above
- `git log --stat`, `git show <commit>:CODE0_LOG.md` per step
- `du -sh` on the transformers cache folders
