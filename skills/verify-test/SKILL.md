---
name: verify-test
description: "Use when verifying a change with tests, proving whether a green test suite genuinely catches real runtime/integration faults, or auditing tests for false-green deception, negative-value theater tests, unjustified mocks, and unprotected reachable failure modes."
---

## Objective

Expose false-green illusions ("tests green, crashes on first real run"), identify zero-value theater tests, and verify that the test suite discriminates real reachable faults on high-risk surfaces without demanding bloat tests for statically unreachable ghosts. Coverage % and test counts never prove quality.

`PASS` requires **all** of the following:

1. **Real Seam & Layer Execution**: Pure domain cores run with real constructed data; every touched imperative boundary (CLI/HTTP/RPC boot, config, DB/migrations, filesystem, async runtime, external adapter) runs against real or disposable real dependencies (`Testcontainers`, ephemeral DB/server, real temp FS) with isolated state.
2. **Zero Behavioral Weakening**: No unauthorized newly added `skip`/`xfail`/`.only` on required target-platform behavioral tests, loosened assertions, lowered gates, deselected required test IDs, or silent mock substitutions (`rules/test.md`). *(Distinguish unauthorized suppression (`FAIL`) from documented non-applicable OS/platform/capability guards (`N/A` on that environment, e.g., skipping POSIX permission checks on `win32` when covered by POSIX lanes) and unavailable required acceptance environments (`PARTIALLY_VERIFIED`/unverified, never `PASS`). Pruning confirmed zero-value theater tests during authorized cleanup/implementation after verifying no unique protection is lost is hygiene, NOT weakening—see Step 2.)*
3. **Pre-Fix -> Post-Fix Bite (for bug fixes)**: Verbatim original failure scenario fails pre-fix and passes post-fix; newly added white-box tests using post-fix internal signatures prove bite via isolated fault discrimination.
4. **Determinism & Seed Discipline**: Nondeterministic/concurrent paths run with pinned/reported seeds, race detectors where supported (`-race`, TSan, Loom), and zero sleep-based prayers.
5. **Reachable Fault Discrimination**: On touched `Critical`/`High` surfaces, the affected failure mechanisms and reachable high-impact paths are protected, and isolated fault discrimination confirms no non-equivalent `SURVIVING_FAULT` on the exercised path.

Missing required external tooling, services, or credentials for a touched imperative boundary keeps that acceptance layer `BLOCKED` or `PARTIALLY_VERIFIED` (recording the verified lower layers and unavailable boundary honestly)—never fake a `PASS` with an in-memory mock. (Pure functional/algorithmic modules with zero external I/O dependencies are NOT `BLOCKED` by absent infra.)

If an active formal workflow run exists (`.agent-surface/workflows/current.json` has a non-null `run_id` whose `run.json` is active), respect `FILESCOPE` (never mutating files outside it) and return verification receipts as `evidence_refs` to the owning implementation worker—`verify-test` never writes `worker.json` or runs `agent-surface workflow apply`.

## Procedure

### 1. Clean-Room Layered & Seam-Parity Run

