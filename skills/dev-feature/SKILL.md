---
name: dev-feature
description: "Use when implementing a planned feature, enhancement, or intentional behavior change end-to-end with tests and real entrypoint verification. Do NOT use for bug fixes (dev-fix), spec-only RED gates (dev-spec), or behavior-preserving refactors (dev-refactor)."
---

## Objective

Ship real, cleanly wired behavior that fits the repository's architecture like native code—free of copy-paste local hacks, speculative abstraction bloat, unwired dead scaffolding, and fake verification. *(Scope boundary: planned features and intentional behavior changes only—route bug fixes to `dev-fix`, spec-only RED contracts to `dev-spec`, and behavior-preserving restructuring to `dev-refactor`.)*

- **Scope & Compatibility Precedence**: Follow current accepted user requirements and verified repository contracts first. Prefer established repository conventions when generic skill defaults conflict with them, surface stale repository instructions explicitly, and preserve unaffected caller behavior unless the requirement intentionally changes it. When an unspecified edge case already has observable behavior on existing inputs, characterize and preserve it; if the requested feature makes preserving that behavior impossible, surface the conflict (`rules/hitl.md`) before introducing a new rejection or normalization policy.
- **Real Execution Only**: Never hardcode return values, stub required runtime paths, or fake production behavior.
- **Test Honesty (`rules/test.md`)**: Never mock the unit under test, weaken/delete existing assertions merely to turn gates green (`expect(true).toBe(true)` is sabotage), or claim integration/E2E proof from a substitute. Document any unavoidable external boundary substitute (`SUBSTITUTE_JUSTIFICATION`); constructed inputs consumed by real code paths are not substitutes.
- **Workflow & `FILESCOPE` Rule**: Write `worker.json` and run `agent-surface workflow apply` **only** when `.agent-surface/workflows/current.json` names a non-null `run_id` whose `run.json` is active and dispatches `dev-feature` (or `workflow-worker` paired with it) as `workflow_next_skill`; in that case, pair execution with `workflow-worker` in Grimoire (`grimoire_get`, pack `agent-surface-specialists`, when wired) to follow `FILESCOPE`, write `worker.json`, and advance the ledger. **Anti-Slop Escape**: If clean reuse requires generalizing a shared helper/type outside `FILESCOPE`, **do not duplicate code inside `FILESCOPE` to dodge the boundary**—record the exact shared symbol in `worker.json` and request scope expansion (`rules/hitl.md`).

## Execution Modes & Verification Depth

Scale **verification and cold-review rigor** with risk, decoupled from parallel writing (`rules/task.md`):

- **Focused (`Low Risk`)**: Localized 1–2 module change with a clear seam and no shared-contract, security, concurrency, or schema risk. Single writer; skip companion reads unless a subtle trade-off emerges. Run Phase 1 inline, lock data shapes, implement, verify the deliverable entrypoint, and run an inline self-review & Deslop pass.
- **Standard (`Cross-Module / Moderate Risk`)**: Multi-module or fullstack feature without breaking public/security/concurrency/schema risk. Read both `references/taste-and-pitfalls.md` and `references/parallel-and-critique.md`. Optionally dispatch parallel read-only Scouts in Phase 1; keep a single writer by default (split parallel slice Workers in Phase 3 *only* when slices touch strictly disjoint file sets behind a frozen shared contract); run an **inline cold self-review** in Phase 4 (dispatch an independent cold auditor subagent only if explicitly requested or elevated risk emerges).
- **High-Risk (`Shared Contract / Security / Concurrency / Schema`)**: Read both `references/taste-and-pitfalls.md` and `references/parallel-and-critique.md`. Retain **one writer** whenever shared contracts or coupled state evolve together; split parallel coding slices *only* across strictly non-overlapping file ownership after freezing the shared contract. Dispatch **at most 1 automatic cold `Spec & Deslop Auditor` subagent** in Phase 4 under session defaults (`rules/tool.md`, disclosing a sequential cold pass if delegation is unavailable); after fixing confirmed findings, re-run affected verification directly without launching recursive re-audits.

## Phase 1: Full-Repo Recon & Architectural Premise Gate (Pre-Edit)

Do NOT stop at the nearest file and start typing. Before editing any production file:

