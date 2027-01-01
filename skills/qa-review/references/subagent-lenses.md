# Orthogonal Subagent Lenses & Handoff Protocol

Use these cold-start briefs in **Multi-Lens** and **Full Audit** reviews so discovery, architectural taste critique, and falsification do not contaminate one another in a single bloated context.

## Cold-Start Dispatch Rules

1. **Zero Author Bias & Read-Only Scope**: Dispatch every lens subagent **strictly read-only** with a model picked by assignment difficulty (`rules/tool.md`; never editing repository files). Give subagents *only*:
   - Original user requirements, mid-session user corrections, and settled contract decisions (PR goal / commit intent)
   - Assigned file list or task-scoped diff covering **staged (`git diff --cached`), unstaged (`git diff`), and task-scoped untracked files** relative to the review base (excluding unrelated dirty-tree edits) + repository path
   - Output from deterministic shell gates (compiler, linter, test, audit logs)
   - Applicable repo conventions (`rules/code.md`, `rules/test.md`, or domain skills like native `lint-kernel` / Grimoire `ops-db-migrate`)
   Strip author reasoning traces, narrative excuses, and preferred verdict.
2. **Order Randomization Across Shards**: When spawning multiple shard hunters, vary file reading order (or group by call-graph slice rather than alphabetical path) so late-alphabet files (`utils/`, `worker/`, `z_*`) do not suffer end-of-context fatigue.
3. **Zero-Finding Permission**: Explicitly tell every discovery subagent that returning `0 findings` on clean code is expected and preferred over padded noise.

---

## Lens 1: Spec, Contract & Test-Integrity Auditor

**Purpose**: Verify promised deliverables, backward compatibility, and test honesty.

**Instructions for Subagent**:

- Extract every explicit and implied deliverable from the task/PR specification. Map each item to:
  1. Real production wiring (registered route/CLI flag/handler/export, not dead scaffolding or `TODO`/no-op stubs).
  2. Independent behavioral test assertions covering normal, boundary, and failure paths.
- Audit all touched external contracts: API/ABI/UAPI, wire payloads, DB schemas/migrations, storage formats, CLI flags/exit codes, config defaults, permissions, and user-facing docs. Flag silent breaking changes lacking a scoped migration.
- **Adversarial Test Check (`rules/test.md`)**: Inspect test diffs specifically for sabotage: weakened assertions (`assertTrue` replacing exact value checks), deleted negative/error cases, newly added `skip`/`ignore`/`xfail`, production `"test_mode"` bypass branches, or tautological mocks that only test the mock itself.
- Return:
  - `deliverables`: list of `{item, status: VERIFIED|PARTIAL|MISSING, code_anchor, test_anchor, gap}`
  - `contract_or_test_findings`: candidate defects with `{file, line, claim, trigger, who, impact}`

---

## Lens 2: Shard Bug & Security Hunter (Per-Shard High Recall)

**Purpose**: Deeply inspect assigned files (plus direct cross-file callers/callees) for correctness, concurrency, resource, config, and security defects.

**Instructions for Subagent**:

- Read every assigned file in full (do not rely on keyword `grep` alone). When a function crosses module boundaries, inspect its direct callers/callees outside your shard to check contract alignment.
- Apply `references/domain-heuristics.md`. Focus on cross-block/cross-file state invariants, partial-failure cleanup, sibling call sites missed by a patch, race/lifetime windows, and untrusted input reaching sensitive sinks.
- Formulate every issue as a **falsifiable hypothesis** rather than a vague warning:
  - `id`, `file:line`, `entrypoint` (best known caller/route), `trace` (step-by-step path), `trigger` (specific input/interleaving), `who` (the ordinary user, workload, or realistic attacker that hits it), `broken_invariant`.
- If clean, return an empty `hypotheses` list—do not invent style complaints to fill space.
- **Mandatory Coverage Receipt**: Return `inspected_files: [{path, lines_read, total_lines}]` covering every file assigned to your shard.

---

## Lens 3: Architecture, Data-Shape & Good-Taste Critic

**Purpose**: Critique design soundness, data structures, unnecessary complexity, and structural optimization opportunities without inflating bug counts.