- Set explicit isolated test env; never share mutable host DBs, fixed ports, or uncleaned global `/tmp` paths. Confirm the intended test IDs actually executed (e.g., via `pytest` verbose/collection or Node's built-in TAP reporter) rather than passing silently with 0 selected tests.
- **Target Behavior -> Real Entrypoint -> Integration Seams**:
  - Start from the requested behavior or reported defect, verify the affected entrypoint and observable post-state (DB rows, persisted files, emitted wire payloads, exact error variants) rather than `200 OK` or `is_ok()` alone.
  - **Anti-"Green-Then-Crash" Seam Check**: Confirm at least one executed test boots or invokes the **real production entrypoint/router/CLI** through real config loading, real wire serialization/deserialization, and the real async/thread runtime—checking that test fixtures have not drifted from live producer schemas. Whenever packaging, `bin`/executable registration, CLI/RPC dispatch, or startup guards are in scope, exercise the supported consumer invocation and assert its **observable response/protocol output** (not exit code `0` alone), recording baseline and candidate results separately when comparing revisions.

### 2. Dual Audit: Anti-Deception vs. Anti-Theater (`references/theater-and-discrimination.md`)

Diff test changes against baseline and separate malicious weakening from healthy cleanup:

- **Deception / Sabotage (`REJECT`)**:
  - Unauthorized newly added `skip`/`xfail`/`.only`/`#[ignore]`/`t.Skip` suppressing required target-platform coverage, disabled lint/typecheck/CI gates, deselected required tests, or diluted tolerances. *(Documented OS/platform/capability applicability guards are `N/A` on the non-applicable environment, not sabotage; unavailable required acceptance environments stay `PARTIALLY_VERIFIED`/unverified, never `PASS`.)*
  - Tautological assertions (`expect(true).toBe(true)`), circular oracles copied from buggy output, or mocking the unit under test.
  - Unjustified boundary substitutes (`rules/test.md`): every unavoidable external boundary substitute requires a valid `SUBSTITUTE_JUSTIFICATION` and is excluded from certifying that boundary.
  - Removal of an existing test that protected a **reachable behavioral invariant** without equivalent replacement.
- **Test Theater / Negative-Value Bloat (`THEATER_BLOAT` — Zero Credit for Runtime Coverage)**:
  - **Vanity Doc/Prose Grep**: Reading `README.md`, `CHANGELOG`, or comments to regex-match prose as a substitute for testing runtime behavior.
  - **Source-Code String Grep**: Reading `.rs`/`.py`/`.go`/`.ts` source files as raw text instead of executing compiled code.
  - **Mock-Echo Tests**: Asserting a mock returns what the test just configured it to return with no domain logic exercised.
  - **Language/Framework Boilerplate**: Testing compiler `derive` macros, trivial getters/constants, or third-party stdlib behavior.
  - *Contract Exception & Read-Only Scope*: Retain tests whose actual subject *is* a required policy/instruction contract, code/migration generator, or serialized schema/protocol artifact (crediting them only for the contract they exercise). If theater tests dominate a new diff while reachable high-impact behavioral seams are bare, verdict is `FAIL`. During verification-only runs, **report** pruning candidates rather than deleting tests unasked; remove or consolidate them only during authorized cleanup/implementation after confirming no unique protection is lost.

### 3. Reachability-Filtered Fault Discrimination (`references/priority-and-reachability.md`)

When auditing suite strength on touched modules, avoid state-explosion paranoia:

1. **Filter Unreachable Ghosts First**: Before marking any edge/race/null case `UNPROTECTED`, trace from public entrypoints and constructors. If static types, ownership rules, or tested ingress parsers make the state unconstructable at the module boundary, classify it `UNREACHABLE_BY_CONSTRUCTION` and **do not demand internal tests for it**.
2. **Prioritize Reachable Risks by Causal Relevance & Impact (`P0–P4` Checklist)**:
   - Start with the requested behavior or reported failure and affected entrypoint, then use `P0–P4` to check for overlooked reachable failure modes:
     - `P0`: Real entrypoint boot, wiring, migration, async runtime context, producer-consumer wire schema parity.
     - `P1`: Mid-flight failure handling, timeout/cancellation, and server-side AuthZ/tenant isolation (verify atomic rollback where contracted; for uncertain external completion such as post-commit timeouts, verify permitted durable recovery records, reconciliation, and no duplicate business side effects).
     - `P2`: State-machine lifecycle transitions (`init -> active -> closed`) and retry/duplicate idempotency (prevent double business effects while allowing contracted retry/audit metadata per RFC 9110 §9.2.2).
     - `P3`: Yield-point atomicity (`await`/unlock TOCTOU) & initialization ordering races on genuinely shared mutable state.
     - `P4`: Ingress parser equivalence boundaries (`0`, empty, max-cap, malformed input).
3. **Verify Bite Safely Without Touching the Working Tree** (`references/theater-and-discrimination.md`):
   - **Never run `git stash`, `git checkout`, or in-place fault edits on the live working tree.** Use a detached ephemeral worktree / `$TMPDIR` copy of the actual pre-fix baseline (`HEAD` or dirty-tree snapshot) or consume verified pre-patch `RED` transcripts from an active `dev-spec` / `dev-fix` Seal.
   - **For `dev-fix` handoffs**: Verify `Cell 1` (verbatim black-box repro) and existing-symbol `Cell 2` cases fail `RED` on the actual pre-fix baseline and pass `GREEN` post-fix. For `Cell 2/4` white-box tests targeting newly introduced post-fix internal types/signatures (which cannot compile/import pre-fix), prove bite via an isolated post-fix fault probe instead of misreporting a baseline import/compile error.
   - **Fault-Discrimination Probe & Equivalent-Mutant Adjudication**: Run against real pre-fix buggy code, disposable dependency fault injection (timeout/down/denied), property invariants, or an **isolated 1-line causal mutant** in `$TMPDIR` (e.g., inverting a guard or skipping rollback). Only classify a surviving mutant as `SURVIVING_FAULT` (`FAIL`) after confirming a **reachable input causes an observable contract violation** missed by the suite; discard behaviorally equivalent mutants or uncompilable probes. One killed mutant certifies bite on that exercised path—not every reachable risk surface.
   - **Flake Discipline**: Rerun failures only when race/nondeterminism is suspected (`pass-on-retry = FLAKY` -> `FAIL` until deterministic, or explicitly unverified if tracked under quarantine with root-cause ownership; consistent fail = `BROKEN`; platform-inapplicable guards are `N/A`, not flaky).

4. **Classify Actionable Findings**:
   - `KILL`: Unprotected reachable high-impact surface, confirmed non-equivalent `SURVIVING_FAULT`, or unwired entrypoint -> `FAIL`.
   - `SAD`: Unverified reachable supported error/rollback/lifecycle path.
   - `EDGE`: Hostile parser/fuzzing boundary class -> hand off to `verify-edge` (Grimoire, when wired).
   - `THEATER`: Zero-value vanity doc-grep, source-grep, or mock-echo bloat reported for pruning/replacement.
   - `NOISE`: Statically unreachable or low-risk boilerplate (do not write tests).

Hand deep hostile I/O fuzzing to `verify-edge` (`agent-surface-specialists:verify-edge`) and full release matrix sign-off to `verify-readiness` (`agent-surface-specialists:verify-readiness`) in Grimoire when wired.

## Output (Dry Maintainer Telemetry — Zero Celebratory Fluff)

```markdown
## verify-test Report — {PASS | PARTIALLY_VERIFIED | FAIL | BLOCKED}
Scope: {targets} · Isolation: {ephemeral DB/containers/worktree used}

### 1. Layered & Seam Execution
- **Pure Core / Unit**: `{PASS|FAIL}` ({command, executed test IDs/count})
- **Imperative Boundaries & Entrypoint Boot**: `{PASS|FAIL|BLOCKED|N/A (pure core)}` ({real deps exercised & observable post-state checked})
- **Determinism / Race Checks**: `{0 retries | FLAKY | BROKEN}` ({pinned seeds, `-race`/TSan/Loom if applicable})

### 2. Integrity & Anti-Theater Audit
- **Sabotage / Weakening Since Baseline**: `{none | exact skips, loosened assertions, deselected IDs, or deleted behavioral guards}`
- **Substitutes & Justifications**: `{none | boundary + valid/invalid SUBSTITUTE_JUSTIFICATION}`
- **Theater Pruning Candidates**: `{none | count & file:test_name (reported for cleanup; retained policy/generator contract tests noted separately)}`

### 3. Reachability & Fault Discrimination
- **Pre-Fix RED -> Post-Fix GREEN (`dev-fix`)**: `{verified via Seal/ephemeral-baseline | post-fix mutant for new internal symbols | N/A | FAILED}`
- **Isolated Fault / Mutant Probe**: `{method & exercised path}` -> `{KILLED | SURVIVING_FAULT (counterexample) | EQUIVALENT_DISCARDED | BLOCKED | not run}`
- **Pruned Unreachable Ghosts**: `{count skipped as UNREACHABLE_BY_CONSTRUCTION}`
- **Ranked Gaps (`KILL` / `SAD` / `EDGE` / `THEATER`)**:
  - `{tag}` `{file}:{line}` — {reachable failure scenario or pruning candidate}
```
