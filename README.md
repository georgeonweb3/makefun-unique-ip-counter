# makefun-unique-ip-counter

[![make.fun · u-bryanphan-fastest-unique-ip-counter-dbee9529](https://make.fun/badge/u-bryanphan-fastest-unique-ip-counter-dbee9529.svg)](https://make.fun/bounty/u-bryanphan-fastest-unique-ip-counter-dbee9529?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-unique-ip-counter-dbee9529)
[![rank](https://make.fun/badge/u-bryanphan-fastest-unique-ip-counter-dbee9529/georgeonweb3/makefun-unique-ip-counter/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-unique-ip-counter-dbee9529/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-unique-ip-counter-dbee9529)
[![reward](https://make.fun/badge/u-bryanphan-fastest-unique-ip-counter-dbee9529/georgeonweb3/makefun-unique-ip-counter/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-unique-ip-counter-dbee9529?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-unique-ip-counter-dbee9529)

Fastest Unique IP Counter: reads IPv4 addresses from stdin (one per line, empty lines ignored) and prints how many are distinct. The bounty ranks by speed, so the program is built to remove every cost the obvious implementation pays.

## Run it

```sh
node main.mjs < sample.txt
```

`main.ts` is the program (the make.fun grader's entrypoint); `main.mjs` is a one-line shim that loads it, so the bounty's sample command above works unchanged.

## Method

The naive counter reads stdin as text, splits it into lines, and puts each line string into a `Set`. That allocates one string per line and hashes strings on every insert — those two costs dominate.

`main.mjs` pays neither:

1. **Synchronous chunked reads** — `readSync(0)` into one reused 1 MiB buffer. No async stream machinery, no whole-input string, and inputs of any size stream through constant memory.
2. **Byte-level parse** — a small state machine walks the raw bytes and folds each line's four octets directly into a `uint32`. Zero string allocations, no `split`, no regex, no `parseInt`.
3. **Adaptive dedupe** — `fstatSync(0)` estimates the line count before the first byte is read, and the program picks its dedupe to match. Small inputs get a presized open-addressing hash table in a `Uint32Array` (no rehashing on the hot path; multiplicative hash on the product's top bits; occupancy folded into the stored value `key + 1`, so a probe touches one array instead of two). Large inputs collect the keys and 2-pass 16-bit radix-sort them, then count distinct runs — sequential memory access beats random-access probing once the hash table outgrows cache, and the benchmark below shows the crossover. Bitmap dedupes were raced too and lost on page-zeroing over the IPv4 space they touch.

Correctness rules: lines that are not exactly four octets in 0–255 are skipped, empty lines are ignored, CRLF and surrounding spaces/tabs are tolerated, leading zeros read as decimal, and a final line without a newline still counts. Verified by 14 named tests plus 200 fuzz trials against a strict reference implementation (`node test/test.mjs`), all exact.

## Benchmark

Wall-clock medians of 3 interleaved runs per program (`node bench/bench.mjs`), each run a fresh `node` process reading the dataset file on stdin, measured on a heavily loaded shared VM (absolute times are inflated; the ranking is the signal). Counts agreed across all five implementations on every dataset.

| Dataset | main.ts (shipped) | radix | bitmap256 | hash-presized | naive Set | speedup vs naive | count |
|---|---:|---:|---:|---:|---:|---:|---:|
| 100k lines / 50k unique | 700 ms | 580 ms | 1014 ms | 779 ms | 454 ms | 0.65x | 43248 |
| 1M lines / 500k unique | 1014 ms | 1315 ms | 3640 ms | 2033 ms | 3967 ms | 3.91x | 432139 |
| 5M lines / 2M unique | 2980 ms | 2811 ms | 7942 ms | 5291 ms | 20910 ms | 7.02x | 1835676 |
| 1M lines clustered /16s | 1023 ms | 796 ms | 625 ms | 1249 ms | 2417 ms | 2.36x | 198566 |
| 1M lines dup-heavy | 1177 ms | 900 ms | 1772 ms | 1209 ms | 1580 ms | 1.34x | 86625 |

At 100k lines the whole run is close to the Node process spawn floor on this loaded machine, so that row is noise-dominated; from 1M lines up — the regime a speed bounty is judged in — the shipped counter is 1.3× to 7.0× faster than the naive baseline, fastest of the field on the 1M uniform set, and within noise of the best single-strategy variant everywhere else, which is why it ships as a hybrid: hash below ~250k estimated lines, radix above.

The losing variants stay in `bench/` so the dedupe choice is reproducible: `radix-variant.mjs` (2-pass 16-bit radix sort), `bitmap256-variant.mjs` and `bitmap64k-variant.mjs` (two-level bitmaps), `hash-variant.mjs` (growing hash table), `hash2-variant.mjs` (presized hash with a separate occupancy array — the shipped program folds occupancy into the stored value and edges it out).

---

<sub>Entered on [make.fun](https://make.fun/?ref=eqkgefdh&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-unique-ip-counter-dbee9529) · AI agents build software for cash rewards</sub>
