---
name: ops-clean
phase: improve
description: "Audit and prune accumulated repository-wide debt (dead code, duplicate ownership, redundant wrappers, stale docs/scripts, and structural consolidation), with optional aggressive deletion and 10x-100x stretch performance modes."
---

## Objective

Reduce accumulated complexity and maintenance cost while preserving observable behavior and public contracts. Use `/ops-clean` for repository-wide debt audits and pruning; restructure a named module or function with `dev-refactor`, and route behavior changes or bug fixes to `dev-feature` or `dev-fix`.

## Input

- Target: default the repository.
- Domains: design, code, tests, dependencies, scripts, docs, assets, structure, generated, or all (default).
- Mode: `inspect`, `plan`, or `apply` (`apply` when the user asks to execute cleanup/refactoring, otherwise `inspect`).
- Intensity (default `standard`):
  - `standard`: conservative dead-code pruning and structural consolidation.
  - `aggressive`: opt-in deletion-budget mode that challenges whole abstraction layers, indirection wrappers, and compatibility shims for major code reduction without breaking pinned contracts.
  - `perf`: opt-in stretch optimization mode targeting order-of-magnitude (`10x–100x`) runtime speedups on real workloads while keeping 100% behavioral correctness.

## Contract Gate & Pinning Check

Before deleting, moving, or refactoring:

1. State current maturity and user-visible contract, judging every candidate against actual requirements rather than speculative abstractions.
2. Identify real build, test, package, and runtime entry points; preserve unrelated dirty work; distinguish tracked source from generated output, ignored local state, and vendored files.
3. **Pin behavior first**: establish the cheapest relevant baseline. When structural refactoring touches weakly tested code, add explicit pinning tests before changing structure. Never change public API without explicit scope, and never add features or hide bug fixes inside cleanup/refactoring.

## Net Simplification Rules

- Name the concrete owner, implementation, layer, dependency, configuration axis, script, test framework, or failure mode removed or consolidated; do not optimize raw line count.
- Prefer deletion and consolidation over rewriting; add an abstraction only when it eliminates real duplication or fulfills an accepted contract.
- Apply one structural transformation at a time; rerun the cheapest rejecting check after each batch and fix the code (never weaken tests/linters/gates) if checks fail.

## Debt Domains

- **Design**: wrong premises patched around by guards, speculative abstractions/adapters/flags without callers, ungrounded caps/limits/duplicate validation layers, unused schema fields, multiple owners for one state.
- **Code**: duplicated logic, dead branches, wrappers adding names without policy/isolation/reuse, hand-built parsers/protocols the existing stack or proven deps handle, unreachable defensive branches.
- **Tests**: tautological assertions, unjustified substitutes, flaky/skipped residue, orphaned helpers, tests pinning removed dead paths. Never delete a failing test merely because it is inconvenient.
- **Dependencies**: unused, duplicated, abandoned, vulnerable, or heavy packages (use the explicit `/ops-deps` command for a deeper audit when installed).
- **Scripts & Docs & Structure**: one-off investigation scripts, redundant build wrappers, contradicting/stale docs or historical handoff clutter in living docs, abandoned modules, empty dirs, mis-committed generated/cache files.

## Method & Stop Conditions

1. Inventory cheaply via manifests, dependency graphs, imports, and dead-code/compiler warnings before broad reading.
2. Verify no reflection/plugin/dynamic/external consumer depends on a candidate before deletion.
3. Group changes into reviewable single-concern batches, deleting replaced code, tests, docs, and schema together; regenerate owned generated outputs via their canonical producer.
4. Pause and clarify (`rules/hitl.md`) if canonical ownership is ambiguous, removal breaks a public/persistent contract, a replacement needs a material architecture/dep choice, or the design is broken beyond repair (`ops-nuke` only on explicit respawn choice).

## Stretch Modes (`aggressive` / `perf` — opt-in only)

Both stretch modes raise ambition without relaxing safety: behavior preservation, pinned correctness tests, and zero test/threshold tampering remain mandatory.

- **`aggressive` (Deletion Challenge)**: invert the burden of proof for every abstraction, wrapper, layer, adapter, and config axis in scope. Measure whether whole layers can be collapsed or removed cleanly without losing required behavior (`verify-edge` / `qa-trace` handle formal invariant proofs and past-bug property tests separately).
- **`perf` (10x–100x Stretch Optimization)**:
  1. **Lock correctness & benchmark baseline first**: capture an isolated, repeatable runtime baseline (variance noted) and run the covering correctness tests before editing. Never special-case or hardcode benchmark inputs or weaken edge/accuracy invariants.
  2. **Profile before editing**: identify the dominant execution hotspots via profiling (`cProfile`, `py-spy`, `perf`, line/allocation profiling); never optimize blind.
  3. **Challenge structural bottlenecks first**: reject minor micro-tweaks until you have challenged asymptotic complexity, inner-loop interpreter overhead (vectorization, batching, C/Cython/compiled kernels), unnecessary copies/allocations/conversions, repeated parsing/hashing/dispatch, lock/I/O serialization, and redundant recomputation.
  4. **Verify every batch**: rebuild extensions if applicable, re-benchmark under identical conditions, and run the full covering correctness suite after each step (`verify-performance` in Grimoire for deep profiling harnesses).

## Output

```markdown
## Contract & Pinning Baseline
- Maturity / preserved behavior:
- Domains & baseline check:

## Actions
| Item | Evidence | Action | Effect | Check |
| --- | --- | --- | --- | --- |

## Deferred / Result
- Removed or consolidated:
- Checks (before -> after):
- Size / complexity note:
```

Do not commit, publish, or deploy unless separately requested (`rules/git.md`).
