# Kiro adapter

One Kiro target covers Kiro IDE 1.x and Kiro CLI package 2.x on its V3 agent engine ("CLI 3.0", selected with `--v3` or `--agent-engine v3`), because they share the current `.kiro` formats. The CLI's V1 and V2 engines and Kiro Web and Mobile are not targeted. It generates native Agent Skills (both canonical skills and explicit-only manual workflows with `disable-model-invocation: true`), steering (`inclusion: always` for the 8 always-on rules), Markdown custom agents, capability permissions, first-party MCP wiring, and reviewed external skills.

Always-on source rules map to `.kiro/steering/agent-surface-*.md` (`inclusion: always`), while explicit-only manual workflows render as Agent Skill directories under `~/.kiro/skills/<name>/SKILL.md` (project: `.kiro/skills/<name>/SKILL.md`) with `disable-model-invocation: true`. Generated custom agents list their skills as `skill://` resources and no steering. Before every model call, Kiro CLI 2.32.0's V3 engine runs the same steering step for every agent, custom ones included. That step adds the `always` files, any user-authored `fileMatch` files once a matching file is in play, and user-authored manual files once invoked. A `file://` resource adds every file it matches, whatever its inclusion. Kiro's [custom agents](https://kiro.dev/docs/custom-agents/configuration-reference/) reference, which covers IDE 1.0 and CLI V3, likewise says custom agents inherit the default steering. Its [steering page](https://kiro.dev/docs/steering/), however, says custom-agent steering is not included automatically and shows `file://.kiro/steering/**/*.md` resources; the same page says V1/V2 load only `always` files automatically. The IDE is not runtime-tested here. The reference documents a `chat.disableInheritingDefaultResources` setting that withholds the inheritance, but the V3 engine does not read it. Every custom agent lists the `*` tool wildcard and an allow-all capability rule, because the reference does not say what an omitted `tools` grants; Kiro also checks a delegated agent's calls against the parent session's policy, and the stricter result wins.

On macOS arm64 (pre-unification check against `--category development`), Kiro CLI 2.32.0's V3 engine over `kiro-cli acp --agent-engine v3` listed its skills, six custom agents (as modes and delegate commands), and steering files; manual workflows now render into `.kiro/skills/` rather than `manual` steering files.

Project agents and skills shadow same-named user ones. The MCP server in that install's `mcp.json` connected. The engine's pre-turn context report lists the session's `always` files for any agent, plus that agent's matched `file://` resources. With the old resources, switching to `boss` added all 14 files per scope, the `always` ones a second time, at about five times the tokens. Without them, it added nothing beyond the `always` files. What a model turn receives was read from the engine source, not observed: the sessions were driven with `initialize`, `session/new` and `session/set_mode`, with no login and no prompt. `kiro-cli agent list` and `mcp list` refuse to run without a login.

Installs write no `~/.kiro/settings/permissions.yaml`; permission rules stay the user's. Headless acceptance selects the V3 engine: `kiro-cli chat --v3 --no-interactive --trust-all-tools`; immutable Kiro restrictions still apply. MCP lives at `.kiro/settings/mcp.json` in the selected user or project root.

References:

- [Skills](https://kiro.dev/docs/cli/skills/)
- [Steering](https://kiro.dev/docs/steering/)
- [CLI 3.0](https://kiro.dev/docs/cli/v3/)
- [Custom agents](https://kiro.dev/docs/custom-agents/configuration-reference/)
- [Permissions](https://kiro.dev/docs/cli/chat/permissions/)
- [Headless mode](https://kiro.dev/docs/cli/headless/)
