---
name: dev-refactor
description: "Use when simplifying, consolidating, or restructuring existing code (local cleanup or cross-module post-feature 'small reboot') while preserving external behavior: reshaping internal data structures to eliminate special cases, deleting needless wrappers/layers/flags, unifying true cross-module duplicates, fixing misplaced ownership, or flattening control flow. Do NOT use for behavior changes (dev-feature), bug fixes (dev-fix), or repository-wide debt sweeps (/ops-clean)."
---

## Objective

Reduce structural complexity and make the codebase genuinely easier to reason about and extend while preserving observable behavior. Success is measured by **named structural simplification** (a deleted indirection layer, collapsed boolean-flag soup, unified source of truth, broken dependency cycle, or eliminated special-case branch)—NOT by shuffling code into tiny shallow helpers or restyling syntax.

- **Priority Order**: Observable behavior -> accepted scope and ownership -> demonstrated structural simplification -> local style preferences.
- **Frozen Observable Behavior**: Same outputs, error semantics, observable side effects, wire/persisted formats, and public contracts unless the user explicitly authorizes an API change (`rules/hitl.md`).
- **No Stealth Bug Fixes**: If you uncover a latent bug mid-refactor, **do not fix it silently inside the refactor**—pin current behavior (or leave it untouched if unsafe to pin) and log exact `file:line` reproduction notes labeled `SUSPECTED_DEFECT_PRESERVED` for `dev-fix`.
- **Workflow & `FILESCOPE` Rule**: Write `worker.json` and run `agent-surface workflow apply` **only** when `.agent-surface/workflows/current.json` names a non-null `run_id` whose `run.json` is active and dispatches `dev-refactor` (or `workflow-worker` paired with it) as `workflow_next_skill`; in that case, pair with `workflow-worker` in Grimoire (`grimoire_get`, pack `agent-surface-specialists`, when wired) to follow `FILESCOPE`, write `worker.json` as `dev-refactor` with flat pre/post checks under `behavior_preservation`, and advance the ledger. **No Half-Migration Excuse**: If deleting a useless internal wrapper or unifying a cross-module duplicate requires updating internal callers outside `FILESCOPE`, **do not leave a permanent transitional shim behind**—record `out_of_scope_callers` under `behavior_preservation` with `status: BLOCKED` (`blocker.type: ambiguous_spec`) for `workflow-judger` `RESPEC` (or `rules/hitl.md` outside a formal run).

## Execution Modes & Bounded Independent Review

Scale verification rigor with boundary risk (`rules/task.md`) without adding recursive review loops:

- **Focused (`Local 1–2 File Cleanup`)**: Single-agent execution; skip companion reads unless a subtle seam emerges. Pin public seam -> apply micro-steps -> verify diff, preconditions, and gates inline.
- **Standard (`Multi-File Module / Post-Feature Cleanup`)**: Read both `references/structural-tactics.md` and `references/preconditions-and-auditor.md`. Optionally run a read-only Phase 2 **Global Structural Scout** when checking across directories; keep single-agent implementation and run an **inline applicable semantic-precondition & net-complexity audit** in Phase 4 (dispatch a cold auditor subagent only if explicitly requested or elevated risk emerges).
- **High-Risk (`Wire/Persisted Schemas, Concurrency/Locks, Hot Paths, or Wide Cross-Module Seams`)**: Read both `references/structural-tactics.md` and `references/preconditions-and-auditor.md`. Optional parallel read-only Phase 2 Structural Scouts -> explicit Expand-Migrate-Contract / Mikado step sequence -> dispatch **at most 1 automatic cold `Equivalence & Complexity Auditor` subagent** in Phase 4 under session defaults (`rules/tool.md`, disclosing a sequential cold pass if delegation is unavailable); after fixing confirmed issues, re-run affected gates directly without launching recursive re-audits.

## Phase 1: Pin Observable Behavior & Classify Test Seams

