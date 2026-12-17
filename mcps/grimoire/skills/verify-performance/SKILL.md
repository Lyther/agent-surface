---
name: verify-performance
description: "Use when verifying latency, capacity, and concurrency SLOs against an explicit performance baseline, or profiling hot paths and slow queries reproducibly."
---

## Objective

Detect bottlenecks, leaks, and concurrency failures against a stated baseline or SLO, and extract reproducible performance measurements without speculative code edits. Numbers without a baseline are anecdotes, and there is no universal default such as `P99 < 100ms`.

PASS requires:

- an explicit performance claim or SLO for this scope, from docs, a prior run, or the user;
- measurement on a representative workload (production-like shape and, for a production-capacity claim, data volume; not a toy empty database unless that is the product);
- deterministic runs within an envelope: use synthetic or anonymized data with realistic distributions (never production dumps in CI), pin environment/RNG/CPU where possible, and report run-to-run variance, stabilizing noisy environments when noise obscures the signal;
- comparison to the baseline or threshold, with pass/fail criteria written before the run;
- no concurrency or correctness failure and no dropped user work just to meet a budget.

Without an SLO or baseline, report measurements as `INFORMATIONAL` and the verdict `BLOCKED` for any "performance is production-ready" claim, or have the user set a threshold first. Never claim production performance from laptop-only runs without labeling the environment limits.

## Procedure

1. Write the contract as one sentence. Not `API should be fast.` but `POST /orders P95 <= 200ms at 50 RPS for 5m on staging dataset D; error rate < 0.1%; zero lost writes under 5 concurrent clients.` Record environment, payload sizes, cache-miss ratios, dataset size, warm versus cold, concurrency, duration, and pass criteria.
2. Optionally micro-benchmark algorithmic hotspots in scope (`vitest bench`, `pytest-benchmark`, `criterion`, `tinybench`), labeled as such: they do not prove system SLOs.
3. Load the system with scriptable tools (`k6`, `wrk`, `vegeta`, or `Locust`), running the scenarios the claim needs: smoke (1 user or low RPS, sanity), steady-state load (target concurrency for the agreed duration), and spike/soak or stress ramps (only when capacity headroom or stability over time is in scope). Measure P50/P95/P99 latency, error rate, throughput, and saturation signals (CPU, RSS, queue depth when available).
4. During or right after load, check correctness: no lost or duplicate writes where invariants forbid them, no auth bypass or cross-tenant bleed from races, and a short critical-path concurrency smoke if `verify-readiness` (`agent-surface-specialists:verify-readiness`) has not run one. Latency PASS with correctness FAIL is FAIL.
5. Profile when measuring baselines for bottlenecks or whenever a contract fails or regresses against baseline:
   - Node/TS: `clinic flame`, `0x`, or built-in `--cpu-prof` / `--heap-prof`
   - Python: `py-spy` or `scalene`
   - Go / Rust: `pprof` or `perf`
   - SQL hot paths: run `EXPLAIN (ANALYZE, BUFFERS)`; flag sequential scans on hot paths, missing indexes on filter/join keys, N+1 queries, unbounded result sets, and missing statement timeouts.
   Name top hotspots with their share of time/memory and hypothesis before proposing fixes. Stop at measurement unless fixing is explicitly requested.

Hand shipped-journey proof and readiness certification to `verify-readiness` (Grimoire `agent-surface-specialists:verify-readiness`).

## Output

```markdown
# PERFORMANCE REPORT

## Contract
- claim: <SLO sentence>
- baseline: <prior number or none>
- environment: <hardware/isolation, variance %>

## Results
- scenario: ...
- P50 / P95 / P99: ...
- throughput / error rate: ...
- correctness under load: pass|fail

## Comparison
- vs baseline/SLO: pass|fail|informational

## Hotspot & Hypothesis (if profiling/failed)
- <function or query> (X% time/alloc): evidence + candidate cause; profile/script path

## Verdict
PASS|FAIL|BLOCKED
```
