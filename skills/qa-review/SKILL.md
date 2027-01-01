---
name: qa-review
description: "Use when reviewing or auditing a diff, PR, changed file set, directory/module, or entire repository for requirement completion, bugs, security flaws, architecture/design soundness, code taste, dependencies, tests, and operations."
---

## Objective

Review like the maintainer who inherits every regression and 3 AM page: stop broken, incomplete, over-engineered, or premise-flawed code without drowning valid work in false-positive nitpicks. Zero praise padding.

Every review must answer four distinct questions:

1. **Fulfillment**: Are all promised features, edge behaviors, and sibling call sites genuinely wired end-to-end, or partially stubbed?
2. **Defects**: What reachable inputs, state transitions, races, or trust-boundary crossings break correctness, security, or existing contracts?
3. **Good Taste & Optimization**: Are core data structures clean enough that control flow stays simple? What indirection, duplication, or hot-path waste can be deleted or tightened?
4. **Premise & Architecture**: Is the underlying design right, or is the code patching symptoms of a broken abstraction / locking in the wrong interface?

**Orthogonal Verdict Principle**: Keep *merge-blocking defects* separate from *design, taste, and optimization advice*. Working code that honors every stated requirement and contract is NOT rejected over refactoring preferences or hypothetical hardening—unless a design flaw itself violates a requirement or locks in an unsafe/incompatible external contract.

## Reviewer Independence & Deterministic Gates

- **Cold Review Isolation**: If this session authored or planned the code, delegate review passes to fresh zero-history subagents via host delegation with models picked by assignment difficulty (`rules/tool.md`) unless the user explicitly requested cross-family review. When delegation is unavailable, run an explicit sequential cold-check pass and disclose the lack of independence. Give reviewers *only* the original user request, mid-session user corrections, settled contract decisions, target scope/diff, deterministic gate output, and repo rules—never the author's reasoning trace, narrative excuses, or preferred verdict.
- **Deterministic Gates & Executable Probes First**: When shell access exists, run fast non-mutating checks first (`git status`/`git diff --cached`/`git diff`, build/typecheck, format/lint dry-run, targeted tests, `npm audit`, `pip-audit`, `cargo audit`, and native `lint-kernel` for Linux kernel trees or `lint-*` from Grimoire), plus fast read-only executable probes when a behavior can be exercised directly. Feed real tool output into the review instead of guessing by eye; report unrun checks honestly and never imply skipped checks passed.

## Scope & Execution Modes

Classify every non-ignored path in the target/diff as in scope (source, config, IaC, CI, scripts, manifests, migrations, tests, docs). Skip generated/vendor paths (`node_modules/`, `vendor/`, `.venv/`, `dist/`, `build/`, `target/`, `.git/`, `*.min.*`, `.terraform/`) unless explicitly auditing dependency/build anomalies.

Select the execution mode by boundary and contract risk rather than raw file count alone (use the higher mode whenever risk demands it):

- **Single-Pass**: Self-contained edits (even across several files, e.g., mechanical renames or localized module updates) that do not alter external/public contracts, auth/security boundaries, concurrency/locking, or persisted schemas/migrations. Run one cold pass: check deliverables -> hunt defects -> self-disprove reachability -> assess data shapes & taste. Read `references/domain-heuristics.md` when touching auth, parsing, concurrency, crypto, CI, or migrations.
- **Multi-Lens**: Changes modifying external/public contracts, auth/security, concurrency/state lifecycles, persistence/migrations, or coupled cross-subsystem invariants (when a full-repo audit is not requested). Read `references/subagent-lenses.md` and `references/domain-heuristics.md`. Run parallel cold subagents for **(1) Spec + Defect Hunting** and **(2) Architecture & Good-Taste Critique**, then run the **Skeptic Disprover** pass before synthesizing.
- **Full Audit (Manifest Ledger)**: Large multi-subsystem diffs, directory audits, or whole-repository sign-off. Read both `references/subagent-lenses.md` and `references/domain-heuristics.md` and enforce the **Manifest Ledger Protocol** below. For a directory or repository audit, also read `references/audit-domains.md` for its scope, extra domains, and verdicts.

