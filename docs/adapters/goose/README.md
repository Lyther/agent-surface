# Goose Adapter

Generates native Agent Skills for both model-invocable skills and explicit-only manual commands (`disable-model-invocation: true`) in both user and project scope.

## Outputs

- `~/.agents/skills/<name>/SKILL.md` or `.agents/skills/<name>/SKILL.md` (with `disable-model-invocation: true` on explicit manual commands)
- reviewed external skill packs under the same native skill root

## Notes

- Earlier project installs wrote Goose recipes under `.goose/recipes/<command>.yaml` (or bare `recipes/`); both user and project installs now emit explicit-only directory skills instead.

## First-party MCP (generated)

Goose configures MCP as YAML `extensions` (`type: stdio`) in the user-global `config.yaml`: `~/.config/goose/config.yaml` on macOS and Linux and `Block\goose\config\config.yaml` in the roaming AppData directory on Windows (`%APPDATA%` by default), resolved from the profile home; a redirected `%APPDATA%` is not followed. On macOS and Linux, Goose reads `$XDG_CONFIG_HOME/goose/config.yaml` instead when `XDG_CONFIG_HOME` is set (observed with goose 1.34.1 `goose info` on macOS); agent-surface does not follow it, because the client's environment is not known at install time, and a plan made while `XDG_CONFIG_HOME` names another directory carries the `GOOSE_XDG_CONFIG_HOME_SET` notice. The Windows route is not natively qualified; Windows installs made before it merged into `~/.config/goose/config.yaml`, which Windows Goose never reads, and the next full install prunes its servers there. agent-surface generates and **non-destructively merges** Synapse + Grimoire there on a user-scope install (`install --target goose --scope user --category mcps --allow-scope-root`): existing keys, comments, and your other extensions are preserved; re-running is a no-op. External or secret-bearing MCPs remain opt-in. Missing first-party binaries are built and linked through the registry recipe before any config is written. The merged block looks like:

```yaml
extensions:
  grimoire:
    name: grimoire
    type: stdio
    cmd: ~/.local/bin/grimoire-server
    args: []
    enabled: true
    timeout: 300
  synapse:
    name: synapse
    type: stdio
    cmd: ~/.local/bin/synapse-bridge
    args: []
    enabled: true
    timeout: 300
```
