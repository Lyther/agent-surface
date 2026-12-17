---
name: dev-fix
description: "Use when diagnosing and fixing a bug, regression, test failure, crash, flaky behavior, or runtime error end-to-end. Do NOT use for new features (dev-feature), spec-only RED tests (dev-spec), or behavior-preserving refactors (dev-refactor)."
---

## Objective

Trace a defect back to where the invariant first corrupts, lock an equivalence-class regression spec alongside the exact original failure, restore the invariant at its earliest controllable causal origin (plus explicit recovery when defective persisted/external state already exists), and prove the fix survives adversarial scrutiny without harming sibling paths or test integrity. *(Scope boundary: bug/regression fixes only—route planned features to `dev-feature`, spec-only RED contracts to `dev-spec`, and behavior-preserving restructuring to `dev-refactor`.)*

**Core Iron Laws**:

1. **No Production Edits Before Causal Proof**: Never touch production code until you can name the exact broken invariant and trace `Defect Origin -> First Infected State -> Failure Site`.
2. **True Meaning of "Minimal"**: Minimal means *the smallest invariant-restoring change at the causal origin with zero unrelated churn*—NEVER *"the fewest lines of defensive `if`/fallback/catch glue at the crash site."*
3. **Workflow & `FILESCOPE` Escape Rule**: Write `worker.json` and run `agent-surface workflow apply` **only** when `.agent-surface/workflows/current.json` names a non-null `run_id` whose `run.json` is active and dispatches `dev-fix` (or `workflow-worker` paired with it) as `workflow_next_skill`; in that case, pair execution with `workflow-worker` in Grimoire (`grimoire_get`, pack `agent-surface-specialists`, when wired) to honor `FILESCOPE`, store `evidence_refs`, write `worker.json`, and advance the ledger. **Critical**: If root-cause tracing proves the true defect origin or an unguarded sibling path lives *outside* `FILESCOPE`, **never apply a downstream symptom band-aid inside `FILESCOPE` to stay in bounds**—record the exact out-of-scope file/symbol proof in `worker.json` and pause/escalate (`rules/hitl.md`) to expand scope.

## Complexity Tiers & Subagent Routing

- **Tier S (Single-function obvious 1-hop defect: clear typo, off-by-one, broken import/type)**: Single-thread execution; skip companion reads unless a subtle boundary emerges. Complete inline Root-Cause Record + 4-Cell Spec Matrix before patching and inline self-review in Phase 4.
- **Tier M (Multi-function/multi-file bug, state/contract regression, subtle edge case without cross-subsystem concurrency/security risk)**: Read both `references/root-cause-methodology.md` and `references/spec-matrix-and-breaker.md`. Optionally dispatch read-only Tracer subagents during Phase 1 when call graphs are deep; default to single-agent implementation and an **inline Sham-Patch & Equivalence self-review** in Phase 4 (dispatch a cold Breaker subagent only if explicitly requested or high risk emerges).
- **Tier L (Cross-subsystem state corruption, concurrency/race/TOCTOU, security/taint bug, intermittent flake, or previously failed fix)**: Read both `references/root-cause-methodology.md` and `references/spec-matrix-and-breaker.md`. Invoke `qa-trace` first when taint flow, races, concurrency, or unclear trust boundaries are involved. Use parallel read-only Tracer subagents for competing hypotheses and sibling census in Phase 1, and dispatch **at most 1 automatic cold `Patch & Spec Breaker` subagent** in Phase 4 under session defaults (`rules/tool.md`, disclosing a sequential cold pass if delegation is unavailable)—re-running verification directly after fixes without recursive re-audits.

## Phase 1: Reproduce & Prove Root Cause (Pre-Edit Gate)

