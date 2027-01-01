# agent-surface

Write your coding-agent setup once and compile it into native configs for [32 hosts](docs/targets.md).

Rules, skills, manual workflows, subagents, ignore files, external skill packs, and first-party MCP servers live in one source tree. `src/cli.mjs` builds and installs them into native layouts for Claude Code, Codex, Cursor, Droid, Cline, Kilo, Kimi Code, Kiro, OpenCode 1 and 2, OpenHands Agent Canvas, OpenClaw, Hermes Agent, and other hosts.

## Quick start

```bash
git submodule update --init
npm ci
node src/cli.mjs install --target claude-code --scope user --dry-run
node src/cli.mjs install --target claude-code --scope user --allow-scope-root
```

Before merging host configs, `install` compiles and links the first-party MCP launchers (`~/.local/bin/synapse-bridge`, `synapse-hook`, `grimoire-server`) that are missing or don't run a build of this checkout's current sources. It installs no other program: a server that needs a missing one (npx, a browser, a CLI) is left out, and the run prints how to get it, installs everything else, and exits 1. To update, pull and run these commands again, then rerun each `--category` or `--service` install you added, because the install above removes what they added.

Pass `--no-mcps` for render-only installs into `--dest` (for example in CI). It skips MCP configs, hooks, launchers, and server builds, and rejects `--service` and `--category mcps`.

## Four-layer model

Startup context stays small by splitting instructions across four layers:

| Layer | Source | Contents | Delivery |
|---|---|---|---|
| 1 | `rules/*.md` | 8 always-on plain-Markdown rules (`code`, `core`, `git`, `hitl`, `repository`, `task`, `test`, `tool`) | Bundled or per-rule files on every rule-capable host |
| 2 | `skills/*/SKILL.md` | 8 public `development` skills (`dev-feature`, `dev-fix`, `dev-refactor`, `dev-spec`, `lint-kernel`, `qa-review`, `qa-trace`, `verify-test`) plus 3 optional gitignored `private` overlays (`ops-server`, `ops-swarm`, `pentest-run`) | Auto-invocable Agent Skills (baseline installs emit none) |
| 3 | `commands/` | 13 public manual workflows (`ops-docs` in baseline; 12 `arch-*`, `boot-*`, `ops-*`, `ship-*` workflows in `development`) plus 2 optional gitignored `private` overlays (`pentest-init`, `pentest-report`) | Agent Skills marked for explicit selection. [Host enforcement varies](docs/targets.md#shared-conventions). |
| 4 | `mcps/grimoire/` + `external/` | Grimoire MCP indexing 16 first-party specialist skills plus 13 external `source-pack` submodules | Retrieved on demand via `grimoire_search` and `grimoire_get` |

`--category development` also ships 5 subagent roles (`explorer`, `researcher`, `reviewer`, `specifier`, `worker`) where supported. Droid keeps its built-in `explorer` and `worker`. Oh My Pi keeps its built-in `reviewer`.

## CLI and categories

```bash
node src/cli.mjs inventory
node src/cli.mjs check
node src/cli.mjs skills --json [--phase <phase>]
node src/cli.mjs commands --json [--phase <phase>]
node src/cli.mjs build --target <target|all> [--dry-run]
node src/cli.mjs install --target <target|all> --scope <user|project> [--category <list>] [--service <list>] [--dry-run]
```

`install` accepts comma-separated or repeated `--target` (or `--runtime`), `--category`, and `--service` flags. Do not mix output selectors (`commands`, `skills`, `rules`, `instructions`, `ignores`, `plugins`, `external`, `mcps`) with asset categories (`development`, `cybersecurity`, `private`) in one command.

| Selector | Installs | Behavior |
|---|---|---|
| *(omitted)* | General baseline: rules, `ops-docs`, project ignores, Synapse and Grimoire MCP wiring | Prunes previously managed opt-in files and config entries |
| `--category external` | Native `skill-pack`s (`archify`, `sanyuan-skills` minus `code-review-expert`) | Additive over baseline |
| `--category development` | 8 L2 skills, 12 workflows, 5 subagents (3 on Droid, 4 on Oh My Pi), `no-ai-slop`, `chrome-devtools` MCP | Warns without blocking if optional `ocr` or `playwright-cli` is absent |
| `--category cybersecurity` | Rules and cleanup of previously managed cybersecurity MCPs | `about-security`, `hack-skills`, and `rev-skills` stay on demand in Grimoire |
| `--category private` | Local gitignored overlays (`ops-server`, `ops-swarm`, `pentest-run`, `pentest-init`, `pentest-report`) | Explicit opt-in only |
| `--category everything` | Baseline, `external`, all 3 asset categories, and first-party plus categorized MCPs | Single pass; stands alone and rejects `--service` |
| `--category mcps --service <id>` | Explicit optional MCPs (`playwright`, `firefox-devtools`, `rea`, `ida-pro-mcp`, `pentest-ai`) | Additive; build [REA](docs/runbooks/rea.md) from `external/rea` before selecting `rea` |

To install every asset category with only Synapse and Grimoire wired, run a baseline sync, then `--category external`, then `--category development,cybersecurity,private --service synapse,grimoire`.

Fenjing and OpenOSINT are catalog-only entries in the local Grimoire MCP list. Direct selection with `--service` is retired. A cybersecurity sync removes their previously categorized entries. A full baseline or `everything` sync also removes older managed entries without category metadata. Unmanaged configuration and installed applications stay in place.

## Docs

- [Targets and host quirks](docs/targets.md)
- [Architecture and ownership model](docs/architecture.md)
- [Synapse MCP](mcps/synapse/README.md) (local shared memory, advisory locks, a hook that delivers new records)
- [Grimoire MCP](mcps/grimoire/README.md) (read-only FTS5 catalog of skills, MCP lists, and tool lists)
- [REA setup runbook](docs/runbooks/rea.md)
- [Contributing and test setup](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

## License

MIT
