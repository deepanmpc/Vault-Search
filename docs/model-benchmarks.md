# Model benchmarks — fp32 vs quantized (q8)

Measured on this machine in December 2026 with the real models and the
installed `@huggingface/transformers` v4. Node 20+ on macOS (Apple silicon).
No value below is copied from a blog post or estimated.

## How the dtype option works

The installed library's types (`node_modules/@huggingface/transformers/types`)
define `dtype` on `pipeline()` and on `from_pretrained()` model loaders.
Valid values include `fp32`, `fp16`, `q8`, `q4`. The suffix mapping in
`src/utils/dtypes.js` is: `fp32` → plain `.onnx`, `q8` → `_quantized.onnx`,
`q4` → `_q4.onnx`, `fp16` → `_fp16.onnx`.

ONNX files that actually exist in the two Hugging Face repos used here
(`Xenova/all-MiniLM-L6-v2`, `Xenova/clip-vit-base-patch32`), from the Hub API:

| Model file | fp32 | q8 (`*_quantized`) | fp16 | q4 |
| --- | --- | --- | --- | --- |
| MiniLM `model.onnx` | 90.4 MB | 23.0 MB | 45.3 MB | 54.6 MB |
| CLIP `text_model.onnx` | 254.1 MB | 64.5 MB | 127.3 MB | 125.7 MB |
| CLIP `vision_model.onnx` | 351.7 MB | 89.1 MB | 176.1 MB | 63.6 MB |

q8 was measured. fp16 and q4 were not run on CPU (ORT CPU has no benefit
from fp16; q4 quality risk is higher for no size win over q8 on MiniLM).

## Download size, load time, embedding latency (fresh caches)

Two empty cache folders, one per dtype. Load time here includes the
download, because the cache was empty.

| Measure | fp32 (default) | q8 (`MODEL_DTYPE=q8`) | Ratio |
| --- | --- | --- | --- |
| Total cache on disk | 699.1 MB | 179.5 MB | 3.9x smaller |
| MiniLM file | 90.4 MB | 23.0 MB | |
| CLIP text graph | 254.1 MB | 64.5 MB | |
| CLIP vision graph | 351.7 MB | 89.1 MB | |
| MiniLM load (incl. download) | 34.4 s | 10.2 s | 3.4x faster |
| CLIP load, all 4 loaders (incl. download) | 134.0 s | 35.5 s | 3.8x faster |
| MiniLM embed, batch of 4 texts (runs after warm-up) | 5, 5 ms | 3, 4 ms | similar |
| CLIP text embed, 1 query | 4, 5 ms | 2, 3 ms | similar |
| CLIP image embed, 1 image | 38, 39 ms | 17, 18 ms | about 2x faster |

The first-run download the README complains about is the top row:
699 MB on disk, dominated by the two CLIP fp32 graphs. q8 cuts it to 180 MB.

## Seeded demo queries (real ingestion, real search)

Setup: in-memory MongoDB, `seed-demo.js` data (22 documents, 2 notes,
10 images = 34 assets, all ready), same 5 queries as `seed-demo.js --queries`,
run once per dtype in a fresh process. Scores shown are the RRF scores the
API returns. Both runs used thresholds `MIN_TEXT_SCORE=0.25`,
`MIN_CLIP_SCORE=0.18` (unchanged during measurement).

| Query | fp32 top-3 | q8 top-3 | Same top-1? |
| --- | --- | --- | --- |
| invoice payment terms | invoice payment terms (0.0328) · invoice payment terms (0.0323) · procurement vendors (0.0317) | invoice payment terms (0.0328) · invoice payment terms (0.0323) · procurement vendors (0.0317) | Yes — identical |
| how long are database backups kept | backup schedule (0.0328) · data retention policy (0.0323) · blue square chart (0.0164) | backup schedule (0.0328) · data retention policy (0.0323) · teal rings network (0.0164) | Yes |
| password rotation security policy | security policy (0.0328) · blue square chart (0.0164) · black arrow direction (0.0161) | security policy (0.0328) · teal rings network (0.0164) · black arrow direction (0.0161) | Yes |
| red circular logo | red circle logo (0.0492) · design system colors (0.0313) · green triangle roadmap (0.0310) | red circle logo (0.0492) · orange rectangle banner (0.0320) · purple hexagon badge (0.0315) | Yes |
| remote work from home policy | remote work policy (0.0328) · Team offsite planning (0.0323) · security policy (0.0313) | remote work policy (0.0328) · Team offsite planning (0.0323) · black arrow direction (0.0164) | Yes |

Top-1 is identical on all 5 queries. Positions 2–3 differ only where the
scores are near-ties among weak matches (unrelated images CLIP scores at
0.22–0.27, documents at 0.15–0.32). No relevant result was lost: every
expected first answer stayed first.

## Raw cosine scores (threshold-free)

Top text cosine and top image cosine per query, same runs. This is the
evidence for the threshold decision below.

| Query | fp32 text top | q8 text top | fp32 image top | q8 image top |
| --- | --- | --- | --- | --- |
| invoice payment terms | 0.6839 | 0.6840 | 0.2462 | 0.2492 |
| how long are database backups kept | 0.7407 | 0.7410 | 0.2474 | 0.2355 |
| password rotation security policy | 0.6698 | 0.6908 | 0.2564 | 0.2403 |
| red circular logo | 0.8129 | 0.8202 | 0.3012 | 0.3142 |
| remote work from home policy | 0.6843 | 0.6757 | 0.2475 | 0.2306 |

Relevant text matches score 0.62–0.82 in both dtypes. Irrelevant text
matches in these runs stay at or below 0.32. Relevant image match
(red circle logo) scores 0.30 (fp32) vs 0.31 (q8); irrelevant images score
0.22–0.27 in both. Quantization moves individual cosines by at most about
0.03 in these samples and does not shift the scale.

## Threshold decision

`MIN_TEXT_SCORE` stays **0.25** and `MIN_CLIP_SCORE` stays **0.18**.

Reason: the measured relevant/irrelevant gap is the same under q8 as under
fp32 (table above). Changing the thresholds on this evidence would be
guessing, and it would also make the two dtypes behave differently for no
measured gain. If a bigger labelled corpus shows a shift, re-tune then —
with numbers, in this file.

## Decision memo

**Adopt q8 as the documented fast path, keep fp32 as the default.**

- `MODEL_DTYPE=q8` downloads 179.5 MB instead of 699.1 MB and loads about
  3.4–3.8x faster on a cold cache. Image embedding is about 2x faster.
- Quality on the 5 seeded queries: top-1 identical, all expected answers
  first. Raw cosines move by ≤0.03.
- Why fp32 stays the default: existing projects already hold fp32 vectors
  in MongoDB. Mixing dtypes inside one vault would compare vectors from
  two precisions — scores stay comparable here (≤0.03 shift) but it is
  still a silent change. A user who opts into q8 gets the small download
  from the first run. `MODEL_DTYPE=fp32` forces the plain files explicitly.
- Switching an existing vault: set `MODEL_DTYPE=q8`, then reprocess assets
  so their vectors are rebuilt with q8. Old and new vectors must not be
  mixed knowingly.

How to run the lite path:

```bash
# server/.env
MODEL_DTYPE=q8
```

Tests stay offline and deterministic: the suite replaces the model loader
with a fake, so no dtype is ever downloaded in CI. Lint, all 286 tests and
the client build pass with this change (verified on this branch).
