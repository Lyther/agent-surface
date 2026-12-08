---
name: dev-pr-iterate
description: "Use when iterating on an open pull request: triaging review comments skeptically, reproducing failing CI checks locally, fixing verified defects, and responding with evidence. Do NOT use for reviewing another author's diff (qa-review) or greenfield features (dev-feature)."
---

## Objective

Close open PR feedback and CI failures rapidly without cargo-culting bad reviewer suggestions, missing silent CI failures, or piling speculative commits onto a branch.

## Phase 1: Gather Full PR & CI State

Fetch authoritative PR context before touching code:

1. Inspect PR description, diff against target base, review threads/comments, and check runs (`gh pr view --comments`, `gh pr checks`, `gh api` for unresolved review threads).
2. Download raw failure logs for every failing or canceled check (`gh run view <id> --log-failed`) rather than guessing from step names.
3. Re-read any referenced code paths and CI workflow YAML in the repo before evaluating comments.

## Phase 2: Triage Comments Skeptically

Treat every review comment (human or automated scanner/bot) as a hypothesis to test, not an automatic command:

- **Valid defect / security / contract gap / unclear invariant**: accept and fix on the root path, adding or updating tests where behavior or edge handling changed.
- **Factually wrong, out-of-scope, or style/taste churn contradicting repo conventions**: push back concisely in the reply with exact `path:line` evidence, failing/passing test output, or existing project rules rather than introducing unnecessary complexity or churn.
- **Ambiguous architectural trade-off**: stop and clarify with the PR author/maintainer before rewriting an interface.

## Phase 3: Reproduce & Fix Locally

1. Reproduce failing CI steps (build, lint, typecheck, unit/integration tests, generated-file checks) locally using the exact environment flags/commands from CI before editing (`dev-fix` for bugs).
2. Distinguish real code failures from CI infra flakes (quote exact logs if reporting a flake rather than papering over it with retries or relaxed checks).
3. Fix root causes cleanly in focused edits; re-run both the failed check and impacted tests/linters locally after the final edit.

## Phase 4: Verify Clean Branch & Respond

1. Verify `git status` and `git diff` contain only intended changes (no stray debug edits, unrequested reformatting, or AI attribution in commits/PR text per `rules/git.md`).
2. Commit cleanly and push only when requested or already authorized (`rules/git.md`, `/ship-commit`).
3. Summarize per-thread resolution concisely (`Fixed in <sha/path:line>` or `Declined: <evidence>`) and report exact local check results vs remote CI rerun status.
