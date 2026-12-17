# Contributing

`agent-surface` compiles one source tree into 24 implemented host targets. See [docs/architecture.md](docs/architecture.md) for the compiler pipeline and ownership model. Registries are the source of truth, and `check` + `test` gate every change.

## Setup

Follow the canonical clean-clone bootstrap in [README.md](README.md#quick-start):

```bash
git submodule update --init --recursive
npm ci
npm run install:mcps
node src/cli.mjs install --target droid --dest "$(mktemp -d)" --category mcps --service openosint,chrome-devtools -y
npm run check && npm test
```

Prerequisite tiers (full details in [README.md](README.md#quick-start)):

- **Compile & static validation (`npm run check`, `npm run build`)**: Node `>= 20.12` (`ajv`, `jsonc-parser`, `@decimalturn/toml-patch`, `yaml`) and initialized submodules. `npm run install:mcps` and MCP package tests require Node `>= 22.17` (`node:sqlite`).
- **Standard integration suite (`npm test`)**: also requires `python3 >= 3.11` on `PATH` (`tomllib` for Codex TOML validation), provisioned `openosint==2.27.0` with provider extras (the `-y` line above; skip only if already installed), and `xdg-user-dir` (`xdg-user-dirs`) on Linux. On Debian/Ubuntu (`apt`) and Fedora/RHEL (`dnf`), provisioning `chrome-devtools` requires Google's package repository for `google-chrome-stable`; `--service openosint -y` alone suffices for headless offline `npm test`, while a real Chrome/Chromium install is needed for live browser acceptance (`AGENT_SURFACE_LIVE_LAUNCH=1`).
- **Opt-in live acceptances**: remain skipped during `npm test` unless enabled with `AGENT_SURFACE_LIVE_*=1`.

## Development loop

1. Edit the authored source files, never `dist/`.
2. Run `npm run check && npm test`; both must pass.
3. Run `npm run build -- --target <target>` and inspect `dist/<target>/` to verify rendered output.
4. Work on a branch with focused, imperative commits. Never commit directly to `main`, and push only when requested.

## Adding assets and targets

- **Core skill (Layer 2)**: create `skills/<name>/SKILL.md` (with optional `references/` companions) and register it in the matching `src/registry/*-assets.json`. Run `check` and `test`.
- **Command, rule, subagent, or specialist skill**: add files under `commands/`, `rules/`, `subagents/`, or `mcps/grimoire/skills/`. Commands, rules, and subagents render only on adapters that declare that surface. To exclude a subagent from a host, set optional `exclude_targets` in `subagents/<name>.md` (valid target IDs live in `subagentTargets` in `src/compiler/source-primitives.mjs`). Specialist skills under `mcps/grimoire/skills/` are indexed on demand by Grimoire.
- **Target**: add the adapter and its producers in `src/compiler/targets.mjs`, renderers in `src/compiler/render.mjs`, and install roots in `src/compiler/roots.mjs`. Register matching entries in `src/registry/targets.json` (`renders` tokens) and `src/registry/target-capabilities.json` (`generated_render_tokens` and `surfaces`). `npm run check` enforces agreement across all three. Add `docs/adapters/<target>/README.md` and snapshot coverage in `tests/`.
- **Host MCP wiring**: add `mcpConfig` (or `mcpConfigs`) to the adapter in `src/compiler/targets.mjs`, wire format merge logic in `src/compiler/merge.mjs`, and add the `mcps` token to both registries. Any new format requires a non-destructive, idempotent merge that preserves sibling entries and comments, blocks on ambiguous shapes instead of corrupting config, and includes merge tests. Mark `surfaces.mcp` as `generated` in `target-capabilities.json`.
- **External pack**: add a pinned git submodule under `external/` and declare it in `src/registry/optional-services.json`. Native packs use `kind: "skill-pack"` with `skill_roots`. Large or specialist catalogs stay `kind: "source-pack"` (without `skill_roots`) and set `served_by: ["grimoire"]`.
- **First-party MCP service**: implement the package under `mcps/<name>/` (with its own `package.json`, tests, and `install.mjs`) and register it with `first_party: true` and `kind: "mcp"` in `src/registry/optional-services.json`.

## Standards

- **Merge without clobbering**: the compiler owns only the keys and manifest entries it writes; unknown sibling values and comments stay intact.
- **Honest capability matrix**: classify every target surface as `generated`, `manual`, `not-generated`, or `not-applicable` with a concrete reason in `src/registry/target-capabilities.json`.
- **Evidence over guesses**: tie every doc claim to a live file, command, or config, and mark unverified surfaces explicitly.
- **Green CI gates**: `npm run check`, `npm test`, `npm run build -- --target all`, and the MCP package test suites must pass before merge.

## Writing rules, skills, and commands

Every always-on rule costs context on every turn of every host, every skill description loads in every session, and every skill body loads whenever triggered. Longer context reduces instruction compliance ([IFScale](https://arxiv.org/abs/2507.11538), [Levy 2024](https://arxiv.org/abs/2402.14848), [Context Rot](https://research.trychroma.com/context-rot)), and focused skills beat exhaustive ones ([SkillsBench](https://arxiv.org/abs/2602.12670)). Keep only what a capable model gets wrong without the instruction.

- **Budget**: keep the always-on rule bundle well below host caps (Codex reads 32 KiB of project `AGENTS.md`; `npm run check:rules` prints approximate tokens). Write skill descriptions in one or two trigger-first sentences stating what the skill does and when to pick it over siblings. Keep each `SKILL.md` body under 500 lines and ~5,000 tokens, moving detail into one-level `references/` files ([Agent Skills](https://agentskills.io/specification)).
- **One canonical home**: state each obligation once and link to it (`rules/test.md`, `rules/code.md`). Because skills and commands can install on hosts without rules, state inline what a procedure directly requires (such as report fields or gate commands) and treat rule pointers as supplements.
- **Plain imperatives**: write one concrete instruction per sentence with explicit scope, naming exact commands, paths, or values. Drop rationale essays, personas, and ALL-CAPS emphasis, and put the highest-priority constraints first.
- **Add on evidence**: add rules for observed failure modes, trust boundaries, tool usage, or completion gates. Drop instructions the model already follows, while preserving failure-preventing steps even when trimming tokens. Verify value by removing a block and rerunning the task.
- **No contradictions or dangling references**: specify precedence whenever two rules can collide. Keep commands runnable as written; adapters rewrite or fail on dangling references rather than emitting them.
- **Enforce hard bans in tooling**: move critical prohibitions into hooks, deny rules, or automated checks and point to them from prose.
- **Keep authoring guidance here**: put style advice in this file instead of always-on rules.

## Commit-message hook

`src/hooks/strip-ai-attribution.sh` removes AI attribution, co-author trailers, and vendor footers from commit messages (`tests/suites/hooks.test.mjs` covers it). `npm ci` does not install it automatically. Enable it in this checkout with:

```bash
git config core.hooksPath src/hooks
printf '#!/bin/sh\nexec "$(dirname "$0")/strip-ai-attribution.sh" "$1"\n' > src/hooks/prepare-commit-msg
chmod +x src/hooks/prepare-commit-msg
```

Git ignores `src/hooks/prepare-commit-msg`, keeping the wrapper local. Run `strip-ai-attribution.sh --check <file>` to reject attribution instead of rewriting it.