1. **Exact Reproduction**: Reproduce reliably with the exact reported failing command, input, or scenario before editing anything. Read complete error outputs, stack traces, and logs without skipping frames. *(If automated repro is genuinely infeasible due to hardware, external infra, or rare async timing, build the closest deterministic local harness or prove the exact state trace from code + logs, and carry that unavailable acceptance layer explicitly through Phases 2, 4, and Output.)*
2. **Backward Infection Trace**: Trace corrupt values/state backward past pass-through frames to where bad state *originates* (`Defect Origin`), not merely where execution crashes (`Failure Site`). If claiming `Defect Origin == Failure Site`, explicitly prove every upstream caller passes contract-valid inputs.
3. **Hypothesis Falsification (`Tier M/L`, when causal uncertainty remains)**: Formulate and test competing causal hypotheses via read-only probes, temporary boundary logs, working-vs-broken path diffs, or `git log -S` inspection (`references/root-cause-methodology.md`). Remove any temporary diagnostic logs/probes **before** locking the Phase 2 RED baseline so they never contaminate pre-patch behavior. Do not manufacture implausible filler theories once direct trace and reproduction already prove the exact mechanism.
4. **Sibling & Blast-Radius Census**: Search the repository for sibling call sites, alternate entrypoints (CLI, HTTP/RPC, batch, background worker, retry/resume), symmetric serializers/deserializers, and config modes sharing the same broken assumption. Use configured LSP / symbol references first when available, `ast-grep` (always invoke the full binary name `ast-grep`, never `sg`) for structural bug patterns, and `rg` as fallback. Mark each `in-fix` or `already-guarded (file:line)`.

*Gate 1 Check*: Do not proceed until `Defect Origin`, `Broken Invariant`, `Sibling Census`, and `FILESCOPE` coverage are established.

## Phase 2: Lock Equivalence-Class Spec Matrix (RED Before Patch)

Design tests *after* proving the root cause (so tests target the full broken invariant rather than a single symptom) and *before* editing production code (see `references/spec-matrix-and-breaker.md` in `Tier M/L`):

- **Upstream `dev-spec` Seal Integration**: If invoked with an active `dev-spec` Seal, treat its locked `F2P` and `P2P` test functions as **read-only Cell 1 & Cell 3 anchors** (never edit, relax, skip, or delete them); append newly traced causal variants, sibling-entrypoint checks, and post-state assertions (`Cell 2 & Cell 4`) alongside them. Write and execute existing-symbol cases before patching so they fail `RED` pre-patch; record planned white-box assertions targeting newly introduced post-fix internal helpers/types during Phase 2, then add and execute them in Phase 3/4 once those symbols exist (verifying fault bite via `verify-test` mutant probing) so premature imports never abort pre-patch test collection. Escalate objective spec contradictions exclusively via `SPEC_DEFECT` (`rules/hitl.md`).

1. **Cell 1 — Verbatim Original Repro**: Preserve the exact original failing entrypoint, input, and acceptance criteria—never relax thresholds or substitute an internal helper for a broken CLI/API/installer path (e.g., testing `0711` when `0700` is required). When verbatim live repro is genuinely infeasible (per Phase 1), lock the closest deterministic harness reproduction and record the unexercised acceptance layer explicitly.
2. **Cell 2 — Causal Equivalence & Boundary Variants**: Cover **distinct reachable variants** exercising the *same underlying invariant breach* across applicable boundaries (empty/zero/extremes, ordering/re-entrancy/idempotency, sibling entrypoints, partial-failure cleanup); use seeded property checks where broad input, ordering, or serialization domains warrant. A localized single-manifestation defect need not invent artificial filler variants. Keep pre-patch tests scoped to existing symbols; defer unit tests importing brand-new post-fix helpers until Phase 3 once those symbols exist.
3. **Cell 3 — Adjacent Valid Preservation**: Test legitimate inputs tightly bordering the broken condition to ensure the fix does not over-reject valid behavior.
4. **Cell 4 — State & Anti-Masking Assertions**: Assert exact return payloads, post-execution state invariants, side effects, or specific error variants—never merely "did not panic / exit 0"—so a silent error-swallowing patch still fails RED.

*Gate 2 Check*: Run the existing-symbol spec matrix pre-fix (after stripping Phase 1 diagnostic probes). Confirm Cell 1 (or deterministic harness repro) and any existing-symbol Cell 2 defective variants fail **RED for the expected causal reason**, while Cell 3 preservation controls pass **GREEN**.

## Phase 3: Causal Root-Cause Patch

