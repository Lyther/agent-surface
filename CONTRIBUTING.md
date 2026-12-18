# Contributing

`src/compiler/targets.mjs` and the registries under `src/registry/` are the source of truth for targets, source kinds, services, and asset categories. Every change must pass `npm run check` and `npm test`.

## Clean-clone setup

```bash
git submodule update --init --recursive
npm ci
npm run install:mcps
node src/cli.mjs install --target droid --dest "$(mktemp -d)" --category mcps --service openosint,chrome-devtools -y
npm run check && npm test
```

Tooling requirements:

- Compile and `npm run check`: Node `>= 20.12` and initialized submodules.
- `npm run install:mcps` and MCP package suites (`npm --prefix mcps/synapse test`, `npm --prefix mcps/grimoire test`): Node `>= 22.17` (`node:sqlite`).
- Offline `npm test`: `python3 >= 3.11` on `PATH` (for stdlib `tomllib` checks), provisioned `openosint==2.27.0` with provider extras (installed by the `-y` command above), and `xdg-user-dir` (`xdg-user-dirs`) on Linux. On headless Linux without Google's Chrome package repo, `--service openosint -y` is enough for offline `npm test`.
- Live networked acceptances stay skipped during `npm test` unless enabled with `AGENT_SURFACE_LIVE_*=1`.

## Development loop

1. Edit source files, never `dist/`.
2. Run `npm run check && npm test`.
3. Run `npm run build -- --target <target>` and inspect `dist/<target>/` when changing renderers.
4. Work on a branch with focused commits. Never commit directly to `main`.

## Adding assets, targets, and packs

Put new sources under `rules/`, `skills/<name>/SKILL.md`, `commands/`, `subagents/`, or `mcps/grimoire/skills/`, and register skills, commands, or subagents in the matching `src/registry/*-assets.json`. Subagents can exclude specific hosts with `exclude_targets` (valid IDs live in `src/compiler/source-primitives.mjs`).

To add a target, implement the adapter and `generatedOutputMinimums` entry in `src/compiler/targets.mjs`, renderers in `src/compiler/render.mjs`, roots in `src/compiler/roots.mjs`, and smoke checks in `validateGeneratedTarget` (`src/compiler/check.mjs`). Any new MCP merge format in `src/compiler/merge.mjs` must preserve sibling keys and comments, block on ambiguous shapes instead of corrupting config, and include merge tests. Update `docs/targets.md` and snapshot tests.

To add an external pack, pin a git submodule under `external/` and declare it in `src/registry/optional-services.json` with the exact same `commit` SHA (`npm run check` fails on pin drift). Native packs use `kind: "skill-pack"` with `skill_roots`; large or specialist catalogs stay `kind: "source-pack"` with `served_by: ["grimoire"]`.

To add a first-party MCP, create a package under `mcps/<name>/` with `package.json`, tests, and `install.mjs`, and register it with `first_party: true` and `kind: "mcp"` in `src/registry/optional-services.json`.

## Writing rules, skills, and commands

Keep always-on `rules/` well below host limits (Codex caps project `AGENTS.md` at 32 KiB; `npm run check:rules` prints approximate tokens). Keep `SKILL.md` bodies under 24,000 bytes (Antigravity CLI's load limit, enforced by `npm run check`), moving detail into one-level `references/` files.

State each rule once in one canonical file and link to it. Write plain imperatives with exact commands, paths, or values, and add rules only for observed failures, trust boundaries, or verification gates. Put hard prohibitions in hooks or checks rather than prose.

## Optional commit-message hook

`src/hooks/strip-ai-attribution.sh` strips AI attribution trailers from commit messages (`tests/suites/hooks.test.mjs`). Enable it locally with:

```bash
git config core.hooksPath src/hooks
printf '#!/bin/sh\nexec "$(dirname "$0")/strip-ai-attribution.sh" "$1"\n' > src/hooks/prepare-commit-msg
chmod +x src/hooks/prepare-commit-msg
```
