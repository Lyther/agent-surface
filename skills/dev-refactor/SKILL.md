---
name: dev-refactor
description: "Use when restructuring or simplifying existing code without changing its behavior: flattening nesting, splitting long functions, removing needless layers and wrappers, merging duplicated logic, or renaming for intent. Do NOT use for behavior changes (dev-feature), bug fixes (dev-fix), or repository-wide debt sweeps (/ops-clean)."
---

## Objective

Make the target easier to read and change while it does exactly what it did before. Success is a named removal (a layer, wrapper, duplicated rule, flag, dead branch, or level of nesting that no longer exists), not a lower line count or a new house style.

- Behavior is frozen: same outputs, errors, side effects, and public API, unless the user explicitly asks for an API change.
- Report a bug found mid-refactor instead of fixing it inside the refactor; hand it to `dev-fix` afterwards.
- Never weaken, skip, or rewrite an existing assertion to make a step pass; a red check means the step changed behavior (`rules/test.md`).

If an active `.agent-surface/workflows/current.json` formal run exists, pair execution with `workflow-worker` in Grimoire (`grimoire_get`, pack `agent-surface-specialists`) to follow `FILESCOPE`, write `worker.json` as `dev-refactor` with pre- and post-change evidence under `behavior_preservation`, and advance the ledger.

## Phase 1: Pin Behavior

1. Find the target's real entry points, its callers, and the tests that exercise them; run those tests and record the green baseline command.
2. When coverage is thin, add pinning tests first through the public interface: the main path, error paths, and the edge inputs the current code handles (`rules/code.md`). Pin what the code does today even where it looks wrong, and note the suspected bug.
3. If behavior cannot be pinned (no runnable entry point, hardware, production-only state), stop and report what blocks pinning; refactor unpinned code only when the user accepts that risk.

## Phase 2: Find the Weight

Read the target and its callers, then list concrete problems with locations, ranked by how much they cost a reader:

- Deep nesting, long functions doing several jobs, boolean parameters that switch behavior.
- Wrappers, adapters, interfaces, or factories with one implementation and no policy of their own.
- The same rule, validation, mapping, or error handling written twice; parallel sources of truth kept in sync by hand.
- Dead branches, unused parameters, configuration with one real value, defensive checks no caller can reach.
- Names that describe mechanics instead of intent; modules whose parts change for unrelated reasons.

Reuse helpers the repository already has instead of writing new ones, and check the language's idioms (`lint-*` in Grimoire) before choosing a replacement.

## Phase 3: Transform in Small Steps

Apply one transformation at a time and rerun the pinning checks after each:

- Flatten with guard clauses and early returns; replace a nested conditional chain with a lookup or a match where the language has one.
- Extract a function only when it names a real concept; inline a wrapper, layer, or indirection that adds a name but no behavior.
- Merge a duplicate into the owner that already exists and delete the copy.
- Delete dead code, unused parameters, and single-valued configuration outright, together with the tests that only pinned them.
- Split a module only when its parts have distinct responsibilities; keep moves and renames in separate steps from logic edits so each diff reads cleanly.

When a check goes red, undo that step instead of patching around it. When the refactor starts adding weight (a new helper, layer, generic utility, configuration axis, or guard), run the `dev-chore` checkpoint (Grimoire) before continuing. Ask before a step that needs a public API, persisted-format, or architecture change (`rules/hitl.md`).

## Phase 4: Prove

1. Rerun the baseline checks, plus lint and typecheck for touched files; run the wider suite when shared code moved.
2. Read the final diff for behavior edits: existing assertions unchanged (except tests deleted with the dead code they pinned), and no changed outputs, error messages, or side effects.
3. Do not commit unless asked; keep refactor commits apart from feature and fix commits (`/ship-commit`).

## Output

Report what was removed or flattened (named), changed files, the before -> after checks, the size delta, suspected bugs left for `dev-fix`, and anything deferred.
