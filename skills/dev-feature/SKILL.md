---
name: dev-feature
description: "Use when implementing a planned feature, enhancement, or behavior change with tests and real verification. Do NOT use for diagnosed bug fixes (dev-fix), formal spec-only RED tests without coding (/dev-spec), or behavior-preserving restructuring (dev-refactor)."
---

## Objective

Implement real behavior cleanly and prove it with evidence.

- Never hardcode return values, stub required runtime paths, or fake production behavior.
- Test substitutes follow `rules/test.md`: never mock the unit under test or claim integration/E2E proof from a substitute; document every unavoidable external boundary substitute (`SUBSTITUTE_JUSTIFICATION`). Constructed inputs that the real code reads are not substitutes.
- Never modify, delete, or comment out an existing test merely to make it pass; fix the code (`expect(true).toBe(true)` is sabotage).

If an active `.agent-surface/workflows/current.json` formal run exists, pair execution with `workflow-worker` in Grimoire (`grimoire_get`, pack `agent-surface-specialists`) to follow `FILESCOPE`, write `worker.json`, and advance the ledger.

## Phase 1: Ground & Lock the Target

1. Read the nearest relevant spec, acceptance criteria, existing tests, contracts, callers, and manifest (`package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`) before editing. Never invent imports, APIs, flags, or schema fields; reuse shared shapes from `arch-contract` (Grimoire) when defined.
2. Preserve the repository's existing stack, tooling, and public contracts unless the task explicitly changes them. Inject time, randomness, or I/O where tests need deterministic control.
3. State what must pass, fail, or stay compatible; add or update tests for new behavior and touch existing assertions only when the contract intentionally changes.
4. Before adding or updating any dependency, check maintenance, license, advisories, install scripts/native binaries, transitive footprint, and lockfile impact (`ops-deps` in Grimoire), confirming existing deps cannot solve it cleanly.

## Phase 2: UI & Browser Verification

When changing frontend components, styling, routes, or interactive state:

- Follow existing stack, router, data-fetching/loader layer, design tokens, and state placement (URL for shareable view state; local state for transients; server cache for remote data).
- Handle loading, error, empty, permission-denied, and pending/failure action states cleanly; keep semantic elements, keyboard navigation, and focus behavior intact.
- Verify real browser rendering and interactive flows (navigation, network/console errors, layout, and state transitions) with browser tools when available rather than relying on unit/DOM snapshots alone.

## Phase 3: Implement & Resolve Blockers

Implement in cohesive, reviewable vertical slices, verifying each slice as you go:

- Compute real results and handle every failure mode and sad path explicitly (`rules/code.md`).
- Resolve ordinary obstacles yourself: repository discovery, choosing test/build scripts from manifests/CI, scoped lint/typecheck fixes in touched files, and updating docs for changed behavior.
- Refresh generated outputs only when the repo's contract/generator requires it.
- When the change starts adding weight (a new helper, layer, dependency, flag, cap, or guard, or a second copy of a rule), run the `dev-chore` checkpoint (Grimoire) before continuing.
- Ask or report a blocker only when a literal human action (login/device/CAPTCHA), missing material product decision, or repeated attempts stop producing new diagnostic progress (`rules/hitl.md`).

## Phase 4: Self-Audit & Proof

1. Verify every changed path against `rules/code.md` (no hardcoded stubs, no weakened tests, all new imports declared, sad paths handled, no debug noise).
2. Run focused tests first (`verify-test` when auditing suite quality/discrimination), then broader repo checks (`typecheck`, `lint`, full suite as warranted). For deeper language toolchain baselines or performance/edge harnesses, fetch `lint-*`, `verify-edge`, or `verify-performance` from Grimoire.
3. Refactor only after tests are green, as a separate step (`dev-refactor`). Do not commit or push unless requested (`rules/git.md`, `/ship-commit`).

## Output

Summarize what changed, impacted files, checks actually run with observed results, any remaining gaps or `BLOCKED` prerequisites, and `/ship-commit` readiness.
