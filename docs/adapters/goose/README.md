# Goose

Native target for Goose Agent Skills at user (`~`) and project (`.`) scopes, plus user-global MCP extension wiring. See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared MCP/external-pack rules.

## Outputs

- **Skills & explicit commands** (`disable-model-invocation: true`): `~/.agents/skills/<name>/SKILL.md` (user), `.agents/skills/<name>/SKILL.md` (project)
- **MCP merge** (user scope only, YAML `extensions` with `type: stdio`): `~/.config/goose/config.yaml` on macOS/Linux, or `%APPDATA%\Block\goose\config\config.yaml` on Windows (resolved from the profile home; redirected `%APPDATA%` is not followed)

```yaml
extensions:
  grimoire: { name: grimoire, type: stdio, cmd: /Users/<you>/.local/bin/grimoire-server, args: [], enabled: true, timeout: 300 }
  synapse:  { name: synapse,  type: stdio, cmd: /Users/<you>/.local/bin/synapse-bridge,  args: [], enabled: true, timeout: 300 }
```

## Runtime notes

- On macOS and Linux, Goose resolves `config.yaml` under `$XDG_CONFIG_HOME/goose/` when `XDG_CONFIG_HOME` is set. Because the client environment is unknown at install time, `agent-surface` writes `~/.config/goose/config.yaml` and prints `GOOSE_XDG_CONFIG_HOME_SET` whenever `XDG_CONFIG_HOME` points elsewhere.
- `install` expands `~/` in launcher paths to `$HOME/.local/bin/...` in the written YAML (`build` previews keep `~/.local/bin/...`). Existing keys, comments, and other extensions are preserved.
- The Windows `AppData\Roaming\Block\goose\config\config.yaml` route is not natively qualified.

## Qualification & references

- Goose `1.34.1` (macOS, 2026-10-19): `goose info` confirmed `XDG_CONFIG_HOME` config resolution.
- [Goose Agent Skills](https://block.github.io/goose/docs/guides/context-engineering/using-skills/) · [Goose config files](https://goose-docs.ai/docs/guides/config-files)