1. **Fix at the Origin (+ Persisted/External State Recovery)**: Restore the invariant at the earliest controllable `Defect Origin` and all `in-fix` sibling sites from Phase 1. Where defective state is already persisted in user environments or arrives from an unmodifiable external producer, pair the producer fix with explicit migration, recovery, or boundary-compatibility handling rather than breaking existing live data. Where boolean flag soup or ambiguous sentinel values caused the bug, tighten the local type/state representation so the invalid state cannot arise silently.
2. **Zero Band-Aids (`rules/code.md`)**: Do not mask broken state with silent fallbacks, `catch`-and-ignore blocks, crash-site default coercion, hardcoded issue literals, arbitrary `sleep` padding, `"test_mode"` switches, or weakened tests/linters.
3. **Scope Discipline**: Touch only files/lines required to restore the invariant across the causal blast radius; do not bundle unrelated module refactoring (`dev-refactor`), repo-wide sweeps (`/ops-clean`), or new features (`dev-feature`).
4. **Progress-Based Circuit Breaker**:
   - If consecutive patch attempts fail without narrowing the causal trace or introduce whack-a-mole regressions, stop editing immediately, revert **only this session's speculative edits** (never `git reset --hard` or `git checkout .` on a dirty working tree), and re-verify Phase 1 premises.
   - When further probes stop yielding new diagnostic signal or expose a broken architectural premise, run the `dev-chore` checkpoint (Grimoire, when wired) or pause and escalate with diagnostic evidence (`rules/hitl.md`).

## Phase 4: Adversarial Verification & Impacted Suites

1. **Clean Probes**: Delete all temporary diagnostic logs, print statements, and scratch scripts before final verification.
2. **Matrix + Verbatim Repro**: Run the Phase 2 Spec Matrix and confirm **Cell 1 (original public repro) and existing-symbol Cell 2 causal variants transition `RED -> GREEN`, Cell 3 preservation controls remain `GREEN -> GREEN`, any newly introduced internal-helper white-box tests pass `post-fix GREEN` with isolated fault discrimination (`verify-test`), and Cell 4 post-state/anti-masking assertions hold**; re-run the **exact original user-reported command/scenario** end-to-end when available (or record the unavailable hardware/external acceptance layer honestly).
3. **Bounded `Patch & Spec Breaker` Review (`Inline` for `Tier S/M`; `<= 1` Automatic Cold Subagent for `Tier L` or Explicit Request)**: For `Tier S/M`, run an inline sham-patch, sibling-bypass, and post-state check. For `Tier L` (or explicit user request), dispatch **at most 1 automatic fresh zero-history, strictly read-only subagent** under session model/permission defaults (`rules/tool.md`, disclosing a sequential cold pass if delegation is unavailable), using `references/spec-matrix-and-breaker.md` and passing *only* the original bug statement, mid-session user corrections/contract notes, task-scoped diff covering **staged (`git diff --cached`), unstaged (`git diff`), and task-scoped untracked new/modified files** relative to the task baseline (excluding unrelated user edits), and raw gate receipts. Fix confirmed contract/equivalence gaps (do not invent product policy on unspecified edges) and **re-run all impacted tests, typechecks, and linters directly without automatically launching recursive re-audit loops**. *(Pair with native `verify-test` when deeper isolated fault probing is needed.)*
4. **Regression & Toolchain Sweep**: Run impacted test suites, linters, and typechecks (run full checks when touching shared contracts or core primitives). Do not commit unless requested (`/ship-commit`).

## Output

```markdown
## dev-fix Summary — {RESOLVED | PARTIALLY_VERIFIED | BLOCKED | ESCALATED}
Tier: {S|M|L} · Changed Files: {count}

### 1. Root-Cause Proof
- **Defect Origin**: `{file}:{line}` ({producer / broken state transition})
- **Broken Invariant -> Failure Site**: {how corrupt state propagated to `{crash_file}:{line}`}
- **Sibling Census**: {checked paths; sibling sites patched vs already guarded}

### 2. Patch Applied
- `{file}`: {causal fix and any persisted/external state recovery applied without masking}

### 3. Verification Evidence (Pre-Fix RED -> Post-Fix GREEN)
- **Original Verbatim Repro**: `{command/case}` — `FAIL ({pre}) -> PASS ({post})` {or `HARNESS_ONLY / BLOCKED ({unavailable acceptance layer})`}
- **Equivalence-Class Spec Matrix**: `{test_file}` — Cell 1 & existing-symbol Cell 2 `FAIL -> PASS`, Cell 3 `PASS -> PASS`, new-internal-symbol checks `{post-fix PASS + isolated fault probe | n/a}` ({variant summary})
- **Breaker Review**: `{SOLID | findings resolved + re-verified | inline Tier S/M | sequential fallback}`
- **Impacted Suites & Gates**: `{executed commands and pass counts}`
```
