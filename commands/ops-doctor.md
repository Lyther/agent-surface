---
name: ops-doctor
phase: observe
description: "Diagnose agent-surface repository, registry, compiler, rules, and local host installation health without mutating state."
---

## Objective

Diagnose whether `agent-surface` is internally consistent and whether local generated surfaces match the current compiler model. Report drift honestly; never fix files, install surfaces, delete files, or prune branches unless separately asked. (Note §7 `npm test` and `build` write only to gitignored `dist/` and clean up temporary test worktrees.)

## Input

- Scope (default `all`): `repo` (source, registry, compiler), `local` (installed user manifests/surfaces), or `all`.
- Depth (default `standard`): `quick` (checks 1–4), `standard` (adds install dry-runs & local drift 5–6), `full` (adds §7 sequential `npm test` + `build` + `git diff --check` + `npm pack --dry-run`).

## 1. Repository Baseline

```bash
pwd
git status --short --branch
node scripts/agent-surface.mjs inventory
node scripts/agent-surface.mjs doctor
```

Report current branch, dirty state, inventory counts (`skills`, `commands`, `rules`, `subagents`, `ignores`, `schemas`, `packs`/external services), and local tool availability. Dirty worktree fails only if the requested health claim requires clean state.

## 2. Source & Registry Integrity

```bash
npm run check
npm run check:skills
npm run check:commands
```

Report skill, pack-skill, and manual-command counts, metadata errors, unresolved command/skill refs, registry/schema validation, source-kind drift, and adapter/registry render-token drift.

## 3. Generated Surface Integrity

Run `npm run check:generated` and report one line per target defined in `registry/targets.json` (generated output count, failed target checks, missing carrier files, unexpected duplicates). Derive active vs deprecated targets dynamically from `registry/targets.json` (`in_scope`) rather than relying on a hardcoded list.

## 4. Rules

Run `npm run check:rules` and report attached file/line/byte/token counts plus any reference errors or warnings.

## 5. Install Dry-Runs (`standard` / `full`)

Dry-run representative user-scope installs and project-only ignore targets against a temp directory (`registry/targets.json` `in_scope` + `supports_install`):

```bash
node scripts/agent-surface.mjs install --target claude-code --scope user --dry-run
node scripts/agent-surface.mjs install --target codex --scope user --dry-run
node scripts/agent-surface.mjs install --target cursor --scope user --dry-run
node scripts/agent-surface.mjs install --target kilo --scope user --dry-run
node scripts/agent-surface.mjs install --target antigravity-cli --scope user --dry-run
node scripts/agent-surface.mjs install --target cursor --dest /tmp/agent-surface-doctor-project --dry-run
node scripts/agent-surface.mjs install --target kilo --dest /tmp/agent-surface-doctor-project --dry-run
node scripts/agent-surface.mjs install --target cline --dest /tmp/agent-surface-doctor-project --dry-run
```

Report blocked writes, stale managed removals, and project-only skips; never pass `--allow-scope-root` from `/ops-doctor`.

## 6. Local Distribution Drift (`local` / `all`)

Inspect user install manifests under `~/.agent-surface/*-manifest.json` and `~/.gemini/.agent-surface/*-manifest.json` (plus active targets from `registry/targets.json`) without modifying them: verify valid JSON, matching `target`, existing managed paths, and age relative to HEAD. Missing manifests are warnings unless the user expects that target installed.

## 7. Full Verification (`full` only — run strictly sequentially)

Run one at a time (never in parallel, as both rewrite `dist/` and `npm test` manages temporary git worktrees):

```bash
npm test
npm run build -- --target all
git diff --check
npm pack --dry-run --json
```

## Output

```text
DOCTOR REPORT — agent-surface

Scope: repo|local|all
Depth: quick|standard|full

[CHECK 1] Repository baseline
  branch: <current-branch>
  worktree: clean|dirty
  inventory: skills=N commands=N rules=N subagents=N ignores=N schemas=N

[CHECK 2] Source and registry integrity: passed|failed
[CHECK 3] Generated surfaces: N targets ok | <failures>
[CHECK 4] Rules: files=N lines=N bytes=N approx_tokens=N (errors=N, warnings=N)
[CHECK 5] Install dry-runs: passed|blocked|skipped
[CHECK 6] Local distribution drift: <summary>
[CHECK 7] Full verification: npm test=<status>, build all=<status>

Summary: N errors, M warnings
```