1. **Wide Reuse & Idiom Census** *(optional parallel read-only Scouts in `Standard` / `High-Risk`)*:
   - Search across the *entire repository* for existing domain types, parsers, validators, error envelopes, config loaders, retry/concurrency primitives, and sibling features (consult repo contract docs or `/arch-contract` when installed/defined).
   - Use repository-native symbol navigation or a configured language server first for semantic references, `ast-grep` (always invoke the full binary name `ast-grep`, never `sg`) for structural syntax patterns when available, and text search (`rg`) as fallback—inspecting matched callers' actual contracts.
   - Inspect manifests and lockfiles (`Cargo.toml`, `package.json`, `pyproject.toml`, `go.mod`) to verify exact installed library versions and APIs—never hallucinate methods from stale training memory. Vet any genuinely necessary new dependency via `/ops-deps` (explicit command, when installed) only after confirming stdlib and existing dependencies cannot solve it cleanly.
2. **Pre-Edit Premise & HITL Tripwire (`rules/hitl.md`)**:
   - **Architectural Doubt Gate**: If reconnaissance reveals that the requested feature forces state into the wrong owner, requires workarounds against a flawed abstraction, silently breaks an existing API/ABI/schema/CLI contract without a migration plan, or contains material product ambiguity—**STOP BEFORE WRITING PRODUCTION CODE**.
   - Halting pre-edit with a concise 2-option trade-off is a high-value engineering outcome, never a failure. Also pause when human-only action (credentials/device/CAPTCHA) is required or repeated attempts yield no new signal.

## Phase 2: Data Shapes, Seam Selection & Test Contract

Design data structures and module seams *before* writing control flow (see `references/taste-and-pitfalls.md` in `Standard` / `High-Risk`):

1. **Data Shapes First (`Parse, Don't Validate`)**: Define core structs/enums/schemas so invalid states are unrepresentable after boundary parsing, eliminating repetitive downstream `if/else` checks.
2. **Semantic Reuse & Concrete-First Abstraction**:
   - *Semantic Reuse*: Treat `~70%+` structural overlap only as an informal cue to inspect an existing primitive. Reuse existing behavior unchanged when it already fits; generalize **only** when consumers share an invariant, architectural ownership, and expected reason to change, and verify every existing caller's observable contract (ordering, error types, edge inputs, scaling). Never couple unrelated domains solely because implementations look similar.
   - *Concrete-First Abstraction*: Prefer concrete types and functions by default. Introduce a new `trait`/`interface`, builder, or strategy layer only with a current justification—multiple live consumers sharing behavior, an established repository architectural boundary, external I/O / clock / storage isolation, complex value construction, or deterministic verification—never speculative future extensibility.
3. **Freeze Shared Spine (`Optional Parallel Prerequisite`)**: Write or lock shared type definitions, wire schemas, error types, and function signatures *before* dispatching any parallel coding subagents so slices cannot drift.
4. **Lock Behavioral Contract**: State exact acceptance cases (happy path, boundary/empty, sad/error paths, authz/tenant isolation, backward compatibility of untouched callers) and write/update targeted behavioral tests touching real entrypoints.
   - **Upstream `dev-spec` Seal Integration**: If handed a verified `dev-spec` Seal, treat all sealed `F2P` and `P2P` test functions as **immutable read-only acceptance gates** (do not re-author duplicate public specs or alter locked assertions); replace any `dev-spec RED seam` hollow stubs with real logic (escalating pre-edit if Phase 1 recon shows a seam signature conflicts with repo types), append slice-internal unit tests only as needed, and verify zero edits/deletions to sealed test bodies since the Seal in Phase 4 (`SPEC_DEFECT` per `rules/hitl.md` is the sole exception).

## Phase 3: Slice Implementation (Single Writer by Default; Parallel Only When Disjoint)

Implement in cohesive vertical slices (or optional parallel subagent slices over **strictly non-overlapping file sets in isolated worktrees** per `references/parallel-and-critique.md`):

