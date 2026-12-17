# agent-surface

Write your coding-agent setup once, then compile it into native files and configs for 24 agent hosts.

Rules, core skills, explicit-only manual workflows, subagents, external skill packs, ignore files, and first-party MCP services live in one source tree. `src/cli.mjs` compiles them into native formats for Claude Code, Codex, Cursor, Droid, Cline, Kilo, Kimi Code, Qoder, Qwen Code, Kiro, DSH, Zed, OpenCode, and 11 more hosts. Every implemented host supports both `build` and `install`; 23 accept commands and MCP wiring, while DSH accepts skills only.

## Quick start

```bash
git submodule update --init --recursive # initialize the 16 external submodules used by check and tests
npm ci
npm run check                           # validate sources, registries, schemas, and generated output
npm run install:mcps                    # build and link Synapse + Grimoire and build Grimoire's SQLite index
node src/cli.mjs install --target droid --dest "$(mktemp -d)" --category mcps --service openosint,chrome-devtools -y # provision OpenOSINT and Chrome prerequisites used by npm test
npm test                                # integration test suite
npm run build -- --target all           # render all 24 targets into dist/
```

Prerequisites for a clean clone:

- **Compile & static checks (`npm run check`, `npm run build`)**: Node `>= 20.12` and initialized submodules. Building first-party MCPs (`npm run install:mcps`) and running their package suites requires Node `>= 22.17` (`node:sqlite`).
- **Standard integration suite (`npm test`)**: additionally requires `python3 >= 3.11` on `PATH` (validates generated Codex TOML with stdlib `tomllib`; macOS `/usr/bin/python3` is 3.9, so the test checks `python3.13`, `python3.12`, and `python3.11`), provisioned `openosint==2.27.0` with its provider extras (via the `-y` line above, which installs `uv`, `openosint==2.27.0`, and Chrome/Chromium—requires network access, plus `sudo` on Linux for browsers; skip that line only if `uv` and `openosint==2.27.0` with provider extras are already installed), and `xdg-user-dir` (`sudo apt-get install -y xdg-user-dirs`) on Linux for the Cline `Documents` route test. On Debian/Ubuntu (`apt`) and Fedora/RHEL (`dnf`), provisioning `chrome-devtools` installs `google-chrome-stable` and requires Google's official package repository; on headless Linux hosts without that repo, `--service openosint -y` alone suffices for offline `npm test` (planning tests supply an isolated marker when no browser is installed), while a real Chrome/Chromium install is required for live browser qualification (`AGENT_SURFACE_LIVE_LAUNCH=1`).
- **Opt-in live acceptances**: networked launcher, provisioning, REA, and first-party end-to-end suites stay skipped during `npm test` unless explicitly enabled via `AGENT_SURFACE_LIVE_*=1`.

Preview an install before writing to your profile, then apply it:

```bash
node src/cli.mjs install --target claude-code --scope user --dry-run
node src/cli.mjs install --target claude-code --scope user --allow-scope-root
```

`install` auto-builds and links missing `~/.local/bin/synapse-bridge`, `~/.local/bin/synapse-hook`, and `~/.local/bin/grimoire-server` binaries before writing host MCP configs. Run `npm run install:mcps` manually after pulling changes under `mcps/`.

Pass `--no-mcps` for render-only installs (evaluation arms or CI). It writes skills, rules, commands, agents, and ignores into `--dest`, skips MCP wiring, hooks, launchers, and provisioning, and rejects `--service` and `--category mcps`.

## Four-layer model

