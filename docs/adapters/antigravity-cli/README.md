# Antigravity CLI

Unified plugin target for Antigravity 2.0 Desktop, IDE, and CLI. Installs are home-only (`~/.gemini` root unless `--dest` is supplied); `agent-surface` stages the plugin source and `agy plugin install` imports it into `~/.gemini/config/plugins/agent-surface/`. See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

All generated files land under `~/.gemini/antigravity-cli/plugins/agent-surface/`:

- `plugin.json` and `README.md` (plugin metadata)
- `skills/<name>/SKILL.md` (canonical skills, explicit-only manual workflows with `disable-model-invocation: true`, and external skills)
- `agents/<name>.md` (6 subagents)
- `rules/<rule>.md` (8 rules, each with `trigger: always_on`)
- `mcp_config.json` (`mcpServers` for 2 first-party MCPs: `synapse` and `grimoire`)

## Runtime notes

- Validate and import the staged plugin after every install that updates it, because Antigravity keeps running its imported copy until reinstalled:
  ```bash
  agy plugin validate ~/.gemini/antigravity-cli/plugins/agent-surface
  agy plugin install ~/.gemini/antigravity-cli/plugins/agent-surface
  ```
- Generated agents omit `tools` and receive Antigravity CLI's default agent toolset. Host enforcement of `disable-model-invocation: true` remains unproven.
- Antigravity loads only the first 24,000 bytes of a skill body. `npm run check` enforces this cap on first-party skills (`arch-diagram` [L3 explicit command], `dev-feature`, `lint-kernel`, and `ops-swarm` [`--category private`] keep supporting material in `references/`). External `sigma` from `sanyuan-skills` exceeds 24,000 bytes and ships unmodified.
- `agent-surface` owns only the staged plugin directory; Antigravity owns the imported copy under `~/.gemini/config/plugins/agent-surface/`.

## Qualification & references

- Antigravity CLI `1.4.2` (macOS arm64, 2026-10-18 and 2026-10-19): `agy plugin validate --json` passed with 0 errors once rules carried `trigger: always_on` (6 rules at that time; 8 rules today), 6 agents, and 2 MCP servers; confirmed the 24,000-byte body warning. Validation only; GUI and live agent sessions are untested.
- Antigravity CLI `1.5.3` (macOS arm64, 2026-11-11): `agy plugin validate --json` confirmed the 24,000-byte warning on `sigma` (`sanyuan-skills`).
- [Antigravity CLI plugins](https://antigravity.google/docs/cli-plugins) · [Antigravity CLI reference](https://antigravity.google/docs/cli-reference)
