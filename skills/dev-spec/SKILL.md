---
name: dev-spec
description: "Use when turning requirements or bug reports into discriminating F2P (RED) and P2P (GREEN preservation) executable specs and interface contracts before implementation: stops after locking RED/GREEN gates in spec-only runs (`/dev-spec` or staged cross-model handoff), or chains directly into `dev-feature`, `dev-fix`, or `dev-core` inside end-to-end TDD delivery."
---

## Objective

Compile human intent into an executable, cheat-resistant behavioral contract that proves what must change (`F2P: RED -> GREEN`) and what must not break (`P2P: GREEN -> GREEN`) before implementation begins:

- **Mode 1 — Spec-Only (Stop at Seal)**: Triggered on explicit `/dev-spec` requests or staged architecture/cross-model handoffs (e.g., after `/arch-roadmap`). Lock interface seams, `F2P` RED tests, and `P2P` GREEN preservation checks, verify their exact pre-implementation states, emit the **Spec Seal**, and **stop with zero production logic written**.
- **Mode 2 — Spec-First TDD Combo (Chain to GREEN)**: Triggered inside end-to-end feature/fix tasks, benchmarks, or autonomous TDD runs. Lock and verify the **Spec Seal** first, freeze locked test functions as **append-only immutable**, and transition seamlessly into `dev-feature`, `dev-fix`, or `dev-core` (Grimoire, when wired) until GREEN.

If an active formal workflow run exists (`.agent-surface/workflows/current.json` has a non-null `run_id` whose `run.json` is active), stay strictly inside the task's `FILESCOPE` and return the Spec Seal and test/command receipts as `evidence_refs` for the owning implementation worker—`dev-spec` never writes `worker.json` or runs `agent-surface workflow apply`.

## Cross-Model & Context Independence

- **Bounded Independent Spec Review**: Whenever runner tooling or staged orchestration configures cross-family routing (or the user requests it), separate Spec Author (`dev-spec`) and Implementer (`dev-feature`/`dev-fix`). Otherwise, use inline self-review for routine specs; on **High-Risk specs** (authz/security, money/quotas, persistence/migrations, concurrency, or breaking public contracts—or when explicitly requested), dispatch **at most 1 automatic cold `Spec Breaker` subagent** under session model/permission defaults (`rules/tool.md`, using `references/combo-handoff-protocol.md`, disclosing a sequential cold pass if delegation is unavailable) and never launch recursive re-audit loops after fixing findings.
- **Oracle First, Internals Second**: Derive expected outcomes from the user requirement, accepted `/arch-contract` / roadmap, external standards, or algebraic invariants *before* reading internal implementation logic. Read existing code only to locate real entrypoints, types, callers, and `P2P` regression neighbors—never copy current buggy/incidental output as your expected oracle.

## Pre-Spec HITL Gate (`rules/hitl.md`)

Pause and clarify *before* encoding assumptions into tests if the requirement has material product ambiguity, contradicts a locked `/arch-contract`, or forces an unscoped breaking change to public API/ABI/UAPI/schema contracts. Never silently invent product policy inside a test assertion.

## Procedure

1. **Map Contract & Blast-Radius Neighbors**:
   - Identify the **real production entrypoint** (CLI, HTTP/RPC route, public module API, state pipeline) and risk surfaces (authz/tenancy, money/quotas, persistence, concurrency, parsing, idempotency).
   - **Graph-Guided `P2P` Selection**: Locate existing tests covering callers, shared state, and adjacent branches of the target module so implementation ambition cannot cause silent collateral regressions.

2. **Build the Dual-Track Behavior Table**:
   Separate target changes (`F2P`) from adjacent behavior that already works and must stay intact (`P2P`):

   ```text
   Track | Case ID | Input / Pre-State | Expected Output / Post-State | Error / Side-Effect Invariant | Oracle Source
   F2P   | S01     | ...               | ...                          | ...                           | Requirement §X
   P2P   | P01     | ...               | ...                          | contract-preserved state      | Existing Contract
   ```

3. **Design Anti-Cheat Oracles (`references/oracle-and-model-guards.md`)**:
   - **Distinguish Real Failure Mechanisms**: Choose concrete examples, properties, independent reference definitions, or combinations that distinguish the intended behavior from plausible incorrect implementations (include distinct reachable cases where they exercise different failure mechanisms, without manufacturing duplicate padding for singleton defects). For canonical formats, lossy transformations, or externally specified wire outputs, pair relational/round-trip properties with concrete expected-value assertions.
   - **Assert Contracted Post-State, Not Just "No Error"**: Verify exact return values and persisted side effects. Assert unchanged protected state where atomic local rejection is promised; for uncertain completion (e.g., timeouts) or contracted audit/retry counters, test the required retry, idempotency, and reconciliation behavior.
   - **Zero Incidental Coupling**: Assert public contract fields, status codes, and typed error variants—do NOT lock unrequested error prose substrings, internal helper call counts, or unstable map ordering.

