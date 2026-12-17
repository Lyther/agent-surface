# Purging Test Theater & Safe Fault-Discrimination Protocols

## 1. The Test Theater Review Checklist (Zero Runtime Credit — Report for Pruning)

Agents frequently pad test suites with brittle, zero-signal checks that inflate test counts while testing zero runtime behavior. Evaluate every candidate against whether it protects a unique contract:

| Theater Category | Concrete Smell | Maintainer Action |
|---|---|---|
| **1. Vanity Doc / Prose Grep** | Tests opening `README.md`, `CHANGELOG.md`, or comments and regex-matching prose as a substitute for runtime checks. | **Report for pruning** *(exempt tests whose real product/subject is a required policy/instruction contract, doc compiler, or generated artifact—crediting them only for that contract)*. |
| **2. Source-Code Text Grep** | Tests reading `.rs`, `.py`, `.ts`, `.go` source files via `readFile` and running regexes instead of executing compiled behavior. | **Report for replacement** with a behavioral test *(exempt tests checking generated code/migration output from an actual code generator)*. |
| **3. Mock-Echo / Tautology** | Setting `mock.foo.returns(42)` and asserting `res == 42` (or `assert mock.called_once()`) while mocking out the actual query, parser, or state transition under test. | **Report for rewrite** against real domain logic / disposable real dependency (`rules/test.md`). |
| **4. Language / Stdlib Boilerplate** | Testing that `#[derive(Clone, PartialEq)]` clones fields, dataclasses store constructor args, constants equal literals, or standard library `json.dumps` works. | **Report for pruning**. Only test custom invariants, custom `Serialize`/`Deserialize` logic, or validation constructors. |
| **5. Duplicate Literal Permutations** | 15 copy-pasted test functions exercising the exact same code branch with `"foo1"`, `"foo2"`, `"foo3"` instead of distinct equivalence classes. | **Report for consolidation** into one table-driven test covering distinct failure mechanisms. |

**Anti-Collision & Read-Only Rule**: Removing or consolidating confirmed `THEATER_BLOAT` after verifying no unique protection is lost reduces maintenance drag and is NOT "suite weakening". During read-only verification runs, **report** pruning candidates rather than modifying/deleting test files unasked.

---

## 2. Safe Pre-Fix & Fault-Discrimination Protocol (Zero Live-Tree Mutation)

To stay 100% compatible with `dev-fix` (uncommitted working trees), `dev-spec` (sealed `F2P`/`P2P` tracks), and `workflow-worker` (`FILESCOPE` locks):

### A. Verifying Pre-Fix `RED` -> Post-Fix `GREEN` (`dev-fix` Compatibility)

1. **Use Active Seal Evidence When Proven**: If running immediately after `dev-fix` Phase 2 / `dev-spec` in the same verified workflow where pre-patch `RED` output and executed test IDs were captured against the actual pre-fix baseline, audit that transcript rather than rewinding the user's dirty tree.
2. **Ephemeral Copy Re-Verification (When Auditing Cold)**:
   - Create a **temporary detached worktree** (`git worktree add --detach "$TMP_WT" HEAD`) when `HEAD` is the true pre-fix baseline, OR a **`$TMPDIR` copy of the actual pre-fix dirty snapshot** when the regression came from uncommitted working-tree changes (clean up in a `trap` step).
   - **NEVER** run `git stash`, `git reset`, `git checkout --`, or in-place fault edits inside the user's active working directory.
3. **Black-Box vs. New-Signature White-Box Split**:
   - **Verbatim Original Repro (`dev-fix` Cell 1) & Existing-Symbol Cell 2**: Must execute and fail `RED` on the actual pre-fix baseline.
   - **White-Box New-Signature Tests (`dev-fix` Cell 2/4)**: If a new white-box unit test calls a newly introduced internal helper, struct field, or typed error variant that did not exist pre-fix, it *cannot* compile/import on the pre-fix baseline. Verify its bite on the post-fix tree using Protocol B below.

### B. Isolated Mutant / Fault-Discrimination Probes (No Live-Tree Fallback)

When certifying Critical/High surfaces via a diagnostic planted fault (or targeted tools such as `StrykerJS` / `PIT` when installed):

1. **Target One Causal Line**: Pick the highest-risk reachable guard or state mutation in the changed code (e.g., comment out a rollback call, invert an AuthZ tenant check, drop an off-by-one boundary `- 1`, or return a default early).
2. **Strict Isolation Only**:
   - Apply the 1-line mutant **exclusively** inside a disposable `$TMPDIR` copy, detached worktree, or tool-managed mutation sandbox—**never mutate the live working tree in place** (an interrupted run leaves a planted bug behind, and restoring bytes can silently overwrite concurrent user edits).
   - If isolated execution is unavailable and no qualifying real pre-fix `RED` or dependency-failure evidence exists, report the required discrimination probe as `BLOCKED`.
3. **Adjudicate Outcome Semantically**:
   - Intended behavioral assertion fails (`RED`) -> **Mutant `KILLED`** (proves bite on the exercised path; does not automatically certify unrelated surfaces).
   - Suite stays `GREEN` AND a **concrete reachable input demonstrates an observable contract violation** missed by tests -> **`SURVIVING_FAULT`** -> Verdict is `FAIL` (`KILL` gap); report the exact counterexample input.
   - Mutant preserves all supported observable contract behavior (e.g., `Math.trunc` vs `Math.floor` on non-negative magnitudes) -> **Equivalent mutant** — discard the probe, do NOT fail.
   - Mutant causes a syntax/build/setup error -> **Invalid probe** — select a valid semantic mutation instead.