1. **Baseline Green Lock**: Locate real entrypoints, live callers, and existing test suites; run them and record the exact baseline green command and timing/pass count.
2. **Characterization Pinning (When Thin)**: If public/module-boundary coverage is sparse on branches you plan to touch, add characterization tests *through the stable public interface* first (`rules/code.md`, `rules/test.md`), capturing happy paths, edge inputs, and current error/side-effect behavior. Confirm these new pinning tests pass **GREEN on the untouched tree** before refactoring.
3. **Test Seam & Immutability Rules**:
   - **`dev-spec` Sealed Tests**: Keep locked test functions, fixtures, parameters, assertions, and execution coverage immutable (additive new tests in the same file remain permitted per `dev-spec` combo handoff rules).
   - **Unsealed Behavioral Tests**: Preserve the behavioral oracle, inputs, expected outcomes, and covered cases. Mechanical updates to moved internal module imports, internal call sites, or moved fixture locations are permitted when required by an internal move (never break a public package export path) and the oracle remains unchanged.
   - **Coupled Private-Wrapper Unit Tests & Unexpected `RED`**: Tests that directly import a dead branch or a private single-impl wrapper slated for deletion may be retired or repointed to the surviving module seam *only after* verifying public characterization tests cover the same equivalence branches. On unexpected `RED`, stop and distinguish behavioral drift, mechanical test coupling, and environment failure before proceeding—never weaken an assertion to restore `GREEN`.
4. **Unpinnable Stop Gate**: If behavior cannot be pinned locally (missing hardware, external proprietary state), stop and surface the risk (`rules/hitl.md`); proceed unpinned only on explicit user approval.

## Phase 2: Global Recon & High-Leverage Target Ranking

Zoom out beyond the last edited file (optional read-only Scouts in `Standard` / `High-Risk` per `references/structural-tactics.md`)—preferring configured LSP symbol references/rename when available, `ast-grep` (full binary name, never `sg`) for structural patterns, and `rg` fallback (optionally `jscpd` on touched paths)—and rank structural weight strictly by leverage:

