---
name: dev-fix
description: "Use when diagnosing and fixing a bug, regression, test failure, or runtime error end-to-end. Do NOT use for building new features (dev-feature), spec-only RED writing without patching (dev-spec Mode 1), or structural cleanup without a bug (dev-refactor)."
---

## Objective

Trace a bug to its true root cause, lock both the exact original failure and a targeted regression test, apply the minimal durable fix, and prove it without harming sibling paths or test integrity.

Reproduce the failure and trace its root cause before editing whenever runnable (if automated reproduction is infeasible, prove the defect from code or logs and document the gap). Pause to re-diagnose or ask if repeated attempts stop producing new diagnostic signal (`rules/hitl.md`).

If an active `.agent-surface/workflows/current.json` formal run exists, pair execution with `workflow-worker` in Grimoire (`grimoire_get`, pack `agent-surface-specialists`) to follow `FILESCOPE`, store `evidence_refs`, write `worker.json`, and advance the ledger.

## Phase 1: Reproduce & Diagnose Root Cause

1. Reproduce reliably using the exact reported failing command, input, or scenario before editing anything.
2. Read the complete error output, stack trace, and logs without skipping frames; inspect the offending module, callers, config, and recent changes.
3. Trace bad values/state backwards to where they originate (not merely where they crash). When root cause involves taint flow, races, concurrency, or unclear security boundaries, invoke `qa-trace` first.

## Phase 2: Lock Regression Test & Original Case

1. Write a failing regression test (in the nearest test suite or `tests/regressions/`) that fails specifically because of the bug; run it and confirm the expected pre-fix failure. If automated repro is genuinely infeasible (hardware, production-only config, async race, external service), document why and design equivalent verification.
2. **Preserve the full original failing check**: when writing a narrower or faster diagnostic regression test, **never relax or substitute the exact original acceptance criteria** (e.g. testing `0711` when the bug requires exact mode `0700`, or testing a helper when an installer/CLI path failed). Keep the exact original failing input and expected outcome attached so both run before completion.

## Phase 3: Minimal Root-Cause Patch

1. Fix the causal logic where the invariant actually breaks — do not wrap broken behavior in silent fallbacks, flags, or catch-and-ignore guards (`rules/code.md`).
2. If the patch keeps growing workarounds around a premise that now looks wrong, run the `dev-chore` checkpoint (Grimoire) before adding another layer.
3. Check sibling call sites, alternate entry points, async readers, and config modes that share the same flawed assumption and fix them consistently within scope.
4. Touch only lines needed for the fix; never bundle unrelated cleanup or feature changes (use `dev-refactor` or `dev-feature` separately), and never weaken tests, linters, or security checks to make a gate green.

## Phase 4: Verify Original + Regression + Impacted Suite

1. Run the focused diagnostic regression test -> confirm it now passes (having failed pre-fix).
2. **Re-run the exact original user-reported failure / acceptance repro** end-to-end and verify its exact expected output holds.
3. Run impacted suites (and full checks if on a critical or shared boundary; pair with `verify-test` if discrimination or substitutes are in question). Delete temporary debug scripts/logs before reporting, and do not commit unless requested (`/ship-commit`).

## Output

Report root cause, exact changed files, pre-fix FAIL -> post-fix PASS evidence for both the diagnostic regression test and the original failing scenario, plus impacted test results.