| Layer | Source | Contents | Delivery |
|---|---|---|---|
| Layer 1 | `rules/*.md` | 8 always-on plain-Markdown rules (`code`, `core`, `git`, `hitl`, `repository`, `task`, `test`, `tool`; `~11 KB`, `2,708` approx tokens via `npm run check:rules`; zero glob/scoped rules) | Synced to every host that accepts rules |
| Layer 2 | `skills/*/SKILL.md` | 8 public `development` skills (`dev-feature`, `dev-fix`, `dev-refactor`, `dev-spec`, `lint-kernel`, `qa-review`, `qa-trace`, `verify-test`) plus 2 optional gitignored `--category private` overlays (`ops-server`, `ops-swarm`) | Model-invocable Agent Skills; general baseline emits 0 Layer 2 skills |
| Layer 3 | `commands/` | 13 committed explicit-only manual workflows (`1` general baseline `ops-docs` + `12` `development`: `arch-*`, `boot-*`, `ops-*`, `ship-*`) | Rendered on all 23 command-capable hosts as directory-form explicit Agent Skills (`disable-model-invocation: true`, Codex `agents/openai.yaml` `allow_implicit_invocation: false`, Kimi Code `type: flow` + `disableModelInvocation: true`) |
| Layer 4 | `mcps/grimoire/` + `external/` | Grimoire `v2.1.0` (schema `v5`, 2 read-only tools: `grimoire_search`, `grimoire_get`) indexing 13 `source-pack`s: `agent-surface-specialists` (`27` first-party skills) + `12` external submodules | On-demand retrieval over MCP instead of startup catalog bloat |

In the `ab05` 128-trial evaluation on Codex `0.173.0` + `gpt-6-luna` (`16` tasks x `2` reps x `4` arms), the development profile doubled task pass rate over baseline: `25.0%` (`8/32`, `none`) -> `34.4%` (`11/32`, `rules`) -> `50.0%` (`16/32`, `dev`, `p = 0.0215`) and `50.0%` (`16/32`, `dev-grimoire`, `p = 0.0078`, zero regressions). Full report: [docs/evals/ab05-codex-luna.md](docs/evals/ab05-codex-luna.md).

## Supported targets and subagents

All 24 targets support `build` and `install`: 23 accept commands and MCP config merges, 18 emit subagents, 3 emit project ignores (`cline`, `cursor`, `kilo`), 7 install to the home directory only unless `--dest` is given (`antigravity-cli`, `codex`, `cursor`, `trae`, `trae-cn`, `trae-cli`, `vscode`), and `dsh` emits skills only. See [docs/reference/targets.md](docs/reference/targets.md) for the full target matrix, adapter guides, planned targets, and out-of-scope hosts.

`--category development` ships 6 subagent roles (`explorer`, `researcher`, `reviewer`, `specifier`, `verifier`, `worker`). `exclude_targets` omits `explorer` and `worker` on Droid (Droid receives 4; the other 17 subagent hosts receive all 6). Subagents inherit session tools, model, and permissions on every host except Kiro, which sets `tools: ["*"]`, an allow-all capability rule, and `skill://` resources.

## Project layout

```text
rules/       - 8 always-on plain-Markdown rules
skills/      - Layer 2 model-invocable Agent Skills (8 public development + 2 optional private)
commands/    - Layer 3 explicit-only manual workflows (13 committed)
subagents/   - 6 normalized subagent definitions
ignores/     - Project ignore template (cline, cursor, kilo)
mcps/        - First-party MCP services: synapse, grimoire (includes 27 specialist skills in mcps/grimoire/skills/)
src/         - Compiler CLI (src/cli.mjs), modules (src/compiler/), registries (src/registry/), schemas (src/schemas/), git hook (src/hooks/)
docs/        - Documentation index (docs/README.md), architecture, roadmap, target matrix, adapter guides, contracts, evals, runbooks
evals/       - Isolated Python evaluation lab (Harbor scenarios, load detector, cohort runner)
tests/       - Integration suites behind npm test
external/    - 16 pinned git submodules (12 Grimoire source-packs, 3 native skill-packs, 1 MCP source)
```

## CLI commands

```bash
node src/cli.mjs inventory
node src/cli.mjs check
node src/cli.mjs skills --json [--phase <phase>]
node src/cli.mjs commands --json [--phase <phase>]
node src/cli.mjs build --target <target|all> [--dry-run]
node src/cli.mjs install --target <target|all> --scope <user|project> [--category <list>] [--service <list>] [--dry-run]
node src/cli.mjs workflow init|doctor|apply|close --run <run_id> [...]
```

## Categories, services, and install ownership

`install` accepts comma-separated or repeated `--target` (or `--runtime`), `--category`, and `--service` flags. Keep output selectors (`commands`, `skills`, `rules`, `instructions`, `subagents`, `ignores`, `plugins`, `external`, `mcps`) separate from asset categories (`development`, `cybersecurity`, `private`).