4. **Handle Net-New Imported/Typed Symbols (`Hollow Seam`) & Compile-Time Deliverables**:
   - **Runtime Deliverables**: If testing a net-new public symbol/type where tests cannot compile or import without a declaration (Rust, Go, C/C++, strict TS/JS ESM, or Python imports), add **only a zero-logic signature skeleton** in the target module whose body immediately triggers an explicit marker (`unimplemented!("dev-spec RED seam")` / `panic("dev-spec RED seam")` / `throw new Error("dev-spec RED seam")` / `raise NotImplementedError("dev-spec RED seam")`). **Hard Boundary**: zero control flow, zero conditionals, zero default return values.
   - **Compile-Time / Type-Only / Schema-Only Deliverables**: When the contract itself is purely a type declaration or schema (e.g., `tsc --noEmit` / `@ts-expect-error`, declaration tests, JSON Schema validation), an expected contract-specific diagnostic establishes `RED` directly—do NOT invent a fake runtime Hollow Seam.

5. **Write & Execute the Dual-Track Gate**:
   - Place tests on real execution paths (`rules/test.md`; document any unavoidable external boundary substitute via `SUBSTITUTE_JUSTIFICATION`, or mark `BLOCKED` if required real dependencies are unavailable).
   - For initial architecture-first slices targeting `dev-core` (Grimoire, when wired), scope `F2P` strictly to the runnable core slice.
   - Run the suite on the current pre-implementation baseline (confirming every intended `F2P` and `P2P` test identifier actually executed rather than being filtered out or skipped) and verify **both** gates simultaneously:
     1. **Every `F2P` test FAILS (`RED`)** for the intended behavioral assertion, `dev-spec RED seam`, or expected type/schema diagnostic—*never* due to syntax typos, broken imports, missing test deps, or unrelated setup crashes.
     2. **Every `P2P` preservation & neighbor test PASSES (`GREEN`)** right now on the pre-implementation baseline.
   - Audit staged (`git diff --cached`), unstaged (`git diff`), and task-scoped untracked files on production paths: confirm zero production logic was added (only test/fixture files and optional zero-logic `dev-spec RED seam` stubs).

6. **Emit Spec Seal & Mode Handoff**:
   - Complete any required independent `Spec Breaker` review **before** emitting the final `dev-spec` Seal; if a late background review requires another response, include the complete current `dev-spec` Seal in the final handoff message so downstream consumers reading the final turn never lose it.
   - **Mode 1 (Spec-Only)**: Emit the `dev-spec` Seal below and **stop before writing production logic**.
   - **Mode 2 (TDD Combo)**: Emit the `dev-spec` Seal, keep all sealed `F2P` and `P2P` test functions and their fixtures immutable (`references/combo-handoff-protocol.md`), and hand off directly into `dev-feature`, `dev-fix`, or `dev-core` (Grimoire, when wired) until GREEN.

## Output

```markdown
## dev-spec Seal — {SEALED | FAIL | BLOCKED}
Mode: {1 Spec-Only | 2 TDD-Combo} · Target Entrypoint: `{entrypoint}`

### 1. Locked Contract & Seams
- **Baseline**: `{HEAD SHA or scoped pre-implementation dirty-tree snapshot}`
- **Locked Test IDs & Fixtures**: `{test_file :: test_ids + external fixture/parameter paths}` (executed & immutable downstream)
- **Hollow Seams Added**: `{none | prod_file:symbol ("dev-spec RED seam")}`
- **Oracle Sources**: `{requirement / standard / independent reference / algebraic property}`

### 2. Dual-Track Pre-Implementation Gate
- **F2P (`RED` Verified)**: `{command}` -> `{executed F2P test IDs + exact behavioral / RED-seam / type-diagnostic failure}`
- **P2P (`GREEN` Verified)**: `{command}` -> `{executed P2P test IDs + pass counts; zero regressions}`
- **Proof Boundary / Substitutes**: `{real components exercised; any SUBSTITUTE_JUSTIFICATION or BLOCKED dependency}`

### 3. Handoff
- **Next**: `{STOP (Mode 1) | dev-feature | dev-fix | dev-core}`
```
