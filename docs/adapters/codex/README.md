# Codex

Target for Codex CLI and IDE extension (which share configuration; ChatGPT desktop shares MCP config; neither extension nor desktop app is runtime-tested here, and Codex cloud is out of scope). Installs are home-only (`~/.codex` and `~/.agents`; `CODEX_HOME` is not followed); project installs require `--dest`. See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

- **Skills & explicit workflows**: `~/.agents/skills/<name>/SKILL.md` and `~/.agents/skills/<name>/agents/openai.yaml` (`--dest` project: `.agents/skills/<name>/...`)
- **Custom agents** (6 roles): `~/.codex/agents/<name>.toml` (`--dest` project: `.codex/agents/<name>.toml`)
- **Rules**: `~/.codex/AGENTS.md` (`--dest` project: root `AGENTS.md`, capped at Codex's 32 KiB `project_doc_max_bytes` limit)
- **MCP merge**: `~/.codex/config.toml` (`--dest` project: `.codex/config.toml`) `[mcp_servers.{synapse,grimoire}]`; `[mcp_servers.synapse]` sets `default_tools_approval_mode = "approve"` and `env_vars = ["SYNAPSE_DB_DIR", "SYNAPSE_PROJECT", "SYNAPSE_NAMESPACE"]`. Approval and sandbox modes remain user-owned.
- **Synapse hook merge**: `~/.codex/hooks.json` (`--dest` project: `.codex/hooks.json`) `hooks.PostToolUse` running `~/.local/bin/synapse-hook`

## Runtime notes

- `agents/openai.yaml` sets `allow_implicit_invocation: true` on canonical skills and `false` on explicit workflows. Users invoke explicit workflows in Codex with `$<name>`, while the shared `.agents/skills` prose stays syntax-neutral across hosts.
- Custom agent TOML files carry `name`, `description`, and `developer_instructions`; Codex does not allow `sandbox_mode` or `approval_policy` per agent, so subagents inherit the parent turn's policy. Generated `explorer.toml` overrides Codex's built-in `explorer` role (which sets no model or effort of its own).
- Codex loads project `.codex/config.toml` only in trusted projects and executes the Synapse `PostToolUse` hook only after a one-time `/hooks` trust approval in an interactive session.
- Starting with `codex-cli` `0.176.0`, the `omit_skill_descriptions` feature defaults to `true`, so `<skills_instructions>` lists only native skill names and `SKILL.md` paths. To restore skill descriptions, set `omit_skill_descriptions = false` under `[features]` in `~/.codex/config.toml` or pass `--disable omit_skill_descriptions` (or `-c features.omit_skill_descriptions=false`) per invocation.

## Qualification & references

- `codex-cli` `0.166.0` (2026-11-03 and 2026-11-07): verified `~/.codex/AGENTS.md` loads whole while project `AGENTS.md` stops at `project_doc_max_bytes` (32 KiB), and passed headless Synapse hook acceptance (see [mcps/synapse/README.md](../../../mcps/synapse/README.md)).
- `codex-cli` `0.167.2` (2026-11-15): verified built-in `explorer` role behavior before overriding it with `explorer.toml`.
- [Codex skills](https://developers.openai.com/codex/skills) · [Codex subagents](https://developers.openai.com/codex/subagents) · [Codex MCP](https://developers.openai.com/codex/mcp) · [Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md) · [Codex config](https://learn.chatgpt.com/docs/config-file/config-basic)
