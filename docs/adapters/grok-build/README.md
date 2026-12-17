# Grok Build

Native target for Grok Build at user (`~`) and project (`.`) scopes. See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

- **Skills & explicit commands** (`disable-model-invocation: true`): `~/.grok/skills/<name>/SKILL.md` (user), `.grok/skills/<name>/SKILL.md` (project)
- **Subagents** (6 roles): `~/.grok/agents/<name>.md` (user), `.grok/agents/<name>.md` (project)
- **Rules**: `~/.grok/AGENTS.md` (user, global scope), `AGENTS.md` (project)
- **MCP merge**: `~/.grok/config.toml` (user), `.grok/config.toml` (project). Merges only `[mcp_servers.*]` tables; `ui.permission_mode` and all unrelated TOML keys remain user-owned.

## Runtime notes

- Project `AGENTS.md`, skills, MCP servers, and hooks load only after the folder is trusted (`grok --trust`, `/hooks-trust`, or `~/.grok/trusted_folders.toml`); user `~/.grok/AGENTS.md` loads globally without folder trust.
- Generated agents carry only `name`, `description`, and prompt body. On `grok >= 1.0.46`, omitting `tools`, `capabilityMode`, `mcpInheritance`, `model`, and `permissionMode` lets each subagent inherit session tools, all MCP servers, the parent model, and session permissions.
- Grok also loads `.claude/agents` unconditionally: within one directory `.grok/agents` takes precedence, but a project or deeper `.claude/agents` copy shadows a user-scope `~/.grok/agents` file. Grok's built-in `reviewer` role adds high reasoning effort to any agent named `reviewer`.
- Enforcement of `disable-model-invocation: true` remains unproven.

## Qualification & references

- `grok` `1.0.44` (2026-09-30 and 2026-10-08): `grok inspect --json` listed all six agents from `.grok/agents` in clean projects and beside `.claude/agents`, while `spawn_subagent` lacked a type parameter and delegated only to `general-purpose`.
- `grok` `1.0.46` and `1.0.62`: `grok inspect --json` confirmed the project trust gate and global `~/.grok/AGENTS.md` loading; `1.0.46` added typed `spawn_subagent` for all six generated roles and parent-model inheritance.
- Docs: [Grok Build skills](https://docs.x.ai/build/features/skills-plugins-marketplaces) · [Modes and config](https://docs.x.ai/build/modes-and-commands) · [Subagents](https://docs.x.ai/build/features/subagents)
- Source: [Agent definition fields](https://github.com/xai-org/grok-build/blob/2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8/crates/codegen/xai-grok-agent/src/config.rs) · [Agent discovery](https://github.com/xai-org/grok-build/blob/2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8/crates/codegen/xai-grok-agent/src/discovery.rs)
