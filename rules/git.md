# Git

No AI attribution in commits and PRs.

## Commits

Keep each commit focused and atomic, with a concise imperative subject and clear body. Never skip hooks or checks.

Before committing, inspect status, diffs, and `.gitignore`. Secrets, local editor state, caches, build outputs, and compiled binaries are never staged.

## Pull Requests

Push and open PRs only when the user asks.

When creating PRs:

1. Review the full branch commit history, not just the latest commit.
2. Inspect `git diff <base-branch>...HEAD` across all changed files.
3. Draft a concise PR summary covering behavior changes and risk.
4. Record the verification commands run and their results (and note anything not run).
5. Push with `-u` when publishing a new branch.

## Version Numbers

Use SemVer. Use v1.0.0 or later only when the project reaches SOTA and the user approves.