| Selector | What it installs | Notes |
|---|---|---|
| *(omitted)* | General baseline: rules, `ops-docs`, ignores, Synapse + Grimoire MCP wiring | Resets previously managed opt-in files and config entries |
| `--category external` | Native `skill-pack`s: `archify` and `sanyuan-skills` (excluding `code-review-expert`) | Additive over the general baseline |
| `--category development` | 8 L2 skills, 12 manual workflows, 6 subagents (4 on Droid), `no-ai-slop`, `chrome-devtools` MCP | Warns without failing if optional `ocr` or `playwright-cli` CLI is absent |
| `--category cybersecurity` | `fenjing` and `openosint` MCPs | `ops-pentest-report`, `hack-skills`, and `rev-skills` stay on demand in Grimoire |
| `--category private` | Optional gitignored L2 skills (`ops-server`, `ops-swarm`) | Explicit opt-in only |
| `--category everything` | General baseline + `external` + all 3 asset categories + first-party & categorized MCPs | Single pass; must stand alone and rejects `--service` (`--category all` is retired) |
| `--category mcps --service <id>` | Explicit optional MCPs (`playwright`, `firefox-devtools`, `rea`, `ida-pro-mcp`, `pentest-ai`) | Additive; build [REA](docs/runbooks/rea.md) from `external/rea` before selecting `rea` |

To install every asset category with only Synapse and Grimoire wired, run the general sync, then `--category external`, then `--category development,cybersecurity,private --service synapse,grimoire`.

Key install guarantees (full details in [docs/architecture.md](docs/architecture.md)):

- **Manifest ownership**: `.agent-surface/<target>-manifest.json` tracks managed files and config keys. Existing unclaimed files block with `UNOWNED_DESTINATION`; co-owned files stay until the last owner drops them; pending union manifests let interrupted runs resume safely.
- **Scope and target rules**: live writes to a scope root require `--allow-scope-root` (or `--dest`). Project-scope `--target all` skips the 7 home-only targets unless named explicitly or paired with `--dest`; project-only `ignores/` skip on user-scope installs.
- **Non-destructive merges and permissions**: MCP and hook configs merge beside unknown sibling entries. No target writes host approval, sandbox, or YOLO modes; only Codex `[mcp_servers.synapse]` sets `default_tools_approval_mode = "approve"` so Synapse writes work if the user chooses `approval_policy = "never"`.
- **Retired targets**: `antigravity`, `codex-plugin`, `gemini-cli`, `vscodium`, `windsurf`, and `openhands` have no automatic cleanup; remove any leftover `~/.agent-surface/<target>-manifest.json` and its recorded files by hand.

## First-party MCP services

Both services run locally over stdio with zero secrets and auto-merge into all 23 MCP-capable hosts:

- **Synapse** ([mcps/synapse/README.md](mcps/synapse/README.md)): shared SQLite memory (`~/.synapse`) and advisory file leases, plus a `PostToolUse` hook (`synapse-hook`) on Claude Code, Codex, and Droid.
- **Grimoire** ([mcps/grimoire/README.md](mcps/grimoire/README.md)): read-only FTS5 skill index (`~/.grimoire/index.sqlite`, schema `v5`) serving 27 first-party specialist skills and 12 external `source-pack`s through `grimoire_search` and `grimoire_get`.

## Workflow kernel (optional)

For multi-workstream or release-gated tasks, `workflow-orchestrator` (in Grimoire) selects the lightest profile from direct work up to a formal run ledger under `.agent-surface/workflows/<run_id>/`. `workflow-runtime` (in Grimoire) qualifies host discovery and tool execution, `workflow-doctor` (in Grimoire) validates ledger schema and state, and `verify-readiness` (in Grimoire) gates release claims on real checks.

Architecture-heavy tasks can stage independent models without the formal ledger: `/arch-roadmap` -> `dev-spec` -> `dev-core` (in Grimoire) -> pause -> `dev-feature`.

## Further reading

- [Documentation Index](docs/README.md) · [Architecture](docs/architecture.md) · [Target Matrix & Adapter Guides](docs/reference/targets.md)
- [`ab05` Codex + `gpt-6-luna` Report](docs/evals/ab05-codex-luna.md) · [REA Setup Runbook](docs/runbooks/rea.md) · [Contributing](CONTRIBUTING.md)

## License

MIT
