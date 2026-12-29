---
name: dev-converge
description: "Compare multiple candidate patches or implementations against tests and architecture contracts, keeping the strongest primary result plus verified whole-block transplants."
---

## Objective

Compare candidate implementations from parallel workers, branches, or worktrees; select the strongest verifiable result, transplant only isolated improvements worth their risk, and leave a clean handoff. Keep one primary implementation plus small, verified, whole-block transplants; never mash patches together or blend them line by line. Look only where candidates differ, and merge whole logical blocks rather than huge files.

## Procedure

1. Setup: identify the candidate worktrees or branches; confirm they share the intended base or record the mismatch; confirm each candidate is isolated from the others. If candidates share hunks or generated outputs, stop and request serial rework instead of forcing a merge. A worker's own report is evidence, not merge approval.
2. Qualify: run the assigned verify commands, or the cheapest equivalent proof, on every candidate, and reject those that fail compilation, tests, or required generated-output checks. Inspect a failed candidate for transplants only when the failure is unrelated to its useful isolated block and that block can be verified independently.
3. Select the primary by alignment with `/arch-contract` (explicit L3 command, when defined), required behavior covered with the least added code, simplicity (lower complexity, fewer dependencies), behavior preservation, and blast radius.
4. Transplant isolated, valuable improvements the primary lacks by copying the whole logical block (function, class, enum, schema entry, test case, or documentation section); never `git merge` or commit-level `cherry-pick` competing worker outputs. Each transplant needs a passing test that demonstrates its value: run the assigned verify command after each one, and revert it immediately if it fails verification or creates style/API inconsistency. Conform to the primary's style.
5. Hand off:
   - Diff against the base branch, trusting `git symbolic-ref refs/remotes/origin/HEAD` rather than assuming `main`/`master`.
   - Run the assigned lint, type, test, generated-output, or SAST checks.
   - Remove temporary worktrees only when this convergence run clearly created them and no evidence still depends on local-only files.
   - Hand off to `/ship-commit` rather than running `git commit` inline.

## Output

```markdown
# CONVERGE REPORT

## Primary Implementation
- <candidate>: <why selected>

## Transplants
- From <candidate>: <whole block ported + verify command that passed>

## Rejected Candidates
- <candidate>: <concrete check failure>

## Verdict
<branch/worktree ready for review or blocking reason>
```
