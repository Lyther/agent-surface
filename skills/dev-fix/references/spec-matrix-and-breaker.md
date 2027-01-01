# Equivalence-Class Spec Matrix & Cold Patch Breaker

## 1. Why Single-Input Regression Tests Fail

Copying the single failing input from an issue into a unit test proves almost nothing:

1. A literal `if` check for that exact input turns the test GREEN while leaving the bug 99% alive (**input overfitting**).
2. Asserting only "no error / exit code 0" allows a patch that swallows exceptions and aborts work early to pass GREEN (**symptom masking**).
3. Tightening a filter too aggressively fixes the crash while silently breaking valid inputs right next to the boundary (**collateral regression**).

## 2. Constructing the 4-Cell Spec Matrix

Once Phase 1 identifies the **Broken Invariant**, map the equivalence class and build assertions across four cells:

| Cell | Target | What to Write | Pre-Fix -> Post-Fix |
|---|---|---|---|
| **Cell 1: Verbatim Original Repro** | Exact user-reported failure | Run the real reported entrypoint (CLI/API/pipeline, not an internal helper) with exact input and exact expected mode/output/exit code. Zero relaxation. If live reproduction is genuinely infeasible (hardware/external infra/rare race), lock the closest deterministic harness reproduction and explicitly record the unexercised acceptance layer. | `RED` -> `GREEN` |
| **Cell 2: Causal Equivalence & Boundaries** | Same broken invariant, distinct reachable variants | Distinct reachable variants hitting the same causal mechanism (1+ high-signal variants, or seeded property checks across wide input/ordering/serialization domains; omit filler duplicates for single-manifestation bugs):<br>• Boundary extremes (`0`, `1`, empty, max/overflow, UTF-8/whitespace/path edge)<br>• State/ordering variants (duplicate call, retry after partial failure, concurrent/interleaved step)<br>• Sibling entrypoints discovered in Phase 1 census | `RED` -> `GREEN` |
| **Cell 3: Adjacent Valid Preservation** | Nearest legitimate behavior | Valid inputs sitting immediately next to the defective boundary (e.g., valid permission `0700` vs rejected `0777`; valid escaped delimiter vs malformed delimiter). | `GREEN` -> `GREEN` |
| **Cell 4: Post-State & Anti-Masking Oracles** | Output + side-effect integrity | Assert exact return data, persisted state/files/DB records, invariant consistency, and specific error codes/types—never `assert_ok` or `expect_no_throw` alone. | Verified in `Cells 1–3` |

### Mental Sham-Patch Self-Check (Run Before Entering Phase 3)

Ask yourself before writing production code:
> *"If someone wrote a lazy sham patch that just caught the error and returned an empty/default value—or hardcoded the literal string from Cell 1—would Cells 2, 3, and 4 catch it and stay RED?"*
If the answer is no, sharpen Cell 2 variants and Cell 4 state assertions before touching production code.

---

## 3. Bounded Cold-Start `Patch & Spec Breaker` Brief (`Tier L` / Explicit Request, `<= 1` Pass)

Use an inline sham-patch and sibling-bypass check for `Tier S/M` fixes. For `Tier L` fixes (cross-subsystem corruption, concurrency/TOCTOU, security/taint, recurring flakes, or explicit user request), dispatch **at most 1 automatic fresh zero-history, strictly read-only subagent** with a model picked by assignment difficulty (`rules/tool.md`, disclosing a sequential cold pass if delegation is unavailable). Never launch recursive `"Reaudit"` subagents after applying fixes.

**Strict Context Isolation**:
Pass *only*:

1. Original bug description, exact reproduction symptom, mid-session user corrections, and settled contract notes.
2. Task-scoped diff covering **staged (`git diff --cached`), unstaged (`git diff`), and task-scoped untracked new files** relative to the task baseline (production changes + new/modified tests; excluding unrelated user edits).
3. Raw output of deterministic test, typecheck, and lint gates + repository read access to inspect callers, callees, and sibling modules.
*Do NOT pass your root-cause explanation, debugging history, or justification.*

**Instructions for Breaker Subagent**:
> Act as an adversarial maintainer trying to prove this bug fix is incomplete, superficial, or under-tested. **An unspecified edge case is a question to investigate: establish the governing repository/user contract before prescribing a behavior, demanding a test, or asserting incidental error prose.** Inspect the diff and surrounding codebase for three failure modes:
>
> 1. **Symptom Masking vs Causal Fix**: Did the patch restore the invariant at the earliest controllable origin (pairing explicit recovery only where persisted legacy state or external producers exist), or did it slap a defensive guard/fallback/coercion onto a downstream consumer while leaving corrupt state generation intact?
> 2. **Equivalence-Class Bypass**: Find one concrete reachable input, state sequence, boundary condition, or sibling call site in the same causal family that still violates an established contract or introduces a collateral regression on valid inputs.
> 3. **Weak Spec Discrimination**: Check the new tests. Did they relax the original acceptance check, test a mock/helper instead of the real failing path, or omit post-state assertions such that a silent no-op/error-swallowing patch could pass?
>
> Return:
>
> - `VERDICT`: `SOLID` | `BYPASSED` | `SYMPTOM_MASKED` | `WEAK_SPEC`
> - `FINDINGS`: Exact `file:line` trace and concrete counterexample input/scenario for every real contract gap (return `none` if genuinely solid; do not invent style nits or uncontracted policy rules).

**Post-Breaker Closure Rule (No Recursive Re-Audits)**: Evaluate confirmed findings against established contracts (escalate genuine policy ambiguity via `rules/hitl.md`), apply fixes, and **re-run the spec matrix, verbatim repro, and all impacted test/lint/typecheck gates directly without automatically dispatching another review**.