1. **Data Shapes & State Invariants First**: Parallel maps/slices kept in sync by hand, boolean-flag permutations, stringly-typed states, or structs allowing illegal combinations that force repetitive downstream `if/else` guards.
2. **Needless Indirection & Transitional Leftovers**: Single-implementation internal `trait`/`interface`/factory/builder layers **that carry no policy, architectural boundary, or external I/O / clock / storage test-isolation role**, pass-through wrappers adding zero policy, single-valued config knobs, unreachable internal guards, and leftover `v1/v2` compatibility shims on purely internal APIs.
3. **Cross-Module Ownership & True Clones**: Feature Envy (Module A chaining into Module B's internals instead of moving logic to B), Shotgun Surgery (one rule scattered across multiple files), circular module imports, and cross-directory logic duplicating the **same domain invariant** (reuse existing repo primitives and check `lint-*` in Grimoire, when wired).
4. **Local Control Flow & Intent Naming**: Deep arrow nesting (flatten via guard clauses, `match`, or lookup tables) and mechanic names masking domain intent.
   - **Anti-Shallow-Split Rule**: Do **NOT** chop a cohesive sequential algorithm into half a dozen tiny private helpers passing 5+ local variables around. Extract a function *only* when it hides a self-contained sub-problem behind a narrow signature.
5. **Concrete Transformation Objective**: State a 1-sentence target before Phase 3 naming the destination owner/shape, the structural weight removed, and the boundary semantics preserved (or conclude `NO_CHANGE_JUSTIFIED` on discretionary open-ended reviews when candidate changes would compromise a genuine isolation or domain invariant).

## Phase 3: Precondition-Checked Micro-Steps

Transform incrementally, verifying semantic preconditions before each move (see `references/preconditions-and-auditor.md` in `Standard` / `High-Risk`):

1. **Check Hidden Semantic Preconditions**:
   - Preserve wire/persistence reflection names (explicitly pin `serde`/JSON/DB/CLI field tags before renaming identifiers).
   - Preserve expression evaluation order, short-circuit side effects, error variants, lock hold scopes, `await` cancellation points, and RAII/`defer` teardown order.
   - Preserve data-representation and collection semantics: distinguish absent (`null`/`None`/`undefined`) vs. empty vs. zero/default where callers rely on them, and preserve observable ordering, duplicates, key equality, aliasing, and mutation visibility.
2. **Separate Mechanical Moves from Structural Logic**: Perform pure file moves or symbol renames (using LSP rename when available) in isolated steps separate from control-flow or data-shape edits.
3. **Expand -> Migrate -> Contract (For Multi-Caller Internal Seams)**: Introduce the cleaner internal shape alongside the old one -> migrate callers one slice at a time while keeping tests green -> once static callers reach `0`, check applicable runtime consumers (reflection, registration, configuration, generated bindings, plugin discovery, package/`bin` entrypoints, and `argv`/filename/`__name__` startup guards). Whenever packaging, `bin`/executable registration, CLI/RPC dispatch, or startup guards are affected, invoke the **supported consumer entrypoint** and verify its observable response/protocol output—recording baseline and candidate results separately (not exit code `0` alone) -> **delete the obsolete internal path completely before finishing Phase 3** (escalating unresolved external compatibility or `FILESCOPE` constraints).
4. **Mikado Revert-on-Red Discipline (Dirty-Tree Safe)**: Rerun pinned checks after each step. If checks turn RED (beyond a trivial import typo), **immediately revert only that step's edits** to restore GREEN (never run `git reset --hard` or `git checkout .` on a dirty working tree)—never pile forward "fixes" onto a broken refactor. Isolate the prerequisite step first, execute it cleanly, then retry.
5. **Weight & Contract Circuit Breakers**: If a step starts *adding* layers, flags, or generic helpers, stop and run `dev-chore` (Grimoire, when wired). Pause via `rules/hitl.md` if genuine simplification requires changing an external public API or persisted schema.

## Phase 4: Equivalence Proof & Bounded Complexity Audit

1. **Full Gate Sweep**: Run baseline + characterization tests, wider impacted suites across callers, `typecheck`, and `lint` (plus `verify-performance` from Grimoire, when wired, if hot-path loops/allocations were touched).
2. **Bounded `Equivalence & Complexity` Audit (`Inline` for `Focused` / `Standard`; `<= 1` Automatic Cold Subagent for `High-Risk` or Explicit Request)**:
   - For `Focused` / `Standard`, run an inline applicable semantic-precondition and net-simplification audit on your diff. For `High-Risk` (or explicit user request), dispatch **at most 1 automatic fresh zero-history, strictly read-only subagent** under session defaults (`rules/tool.md`, disclosing a sequential cold pass if delegation is unavailable) using `references/preconditions-and-auditor.md`, passing *only* the refactor goal, mid-session user decisions, task-scoped diff covering **staged (`git diff --cached`), unstaged (`git diff`), and task-scoped untracked new files** relative to the task baseline (excluding unrelated user edits), touched files, and baseline/post-refactor gate outputs.
   - Fix confirmed drift or incomplete-migration findings and **re-run all impacted gates directly without launching recursive re-audit subagents**.
3. **Clean Handoff**: Remove any temporary scratch notes; keep refactor commits strictly separate from feature/fix commits (`rules/git.md`, `/ship-commit`).

## Output (Dry Maintainer Register — Zero Celebratory Fluff)

```markdown
## dev-refactor Summary — {COMPLETED | NO_CHANGE_JUSTIFIED | BLOCKED | HITL_CONTRACT_CHECK}
Mode: {Focused|Standard|High-Risk} · Changed Files: {count} · Net Delta: {+X / -Y LOC}

### 1. Named Removals & Structural Improvements
- **[REMOVED / COLLAPSED / RESHAPED]** `{symbol or file}`: {exact layer, duplicate rule, flag soup, or misplaced ownership eliminated} *(or for discretionary cleanup only, `NO_CHANGE_JUSTIFIED`: candidate considered, responsibility/invariant it would compromise, and why existing structure remains)*

### 2. Behavior-Preservation Evidence
- **Pinned Public / Sealed Suites**: `{command}` -> `{pre PASS count} -> {post PASS count}` (0 public assertions weakened)
- **Precondition & Toolchain Gates**: `{typecheck, lint, wire/serde tag parity, race/perf checks if applicable}`
- **Equivalence & Complexity Audit**: `{VERIFIED_SIMPLER | findings resolved + re-verified | inline Focused/Standard | sequential fallback}`

### 3. Deferred Items (Not Touched Inside Refactor)
- **Suspected Bugs Handed to `dev-fix`**: `{none | SUSPECTED_DEFECT_PRESERVED: file:line + observed current behavior}`
- **Out-of-Scope Public API Opportunities**: `{none | brief note}`
```