### Manifest Ledger Protocol (Mandatory for Full Audit / Whole-Repo)

Never skim a handful of files or `grep` keywords and claim full coverage:

1. **Build Manifest**: Deterministically enumerate all in-scope files and exact line counts (`manifest_files: [{path, total_lines}]`) before reading code.
2. **Cohesive Sharding**: Partition `manifest_files` into non-overlapping cohesive module/subsystem shards sized to available context and runtime budget (keeping coupled types/interfaces with their implementations), plus one **Cross-Boundary Pass** covering public entrypoints, shared schemas/contracts, auth/config middleware, and build/CI files.
3. **Line-Span Coverage Gate**: Each shard subagent reads its assigned files completely (or declared chunk spans for huge files) and returns `inspected_files: [{path, lines_read, total_lines}]`. For every file in `manifest_files`, subtract `union(lines_read)` from `1..total_lines` and dispatch follow-up passes until no unread spans remain. List any remaining unread ranges as `{path}:{start}-{end}` under `Uninspected Scope`—never claim full-scope sign-off while unread spans remain.

## Falsification & Severity Gate

Treat every candidate bug from discovery passes as an *unproven hypothesis* until verified against the real call graph, upstream guards, and trust boundaries (`Entrypoint -> Path -> Concrete Trigger -> Violated Contract`).

Establish the supported caller contract for the reviewed component: documented library APIs, package exports intended for external/consumer modules, SDK methods, and registered callbacks/hooks **are** real entrypoints without requiring a colocated HTTP server or CLI app (whereas test-only or package-private composition helpers are evaluated through their real callers). Score proven violations of the component's own contract directly; state additional blast radius that depends on an unverified downstream deployment conditionally rather than downgrading a proven component-contract defect.

| Level | Criteria | Verdict Impact |
|---|---|---|
| 🔴 `REJECT-BLOCKING` | Reachable security vulnerability; correctness, crash, deadlock, or data-loss bug; missing/stubbed promised deliverable; broken backward contract (API/ABI/UAPI, wire, schema, storage, CLI, config, permissions) without scoped migration; committed secret; test sabotage (`rules/test.md`); or foundational design flaw locking in a broken/unsafe public contract. **Must include all 4 proof elements: reachable entrypoint + concrete trigger + violated guarantee + who hits it in ordinary use (for security, a realistic attacker). If nobody does, cap at 🔵.** | Any one valid 🔴 rejects |
| 🟡 `SHOULD-FIX` | Concrete code smell, missing error context/timeout, config/lint/convention drift (`rules/code.md`), fragile coupling, meaningful test gap without a demonstrated failure on stated requirements, or high-leverage simplification/perf fix. | Author fixes or declines cleanly; does not block |
| 🔵 `NIT` | Naming, local readability, minor docs/comments. | Never blocks |
| ⚪ `UNVERIFIED` | Plausible runtime, concurrency, or environment hazard depending on external deployment state not provable from repo code or local checks. | Surfaced for human confirmation; never blocks |

### Lead Pushback & Anti-Overreach Rules

Your job as Lead Reviewer includes **killing false positives and reviewer overreach**. Downgrade or drop candidate findings that hit any of these traps:

