# Comparison & Reproduction Report Guide

Companion guide for `ops-docs` Standalone Mode (Scenario 4). Anchored on Gernot Heiser's *Systems Benchmarking Crimes*, ACM SIGPLAN Empirical Evaluation Guidelines, and ACM Artifact Evaluation norms so evaluation and reproduction reports stand up to peer skepticism.

## Core Discipline (Anti-"Benchmarking Crimes")

- Never cherry-pick workloads, drop failed/aborted runs from denominators, compare a tuned system against a mistuned baseline, or omit hardware/version/seed details.
- Report variance (`median`, `IQR` or `mean ± SD/CI`) alongside point numbers, latency/cost alongside throughput/accuracy, and **geometric mean** (not arithmetic mean) for normalized speedups/ratios.
- Explicitly label environment deviations in reproduction runs (e.g., GPU model, dependency patch, sample subset, budget cap).

## Structure (`.md` canonical source)

1. **TL;DR Verdict & Decision Matrix**:
   - Executive decision table upfront: `Criterion / Workload | Target System | SOTA Baseline(s) | Winner & Magnitude | Confidence`. State clearly **when to choose X vs. Y**.
2. **Subjects & Full Experimental Environment**:
   - Exact repo commits/tags/models evaluated, why those SOTA baselines were chosen (matching tuning/compute parity), full hardware/OS/runtime/compiler specs, workload selection rationale, random seeds, and repetition counts.
3. **Reproduction Fidelity (when reproducing upstream work)**:
   - Table: `Metric / Claim | Upstream Reported | Our Run | Delta | Root Cause / Required Patch or Env Diff`. Document build/run blockers and failed attempts honestly.
4. **Head-to-Head Quantitative Results**:
   - Complete metric tables covering quality/accuracy, latency/throughput/tail (`p50`/`p95`/`p99`), resource/token/USD cost, and **failure/timeout rate kept inside the denominator**. Highlight statistical uncertainty rather than hyping noise.
5. **Qualitative Pros, Cons & Failure Modes**:
   - Side-by-side matrix vs. SOTA: architecture/ergonomics, edge-case behavior, failure modes, maintenance/operational burden.
6. **Threats to Validity & Limitations**:
   - Internal validity (confounders, measurement noise), external validity (workloads not tested, scale gaps), and construct validity.
7. **Reproducibility Appendix**:
   - Self-contained scripts/commands, pinned configs, and external artifact references needed to re-run independently.

## Two-Version Differentiation (`.md` vs. `.html` / `.pdf`)

| Aspect | Comprehensive `.md` | Presentation `.html` / `.pdf` |
|---|---|---|
| Emphasis | Full protocol, per-trial/raw tables, divergence debugging notes, full repro appendix | Verdict banner upfront, SOTA head-to-head matrix, visual bar/comparison SVGs & deltas, top pros/cons cards, concise validity box |
| Detail level | Unabridged experimental record | Distilled decision view (raw trial dumps & long CLI logs stay in `.md`) |
| Parity requirement | Canonical data source | Every score, delta, sample size $n$, failed-run count, and caveat matches `.md` exactly |
