---
name: ops-doctor
phase: observe
description: "Diagnose agent-surface repository, registry, compiler, local host installation, and optional agent-facing context hygiene without mutating state unless asked."
---

## Objective

Diagnose whether `agent-surface` is internally consistent and whether local generated surfaces match the current compiler model. With `Scope: context`, also audit unstructured agent-facing text (`AGENTS.md`, rules, skills, commands, docs) in `agent-surface` or another target repository to replace enforceable prose with code/lints/tests and validate kept text via blinded ablation. Report drift honestly; never fix files, install surfaces, delete files, or prune branches unless separately asked (note §7 `npm test` and `build` write only to gitignored `dist/` and clean up temporary test worktrees).

## Input

- Scope (default `all`): `repo` (source, registry, compiler), `local` (installed user manifests/surfaces), `context` (agent-facing context hygiene audit on `Target`), or `all` (`repo` + `local`; `context` is opt-in so standard health checks stay fast).
- Depth (default `standard`, for `repo`/`local`/`all`): `quick` (checks 1–4), `standard` (adds install dry-runs & local drift 5–6), `full` (adds §7 sequential `npm test` + `build` + `git diff --check` + `npm pack --dry-run`).
- Context options (`Scope: context` only):
  - `Target`: repository root to audit (default `.`).
  - `Mode` (default `inspect`): `inspect` (inventory + classify only), `plan` (adds concrete mechanical replacement & blinded ablation design), or `apply` (only on explicit request: add lints/checks/tests first, delete dead prose, and gate remaining text removals on pre-registered ablation results).

## 1. Repository Baseline

```bash
pwd
git status --short --branch
node src/cli.mjs inventory
node src/cli.mjs doctor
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

Run `npm run check:generated` and report one line per target defined in `src/registry/targets.json` (generated output count, failed target checks, missing carrier files, unexpected duplicates). Derive active vs deprecated targets dynamically from `src/registry/targets.json` (`in_scope`) rather than relying on a hardcoded list.

## 4. Rules

Run `npm run check:rules` and report attached file/line/byte/token counts plus any reference errors or warnings.

## 5. Install Dry-Runs (`standard` / `full`)

Dry-run representative user-scope installs and project-only ignore targets against a temp directory (`src/registry/targets.json` `in_scope` + `supports_install`):

```bash
node src/cli.mjs install --target claude-code --scope user --dry-run
node src/cli.mjs install --target codex --scope user --dry-run
node src/cli.mjs install --target cursor --scope user --dry-run
node src/cli.mjs install --target kilo --scope user --dry-run
node src/cli.mjs install --target antigravity-cli --scope user --dry-run
node src/cli.mjs install --target cursor --dest /tmp/agent-surface-doctor-project --dry-run
node src/cli.mjs install --target kilo --dest /tmp/agent-surface-doctor-project --dry-run
node src/cli.mjs install --target cline --dest /tmp/agent-surface-doctor-project --dry-run
```

Report blocked writes, stale managed removals, and project-only skips; never pass `--allow-scope-root` from `/ops-doctor`.

## 6. Local Distribution Drift (`local` / `all`)

Inspect user install manifests under `~/.agent-surface/*-manifest.json` and `~/.gemini/.agent-surface/*-manifest.json` (plus active targets from `src/registry/targets.json`) without modifying them: verify valid JSON, matching `target`, existing managed paths, and age relative to HEAD. Missing manifests are warnings unless the user expects that target installed.

## 7. Full Verification (`full` only — run strictly sequentially)

Run one at a time (never in parallel, as both rewrite `dist/` and `npm test` manages temporary git worktrees):

```bash
npm test
npm run build -- --target all
git diff --check
npm pack --dry-run --json
```

## 8. Context Hygiene Audit (`context` scope only)

Audit unstructured agent-facing text (`AGENTS.md`, `CLAUDE.md`, `.cursor/rules/`, `rules/`, `skills/`, `commands/`, and architecture/spec markdown) on `Target`, aiming to prove what text earns its context window:

1. **Inventory & Classify**: list every agent-facing file with byte size and approx tokens (`bytes / 4`), distinguishing always-on vs lazy-loaded vs user-invoked vs human-only docs. Classify every non-trivial claim/section into:
   - `Restates code/types` — delete candidate (canonical truth lives in code, schemas, types, linters, or CLI help).
   - `Mechanically enforceable` — convert into a linter, compiler check, JSON Schema, git hook, or automated test first, then delete the prose.
   - `Irreducible judgment` — keep candidate only if concise, non-obvious, and uncheckable by tooling.
2. **Enforce Before Pruning** (`plan` / `apply`): land executable checks (compiler invariants, CI lints, hooks, tests) BEFORE deleting enforceable prose; convert recurring failure modes into tests or lints rather than accumulating defensive prose. Do not mutate files in `inspect` or `plan`.
3. **Blinded Ablation Gate** (`plan` / `apply` before retaining major text blocks or applying uncertain cuts):
   - Pre-register 1+ representative real tasks with objective verifiers/rubric, isolated replicates (`>=3` recommended per arm), clean base revisions differing ONLY in the text under test, and a clear keep/prune rule BEFORE running.
   - Audit transcripts to separate opened/read files from unused text sitting idle in startup context; grade outputs via automated verifiers or blinded diffs stripped of branch names, SHAs, and notes.
   - Report the scorecard, never-opened files, where extra text helped or hurt, and prune whatever fails the pre-registered rule.

## Output

```text
DOCTOR REPORT — agent-surface

Scope: repo|local|context|all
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
[CHECK 8] Context hygiene (context scope): files=N bytes=N (~tokens), restates=K, mechanical=M, judgment=J | ablation=<n/a|result>

Summary: N errors, M warnings
```
