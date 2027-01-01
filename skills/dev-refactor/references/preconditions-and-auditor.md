# Semantic Preconditions Checklist & Cold Equivalence Auditor

Passing existing unit tests does not automatically prove behavior preservation—unit tests rarely cover wire-format reflection, lock contention windows, or short-circuit failure ordering. Verify every applicable precondition below before finalizing a step.

## 1. Silent-Breakage Semantic Preconditions

1. **Serialization, Reflection & External Identifiers**:
   - Renaming a struct field, class property, or enum variant in Rust (`serde`), Go (`json:`/`yaml:`/`db:` tags), TypeScript, Python (`Pydantic`/dataclasses/ORM), or GraphQL/Protobuf can silently break persisted data and wire clients while in-memory unit tests stay 100% GREEN.
   - *Rule*: Check every `Serialize`/`Deserialize`/ORM/CLI derive on touched types. Either keep wire names pinned via explicit attributes (`#[serde(rename = "...")]`, struct tags) or do not rename wire-exposed fields without `rules/hitl.md` approval.
2. **Evaluation Order & Short-Circuit Side Effects**:
   - Replacing `if check_a() && mutate_or_io_b()` with eager argument evaluation ` dispatch(check_a(), mutate_or_io_b())` or table precomputation executes `b` even when `a` is false!
   - Reordering statements across fallible `?` / `return err` / `throw` boundaries changes which side effects occurred before an error exit.
   - *Rule*: Only reorder or eagerly evaluate expressions proven pure (side-effect and panic/error free).
3. **Concurrency, Lock Scope & RAII / Teardown Lifetimes**:
   - Extracting or inlining blocks holding a `MutexGuard` (Rust), `defer mu.Unlock()` (Go), `with lock:` (Python), transaction handle, or temp-file guard can inadvertently widen lock duration across blocking I/O / `.await` points (causing deadlocks) or drop resources too early.
   - *Rule*: Trace exact guard drop points and `.await` suspension boundaries before and after extraction/inlining.
4. **Error Semantics & Observability Contracts**:
   - Collapsing distinct error branches into a single catch-all error can break callers matching on specific error codes, HTTP status mappings, retryability predicates, or security audit logs.
   - *Rule*: Preserve distinct error types, status codes, exit codes, and retryable vs. fatal classifications.
5. **Hot-Path Complexity & Allocation Regression**:
   - Replacing an ugly index loop in a hot path with multi-pass functional chains that allocate intermediate `Vec`/arrays/closures per iteration, or hiding a linear scan inside an extracted helper called inside another loop ($O(N) \to O(N^2)$).
   - *Rule*: On hot paths (parsers, packet/event loops, query builders, adjudicators), verify allocation count and asymptotic complexity stay `<=` baseline (invoke `verify-performance` from Grimoire, when wired, when material).
6. **Data Representation & Collection Semantics**:
   - Collapsing optional/nullable states or replacing collection types (e.g., `null` -> empty `Set`, JS `Object` -> `Map`) can silently merge distinct caller meanings or alter key/iteration ordering while existing unit tests stay GREEN.
   - *Rule*: Verify that `absent` (`null`/`None`/`undefined`), `empty`, `zero`, `default`, and `invalid` values remain distinguishable where callers rely on them; preserve observable ordering, duplicates, key equality, aliasing, and mutation visibility. For representation changes, run the same discriminating boundary inputs through the old and new public entrypoints and compare observable results.

---

## 2. Bounded Cold-Start `Equivalence & Complexity Auditor` Brief (`High-Risk` / Explicit Request, `<= 1` Pass)

Use an inline semantic-precondition check for routine `Focused` / `Standard` refactors. For `High-Risk` refactors (wire/persisted schemas, concurrency/locks, hot paths, or wide cross-module seams—or explicit user request), dispatch **at most 1 automatic fresh zero-history, strictly read-only subagent** with a model picked by assignment difficulty (`rules/tool.md`, disclosing a sequential cold pass if delegation is unavailable). Never launch recursive `"Reaudit"` subagents after applying fixes.

**Input**: Accepted refactor goal + mid-session user decisions + task-scoped diff covering **staged (`git diff --cached`), unstaged (`git diff`), and task-scoped untracked new files** relative to the task baseline (e.g., extracted modules; excluding unrelated user edits) + touched files + baseline/post-refactor test output + read-only access to untouched callers and repository contracts. *(Strip author planning notes.)*

**Instructions for Cold Auditor**:
> Audit this refactoring diff cold as a strict systems maintainer. Assess observable behavior against the accepted contract and available execution evidence, and evaluate **net structural simplification across the completed change** (characterization tests, explicit wire-pinning attributes, and mechanical import updates are appropriate when they secure a real structural simplification). Identify concrete counterexamples, unverified assumptions, unjustified new machinery, or remaining migration work. **Do not invent uncontracted product rules or demand deletion of legitimate I/O, clock, storage, or architectural isolation seams.** Challenge both claims:
>
> 1. **Silent Behavioral / Precondition Drift (`REJECT` if any found)**:
>    - Check touched structs/enums for unpinned serialization/ORM/CLI field renames and check representation/collection changes for merged `absent` vs. `empty` semantics, ordering shifts, duplicate/equality changes, or aliasing drift.
>    - Check extracted/inlined/flattened expressions for altered short-circuit evaluation order, early-return cleanup leaks, error-variant collapse, lock/RAII lifetime shifts, `O(N^2)` / extra hot-path allocations, or unverified runtime consumers (`package.json#bin`, config, reflection, plugin loaders, `argv`/filename startup guards—requiring baseline-vs-candidate observable-response verification through the supported consumer invocation whenever those surfaces changed).
>    - Check test diffs: confirm `dev-spec` sealed test functions and fixtures are untouched, and unsealed behavioral-test oracles/assertions were never weakened, skipped, or altered beyond mechanical internal-path moves.
>
> 2. **Net Complexity & Anti-Slop Verdict (`REJECT` fake refactoring)**:
>    - Name what concrete weight was actually removed.
>    - Flag **shallow function chopping** (breaking one readable routine into multiple single-caller private helpers with wide parameter lists), **wrong abstractions** (merging unrelated code behind boolean flags), or **unfinished migrations** (leaving old internal wrappers/shims alive alongside new ones).
>
> Return:
>
> - `VERDICT`: `VERIFIED_SIMPLER` | `BEHAVIOR_DRIFT_RISK` | `SHALLOW_CHURN` | `INCOMPLETE_MIGRATION`
> - `FINDINGS`: Exact `file:line` issues to revert or finish before sign-off.

**Lead Closure Rule (No Recursive Re-Audits)**: Fix confirmed drift or incomplete-migration findings and **re-run all impacted pinning, typecheck, and lint gates directly without automatically dispatching another review**.
