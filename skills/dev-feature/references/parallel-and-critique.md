# Optional Parallel Decomposition & Cold Deslop Critique

## 1. Contract-First Parallel Workflow (Optional, Disjoint Slices Only)

Parallel slice coding is **optional**, never mandatory by task size. Keep **one writer** whenever a cohesive shared contract or coupled state evolves together (`rules/task.md`). Never spawn parallel coding subagents before freezing shared types and file boundaries—uncoordinated parallel coding creates mismatched structs and glue adapters.

### Step A: Parallel Read-Only Reconnaissance (Phase 1, Optional)

Spawn 2 fast read-only Scouts concurrently when a codebase is broad:

- **Scout 1 (Reuse & Idiom Mapper)**: Search the whole repo (via configured LSP / symbol lookup, `ast-grep` when available, or `rg`) for existing helpers, domain structs, validation/error patterns, config wiring, and test fixtures that the new feature should reuse or leave untouched. Return exact `file:line` symbols and caller contracts.
- **Scout 2 (Entrypoint, Contract & Toolchain Mapper)**: Map the deliverable entrypoint, affected callers, repo contract docs (`/arch-contract`, when defined), lockfile dependency versions, and exact build/lint/test commands.

### Step B: Lead Freezes the Spine (Phase 2 — Sequential)

Before any parallel edits, the Lead writes/updates the shared contract files directly:

- Shared domain types, enums, error variants, and function/interface signatures.
- Wire schemas / OpenAPI / Protobuf / TypeScript types shared across backend and frontend.
Verify the skeleton compiles/typechecks (any transient unimplemented body may not survive Phase 3).

### Step C: Disjoint-Slice Parallel Workers (Phase 3 — Only When Disjoint)

Partition remaining implementation into `2–4` independent slices ONLY when ownership is clean, touched file sets have **zero overlap** (`Slice_A_Files ∩ Slice_B_Files == ∅`), and each concurrent slice Worker runs in its own **isolated worktree** (`rules/task.md`, never mutating one shared checkout concurrently):

- Give each Worker:
  1. The frozen spine file paths (read-only for Workers; if a Worker discovers a spine signature flaw, it stops and reports back rather than mutating shared contracts unilaterally).
  2. Its strict disjoint file list + exact slice requirements, compatibility constraints, and sad-path rules.
  3. Applicable repo conventions (`rules/code.md`, `rules/test.md`).
- Each Worker implements its slice + slice tests and runs scoped checks.

### Step D: Lead Integration Wiring & E2E Proof (Phase 4 — Sequential)

The Lead integrates entrypoint wiring, verifies zero stubs remain anywhere in the tree, and runs **cross-slice end-to-end and compatibility tests through the real deliverable entrypoint** so seam mismatches between Workers are caught immediately.

---

## 2. Bounded Cold-Start `Spec & Deslop Auditor` Brief (`High-Risk` / Explicit Request, `<= 1` Pass)

Use inline self-review for routine `Focused` / `Standard` changes. For `High-Risk` features (shared contracts, authz/security, concurrency, persistence/migrations—or explicit user request), dispatch **at most 1 automatic fresh zero-history, strictly read-only subagent** with a model picked by assignment difficulty (`rules/tool.md`, disclosing a sequential cold pass if delegation is unavailable). Never launch recursive `"Reaudit"` subagents after applying fixes.

**Strict Context Isolation**:
Pass *only*:

1. Original user feature specification, acceptance criteria, mid-session user corrections, and settled contract decisions.
2. Task-scoped diff covering **staged (`git diff --cached`), unstaged (`git diff`), and task-scoped untracked new files** relative to the task baseline (excluding unrelated user edits) + read-only repository access.
3. Raw output of deterministic build, lint, compatibility, and test commands.
*Do NOT pass your planning notes, reasoning trace, or implementation narrative.*

**Instructions for Cold Auditor Subagent**:
> Review this feature implementation cold against the repository and current accepted specification. Do not praise anything. **An unspecified edge case is a question to investigate: establish the governing contract before prescribing a behavior, demanding a test, or asserting incidental error prose.** Perform two audits:
>
> 1. **Spec, Wiring & Compatibility Audit (Completeness)**:
>    - Map every accepted requirement to its **live deliverable entrypoint** (public package/library export, CLI, router, handler, or scheduler) and a **real behavioral test assertion** (`VERIFIED` | `UNWIRED` | `PARTIAL` | `MOCK_ONLY`).
>    - Check for unhandled contracted sad paths (timeouts, rollback/cleanup, empty/large inputs), missing server-side AuthZ/tenant scoping, cross-layer schema drift, or unintended regressions in modified existing callers. Verify the diff does not silently introduce new rejections or altered normalization for previously accepted inputs on unspecified edges. Flag genuine policy ambiguity separately rather than inventing a rule.
>
> 2. **Subtraction & Semantic Reuse Audit (Deslop / Good Taste)**:
>    - Search the repository for existing helpers/types with the **same invariant and ownership** that this diff unnecessarily reinvented locally—while flagging any forced coupling of unrelated semantics.
>    - List every unjustified wrapper, single-use factory/builder, unrequested config knob, dead internal struct field, or redundant internal check that can be **deleted or collapsed** without breaking stated requirements, externally serialized DTO/wire/DB/FFI/reflection schemas, or legitimate I/O, clock, storage, or architectural isolation boundaries.
>
> Return:
>
> - `VERDICT`: `CLEAN` | `NEEDS_WIRING_OR_FIX` | `NEEDS_DESLOP`
> - `GAPS`: Concrete missing wiring, compatibility regressions, broken contracted edge cases, or test-substitute violations with `file:line`.
> - `DELETE_OR_UNIFY_LIST`: Specific `file:line` bloat items to delete or collapse into existing repo symbol `X` (noting why no legitimate boundary requires it).
> - `POLICY_QUESTIONS`: Any unspecified edge case requiring user confirmation (`rules/hitl.md`) rather than invented policy.

**Lead Closure Rule (No Recursive Re-Audits)**: Evaluate every flagged item against accepted requirements, verified repository contracts, and legitimate boundaries; escalate material policy ambiguity rather than encoding a guess; apply confirmed fixes/deletions and **re-run all impacted build, lint, compatibility, and entrypoint tests directly without automatically dispatching another review**.
