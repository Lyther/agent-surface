# REA MCP

[Reverse Engineer Anything](https://github.com/morluto/rea) adds JavaScript, Electron, and native-analysis adapters as an explicit opt-in MCP service (`rea`). `agent-surface` only registers `rea mcp`; it does not install REA, its upstream backends, or REA's bundled skill.

## Build the pinned source

`external/rea` pins commit [`5fde39454e5457448c87b107c0fc034d1674a74b`](https://github.com/morluto/rea/tree/5fde39454e5457448c87b107c0fc034d1674a74b), matching `src/registry/optional-services.json`. Do not install npm `rea-agents@6.8.0`: it is older, lacks tool-family filtering, and pulls vulnerable dependencies.

Build with **Node 24.22.1** (Node 26 removed `stripTypeScriptTypes({mode: "transform"})` used by its build scripts). Linux also requires procps `ps`. Run from a checkout you intend to keep, because `~/.local/bin/rea` symlinks into the submodule:

```sh
git submodule update --init -- external/rea
cd external/rea
npm ci --ignore-scripts
npm run build
npm prune --omit=dev --omit=optional --ignore-scripts
mkdir -p "$HOME/.local/bin"
ln -s "$PWD/scripts/rea.mjs" "$HOME/.local/bin/rea"
cd ../..
```

Pruning drops dev dependencies and optional native integrations (including Frida's dependency chain). Rerun `npm ci --ignore-scripts` before rebuilding. Avoid running `rea setup`, which edits the same host configs and installs REA's bundled skill.

## Enable and verify

From the repository root, preview and register REA on your host (Codex shown):

```sh
node src/cli.mjs install --target codex --scope user --category mcps --service rea --dry-run
node src/cli.mjs install --target codex --scope user --category mcps --service rea --allow-scope-root
```

Use the same Node 24 installation when running `install` so the runtime launcher passes it to REA. Static analysis needs no credentials. Because a baseline sync or `--category everything` does not include `rea`, reselect `--category mcps --service rea` after either sync. To restrict exposed tool families, set `REA_MCP_TOOL_FAMILIES` in the host's REA environment.

Verify the generated command against the offline Electron fixture:

```sh
AGENT_SURFACE_LIVE_REA=1 node tests/suites/live-rea.test.mjs
```