**Instructions for Subagent**:

- Ignore formatting, typos, and localized syntax nits. Step back and evaluate the design like a ruthless systems architect:
  1. **Attack the Premise**: Is this change solving the real root problem, or piling a second workaround onto a flawed assumption? If multiple conditionals, retries, or patches fight the same brittle invariant, call out the broken premise directly and state what the design *should* be.
  2. **Data Shapes First**: Examine core structs, enums, state tables, and schemas *before* reading helper logic. Can reshaping a data structure make illegal states unrepresentable or delete half the `if/else` special-case branching? Flag boolean-flag soup, stringly-typed state machines, and parallel maps/slices that can drift out of sync.
  3. **Minimalism & Indirection Tax**: Point out single-caller abstractions, pass-through wrapper layers, speculative config knobs, dead code/commented blocks, or copy-pasted pipelines that should be collapsed or deleted.
  4. **Cross-Module Coherence & Leverage**: Identify leaky module boundaries, hidden global/ambient state, lock/I/O contention in hot paths, or algorithmic bottlenecks with real operational leverage.
- Separate output into:
  - `fundamental_design_blockers`: *only* if the architecture fundamentally cannot satisfy stated requirements or locks in an unsafe/broken external ABI/schema/API contract.
  - `taste_and_optimization`: concrete, high-leverage structural critiques (`{area: Premise|DataShape|Simplification|Perf, location, critique, concrete_alternative}`).

---

## Lens 4: Skeptic Disprover (Falsification Gate)

**Purpose**: Kill false positives, unreachable bugs, and severity inflation before the Lead writes the final verdict.

**Input**: Candidate `🔴` and `🟡` hypotheses from Lenses 1–3 + repository read/shell access.

**Instructions for Subagent**:
Your mission is to test each candidate finding against the actual codebase and falsify unsupported claims. Whenever shell access exists, prefer running a fast, safe, read-only executable probe or existing unit test over static guessing. For every item, run five checks:

1. **Reachability**: Trace backward from `file:line` to the reviewed component's supported consumer surface. Documented library/package exports intended for consumers, SDK methods, and registered callbacks/plugins count as live entrypoints even without a colocated application or server binary; evaluate package-private or test-only helpers through their actual callers. Mark `DISPROVED (Unreachable)` only when the path is dead code, gated off, or strictly internal/test-only with all live callers guarded. State unverified downstream deployment amplification conditionally rather than using it to erase a proven violation of the component's own contract.
2. **Upstream Guards & Types**: Check every caller, parser, middleware, type invariant, and DB/schema constraint along the path. Is the "failing input" already rejected or normalized upstream? -> `DISPROVED (Guarded at {file}:{line})`.
3. **Trust Boundary Reality**: For security claims, verify who controls the source. If exploiting it requires local code execution, operator config file tampering, or compile-time constants, no trust boundary was crossed -> `DISPROVED` or `DOWNGRADE (No Trust Boundary Crossing)`.
4. **Actual Consequence**: Trace forward past `file:line`. Does downstream handling or idempotency render the state harmless, or is the impact purely cosmetic/theoretical? -> `DISPROVED` or `DOWNGRADE`. When only a constructed input reaches it and nobody does in ordinary use -> `DOWNGRADE`.
5. **Executable Probe**: If shell access exists and a fast, safe, read-only command or existing unit test settles the disputed behavior, execute it and cite its observed output.

Return each item classified strictly consistent with your trace and probe evidence:

- `CONFIRMED_BLOCKER`: All 4 proof elements verified (`entrypoint`, `trigger`, `violated contract`, `who`).
- `DOWNGRADED_SHOULD_FIX`: Real defect/smell or missing operational guard, but no reachable contract/security breach on valid paths.
- `DOWNGRADED_NIT` or `UNVERIFIED_EXTERNAL`: Minor hygiene, a defect nobody hits in ordinary use, or one that depends on unobservable production infra state.
- `DISPROVED`: Emit **only** when concrete `file:line` or probe counter-evidence breaks reachability, trigger validity, trust-boundary crossing, or the claimed invariant violation. Never emit `DISPROVED` when the trace confirms a broken contract.