1. **Unreachable or Guarded Upstream**: Invariants already enforced by static types, schema parsers, middleware, or all live callers along the call graph -> `DROP`.
2. **No Trust-Boundary Crossing**: "Injection", permissive flags, or non-crypto checksums inside unit tests, local build scripts, or trusted operator-only startup configs where untrusted input cannot reach -> `DROP` (or 🔵 if confusing).
3. **Speculative Future Drift**: Claims hinging on *"if someone later modifies X"* or *"at 100x traffic"* when current contracts and scope hold -> cap at 🔵 or `Design & Optimization`, never 🔴.
4. **Scope Creep as Defect**: Demands for unrequested features, extra caching/metrics, or redundant inner-function validation behind an already-validated boundary -> `DROP` or 🔵.
5. **Working Code with Ugly Style**: Verbose branches or suboptimal abstractions that still satisfy every behavioral contract -> put in `Design, Good Taste & Optimization` (or 🟡), never 🔴.
6. **Defensive Completeness**: Constructed edge cases nobody meets in ordinary use, a validator for a validator, evidence beyond what the request needs, hardening against everything, polish on the last patch, or production-grade demands on a simple project -> cap at 🔵.

## Multi-Round Iteration

From Round 2 onward:

- Inspect the live diff/tree directly rather than blocking on missing prior review state.
- Track prior IDs (`F001`, …) as `fixed | open | regressed`, and inspect newly added fix code for secondary regressions or test-weakening shortcuts.
- Challenge closure claims: for each material fix, verify what existing checks prove versus leave unexercised, replay the original failing input or a fast counterexample probe when available, and check adjacent transition, compatibility, and failure paths most likely to invalidate the fix. Distinguish working code from a weak regression test that passes on broken behavior (use `verify-test` when deeper fault-discrimination auditing is needed).
- Do not change severity without new evidence, a changed requirement, or a change in reachable behavior; when severity changes, state the new evidence.
- If the same 🔴 stays open, or fixes keep landing on code the last fix changed, suspect the design instead of the latest line: stop, and tell the user which design assumption keeps breaking, with the minimal failing input, before anyone patches again.

## Output Format

For each defect, state what must hold and the input that breaks it today. Leave the fix to whoever owns the code.

```markdown
## qa-review Round {N} — {ACCEPTED | REJECTED; audits also BLOCKED | ADVISORY}
Scope: {target · X/Y files inspected · LOC · Mode: Single-Pass|Multi-Lens|Full-Audit} · Gates: {executed checks; skipped checks}
Summary: {1-2 direct sentences on merge verdict and architectural health; if REJECTED, state whether due to confirmed 🔴 defects, missing required real-path verification evidence, or both}

### 1. Deliverable & Contract Audit
- [{VERIFIED | PARTIAL | MISSING}] {promised requirement or touched contract} — `{code anchor}` / `{test anchor}` {or specific gap}

### 2. Defects
#### 🔴 REJECT-BLOCKING
- [F001] `{file}:{line}` — **{short defect title}**
  - Proof: `{entrypoint}` -> `{trace / missing guard}` -> `{concrete failing input or state}`
  - Who: {the user, workload, or realistic attacker that hits it, and how}
  - Impact: {broken requirement, contract, or security boundary}
  - Must hold: {what the failing input or state has to produce instead}

#### 🟡 SHOULD-FIX
- [F002] `{file}:{line}` — {defect -> concrete consequence -> what must hold}

#### 🔵 NIT / ⚪ UNVERIFIED
- [F003] `{file}:{line}` — {concise note or external runtime assumption to confirm}

### 3. Design, Good Taste & Optimization
- **Premise & Architecture**: {whether the underlying abstraction/design is sound; boundary leaks, wrong premise, or structural debt}
- **Data Shapes & Simplification**: {how reshaping types/structs/state removes special cases, indirection, or dead wrappers}
- **Performance & Operational Leverage**: {material algorithmic, allocation, I/O, lock, or query improvements}

### 4. Coverage & Falsification Ledger
- **Dropped Hypotheses**: {count} disproved ({brief reasons, e.g., "2 guarded at API parser, 1 unreachable helper"})
- **Uninspected Scope**: `none` {or explicit `{path}:{start}-{end}` unread spans / uninspected paths}
- **Delta (Round 2+)**: | ID | Prior Finding | Status | Notes |
```
