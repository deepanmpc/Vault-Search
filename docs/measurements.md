# Measurements

Every number in this file was measured on this machine. Each row gives the
command that produced it. Re-run the command to check the number.

Machine: macOS (Apple silicon), Node 20+. Date: 12 December 2026 unless a row
says otherwise. Times and sizes depend on the machine and the network.

## Model download sizes (fp32, default)

Command:

```bash
rm -rf /tmp/vs-cache
MODEL_CACHE_DIR=/tmp/vs-cache npm run models:download --workspace server
du -sh /tmp/vs-cache
du -h /tmp/vs-cache/Xenova/*/onnx/*.onnx
```

Result (12 Dec 2026, fresh cache, fp32 files):

| File | Size (`du -h`) |
| --- | --- |
| `Xenova/all-MiniLM-L6-v2/onnx/model.onnx` | 86 MB |
| `clip-vit-base-patch32/onnx/text_model.onnx` | 242 MB |
| `clip-vit-base-patch32/onnx/vision_model.onnx` | 335 MB |
| Total cache (`du -sh`) | 667 MB |

The quantized lite path (`MODEL_DTYPE=q8`) is smaller. Its full measured
table, with load times and query quality, is in
[docs/model-benchmarks.md](model-benchmarks.md): 179.5 MB total vs
699.1 MB for fp32 in that run. Two runs differ a little (667 MB here vs
699 MB there) because `du` counts disk blocks and the runs downloaded at
different times. The per-file sizes above are the ones to quote.

## Test coverage

Command:

```bash
npm run coverage --workspace server
```

Result (12 Dec 2026): **92.04% lines** overall (89.59% statements,
83.21% branches, 87.16% functions) over the server `src` tree, with
entry points excluded as configured. Gates fail the run below 80% lines
in `src/services` and `src/middleware` (75% overall). All 249 server
tests and 37 client tests pass.

## Search latency at about 2,000 chunks

Command:

```bash
node server/scripts/seed-demo.js --bulk=55 --queries
```

This seeds 22 demo documents, 2 notes, 10 images and 55 bulk documents:
89 assets, 1,794 text chunks. It then runs the 5 demo queries with the
real models and prints each `tookMs`.

Result (12 Dec 2026, fp32, models already cached, in-memory MongoDB):

| Query | `tookMs` |
| --- | --- |
| invoice payment terms | 165 ms |
| how long are database backups kept | 137 ms |
| password rotation security policy | 92 ms |
| red circular logo | 73 ms |
| remote work from home policy | 68 ms |

Range: 68–165 ms per query at 1,794 chunks (the first query also pays
model embedding warm-up). This is the measured basis for the "fine to
roughly 10–20k vectors per org" claim in the README limitations.

## Security audit

Commands:

```bash
npm audit
npm audit --omit=dev
```

Result (12 Dec 2026): **0 vulnerabilities**, full and production-only.

## Quality checks

Commands:

```bash
npm run lint
npm test
npm run build
node scripts/check-links.mjs
```

Result (12 Dec 2026): lint clean, 286 tests pass (249 server + 37
client), client build passes, all relative links resolve.
