# Seamless TDD Combo Protocol (`dev-spec` <-> `dev-feature` / `dev-fix` / `dev-core`)

## 1. The Monotonic Additive Spec Seal

To eliminate deadlocks between upfront spec locking and downstream white-box discovery while preventing test-tampering reward hacks:

1. **Immutable Locked Functions & Fixtures**: Every `F2P` and `P2P` test function sealed by `dev-spec`—together with its external fixture files and parameter sources—is **immutable** during implementation. Downstream agents must NOT edit assertions, alter fixtures to dodge edge cases, relax tolerances, add `.skip` / `#[ignore]` / `xfail`, deselect sealed test IDs, or overwrite equality/grader hooks.
2. **Append-Only White-Box Expansion**: Downstream skills (`dev-fix` Phase 2, `dev-feature` Phase 3) **may append new test functions** (in the same file or sibling unit test modules) when white-box code inspection uncovers additional sibling call sites, internal state-machine edges, or slice-level helpers.
3. **The Only Legal Escape (`SPEC_DEFECT` Protocol)**:
   - If implementation proves a locked `dev-spec` test genuinely contradicts the user's stated requirement, violates an external protocol standard, or relies on an impossible setup assumption:
   - **Do NOT silently edit the test to make the suite green.**
   - In interactive/HITL mode (`rules/hitl.md`), pause and report `SPEC_DEFECT` citing `{test_file:line, locked_assertion, conflicting_requirement_proof}`. In autonomous Mode 2 where the same orchestration run authored the defective spec and the requirement conflict is 100% objective (e.g., typo in spec's own setup fixture unrelated to contract), re-enter `dev-spec` explicitly, re-verify `RED` on the actual unpatched baseline in a detached ephemeral worktree or `$TMPDIR` copy (never run `git stash` on a dirty working tree), and log the seal revision explicitly in the final report.

---

## 2. Exact Handoff Wiring by Combo Path

### Path A: `dev-spec` -> `dev-feature` (or `dev-core`)

1. `dev-spec` locks the public contract, optional Hollow Seam, `F2P` (`RED`) behavioral specs, and `P2P` (`GREEN`) preservation + neighbor suite list.
2. `dev-feature` consumes the **Spec Seal**:
   - Honors Phase 1 Full-Repo Recon & Premise HITL Gate (if recon reveals a Hollow Seam signature fights existing repo primitives, escalate before implementing).
   - Skips redundant re-authoring of public acceptance tests in `dev-feature` Phase 2.4; replaces Hollow Seams with real production logic and wires real entrypoints in Phase 3.
   - Verifies in Phase 4 that all locked test functions and fixtures remain unmodified since the Seal, the locked test IDs actually executed, all `F2P` flipped `RED -> GREEN`, and all `P2P` stayed `GREEN -> GREEN`.

### Path B: `dev-spec` -> `dev-fix` (Bug TDD Combo)

1. When `dev-spec` runs *before* root-cause tracing on a bug report:
   - `dev-spec` locks the **Black-Box Contract**: Verbatim Original Repro (`F2P RED`), black-box boundary expectations (`F2P RED`), and Adjacent Valid Preservation (`P2P GREEN`)—without guessing internal root causes.
2. `dev-fix` consumes the **Spec Seal**:
   - Executes `dev-fix` Phase 1 (**Backward Infection Trace & Sibling Census**) in full.
   - In `dev-fix` Phase 2 (**4-Cell Spec Matrix**), treats `dev-spec`'s locked tests and fixtures as **Cell 1 (Verbatim Repro) & Cell 3 (Adjacent Preservation)**, keeps them completely untouched, and **appends** newly discovered causal equivalence & sibling-entrypoint cases (**Cell 2 & Cell 4**):
     - Write and execute existing-symbol / public-entrypoint behavioral cases before the patch so they fail `RED` pre-patch and transition `RED -> GREEN`.
     - Record planned white-box unit assertions targeting newly introduced post-fix internal helpers/types during Phase 2, then add and execute them in Phase 3 once those symbols exist (proving bite via post-fix `GREEN` plus isolated fault discrimination via `verify-test` in Phase 4) so premature imports never break pre-patch test collection.
   - Applies the causal origin patch in Phase 3 and verifies the combined sealed + appended matrix in Phase 4.

### Staged Orchestration Capture Rule

In staged multi-turn or runner-orchestrated workflows, retain the last complete, validated `## dev-spec Seal` block emitted for the current stage unless explicitly replaced by a newer Seal revision, a `SPEC_DEFECT` invalidation, or a `BLOCKED` outcome. A short post-seal completion acknowledgement or duplicate notification must not overwrite the preserved Seal handoff. *(Note: this defines the handoff protocol; external collectors that capture only `completion.finalText` must implement Seal-preserving capture separately.)*

---

## 3. Bounded Cold-Start `Spec Breaker` Subagent Brief (High-Risk Specs Only, `<= 1` Pass)

Before finalizing the Spec Seal on **High-Risk specs** (authz/security, money/quotas, persistence/migrations, concurrency, or breaking public contracts—or when explicitly requested), dispatch **at most 1 automatic fresh zero-history, strictly read-only subagent** with a model picked by assignment difficulty (`rules/tool.md`, disclosing a sequential cold pass if delegation is unavailable). After applying confirmed fixes, re-run the dual-track gate directly without launching recursive re-audits.

**Input**: User requirement + mid-session user decisions + task-scoped diff covering **staged (`git diff --cached`), unstaged (`git diff`), and task-scoped untracked new test/fixture/seam files** relative to the task baseline (excluding unrelated user edits) + `RED`/`GREEN` runner output with executed test IDs.

**Instructions for Spec Breaker**:
> Audit these proposed TDD spec tests cold before any implementation begins. Answer three questions:
>
> 1. **Trivial Cheatability**: Write down in 1–3 lines the laziest plausible wrong implementation (hardcoded lookup, no-op early return, non-canonical formatter, partial stub) that could turn these `F2P` tests GREEN while violating the stated contract. If one exists, name the missing concrete/property/post-state assertion needed to kill it.
> 2. **Over-Specification & Invented Policy (`Bad Test` Risk)**: Did any assertion invent product behavior for an unspecified edge case, lock unrequested error prose or private structure, or contradict the stated requirement? An unspecified edge case is a question to clarify—establish the governing contract before prescribing a behavior.
> 3. **Missing `P2P` Guard**: What adjacent existing behavior is most likely to get broken by an ambitious implementer, and is there a `P2P` (`GREEN -> GREEN`) test guarding it?
>
> Return `VERDICT: SEAL_READY | CHEATABLE | OVER_SPECIFIED | MISSING_P2P` with concrete line-level fixes.