- **Deliverable Entrypoint Scope**: Identify the actual requested deliverable and its supported caller. A requested public library/package API, SDK method, or component export is itself a valid entrypoint—register routes, CLI flags/subcommands, config hooks, migrations (`ops-db-migrate` in Grimoire `pack: "agent-surface-specialists"`, when wired), and extra callers only where the accepted requirement depends on them, and verify backward compatibility of every modified existing caller.
- **Explicit Sad-Path & Boundary Hygiene (`rules/code.md`)**: Handle timeouts, partial-write cleanup/rollback, cancellation, empty/large inputs, and authz checks explicitly; never leak secrets/PII into logs.
- **Frontend / UI Slices (when touched)**: Match existing router, data-fetching/cache layer, design tokens, and state placement (URL for shareable view state; local state for transients; server cache for remote data). Cover loading, empty, error, permission-denied, and pending-mutation states while preserving semantic HTML, keyboard navigation, and focus.
- **Mid-Flight Weight Circuit Breaker**: If implementation starts accumulating unexpected wrappers, flags, duplicate rule copies, or cross-layer hacks, halt and run the `dev-chore` checkpoint (Grimoire, when wired)—or trigger the Phase 1 HITL tripwire if the design premise proved wrong.

## Phase 4: Real-Entrypoint Proof & Cold Deslop Audit

1. **Integration & Real-Entrypoint Verification**:
   - Run focused behavioral tests, existing-caller compatibility tests, impacted suites, `typecheck`, and `lint` (use native `verify-test` when auditing test quality, and fetch `lint-*`, `verify-edge`, or `verify-performance` from Grimoire when wired and warranted).
   - Exercise the **real deliverable entrypoint** (public package API, CLI invocation, HTTP/RPC handler pipeline, or real browser rendering/network/console flow via any available real browser route for UI changes—never DOM snapshots or mocked internal helpers alone; if no real browser or required external runtime is available in the environment, report `PARTIALLY_VERIFIED` naming the unexercised acceptance layer honestly rather than `COMPLETED`).
   - Optionally check duplication on touched paths (e.g., `jscpd` when installed) and evaluate any matches semantically rather than mechanically.
2. **Bounded `Spec & Deslop` Review (`Inline` for `Focused` / `Standard`; `<= 1` Automatic Cold Subagent for `High-Risk` or Explicit Request)**:
   - For `Focused` / `Standard`, run an inline self-review checking spec wiring, compatibility, sad paths, and bloat removal. For `High-Risk` (or explicit user request), dispatch **at most 1 automatic fresh zero-history, strictly read-only subagent** under session model/permission defaults (`rules/tool.md`, disclosing a sequential cold pass if delegation is unavailable), passing *only* the original user spec, mid-session user corrections, settled contract decisions, task-scoped diff covering **staged (`git diff --cached`), unstaged (`git diff`), and task-scoped untracked new files** relative to the task baseline (excluding unrelated user edits), and raw gate outputs (`references/parallel-and-critique.md`).
   - Evaluate every finding against accepted requirements, verified repository contracts, and legitimate boundary justifications. Do not encode invented product policy for unspecified edge cases or lock unrequested error prose (escalate material policy ambiguity via `rules/hitl.md`). Apply confirmed fixes/deletions and **re-run all impacted verification gates directly—never automatically launch recursive re-audit subagents**. *(Defer out-of-scope module restructuring to `dev-refactor` and repo-wide debt sweeps to `/ops-clean`.)*
3. **Git Discipline**: Clean all temporary debug artifacts; refresh generated files only when required by repo generators; do not commit or push unless requested (`rules/git.md`, `/ship-commit`).

## Output (Concise Maintainer Summary)

Keep the report factual and direct (`rules/core.md`); let exit codes, observed behaviors, and diffs carry the claim.

```markdown
## dev-feature Summary — {COMPLETED | PARTIALLY_VERIFIED | BLOCKED | HITL_DESIGN_CHECK}
Mode: {Focused|Standard|High-Risk} · Changed Files: {count}

### 1. Design & Reuse Decisions
- **Reused / Unified Primitives**: `{existing symbols reused or extended, or "none"}`
- **Data Shapes & Wiring**: `{core types/contracts introduced and deliverable entrypoint anchor}`

### 2. Changes by Slice
- `{file_or_module}`: {factual description of behavior implemented}

### 3. Verification Evidence
- **Entrypoint, Compatibility & Behavioral Tests**: `{exact commands}` -> `{pass/fail counts, exit code}`
- **Toolchain / Browser / Contract Gates**: `{typecheck, lint, browser flow, audit results}`
- **Deslop & Cold Audit**: `{gaps closed / bloat removed + re-verification status, or inline pass for Focused}`
- **Known Limits / Unrun Checks**: `{explicit unverified external dependencies or substitutes, or "none"}`
- **Commit Readiness**: `{ready for /ship-commit | blocked on X}`
```
