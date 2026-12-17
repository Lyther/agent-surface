# REA MCP

[Reverse Engineer Anything](https://github.com/morluto/rea) provides JavaScript and Electron analysis along with adapters for native-analysis tools. It is an explicit opt-in MCP service named `rea`, outside the general, development, and cybersecurity profiles. `agent-surface` registers `rea mcp` only; it leaves REA installation, upstream providers, and REA's bundled skill unmanaged.

## Install the reviewed source

The `external/rea` submodule pins commit [`5fde39454e5457448c87b107c0fc034d1674a74b`](https://github.com/morluto/rea/tree/5fde39454e5457448c87b107c0fc034d1674a74b), matching `src/registry/optional-services.json`. Do not substitute npm release `rea-agents@6.8.0`: despite sharing the version number, it is older, lacks tool-family selection, and pulls affected runtime dependencies. Executable detection checks for the binary path only and does not verify an existing installation's revision.

Build this revision with **Node 24.22.1**. Its build scripts call `stripTypeScriptTypes({mode: "transform"})`, which Node 26 removed (upstream declares runtime support for Node `22.23.4+`, `24.22.1+`, and `26.12.1+`). Use that same Node 24 installation for the build commands below and for `agent-surface install`, whose runtime launcher supplies Node to the child process.

Linux also requires a procps-compatible `ps`. Run these commands on macOS or Linux from a checkout you intend to keep, because the symlink points into the submodule:

```sh
git submodule update --init -- external/rea
cd external/rea
npm ci --ignore-scripts
npm run build
npm prune --omit=dev --omit=optional --ignore-scripts
mkdir -p "$HOME/.local/bin"
ln -s "$PWD/scripts/rea.mjs" "$HOME/.local/bin/rea"
```

Pruning after the build drops development dependencies and optional native integrations (including Frida's affected dependency chain) while keeping platform compiler packages available during compilation. Rerun `npm ci --ignore-scripts` before rebuilding. Native backends, instrumentation, and browser or device features require their own upstream prerequisites; seeing a tool in the MCP catalog does not mean its backend is installed.

Keep host registration in `agent-surface`: avoid running `rea setup`, which edits the same host configs and copies REA's large skill into native skill directories. `agent-surface` distributes no REA skill or always-on instructions.

## Select the service

From the repository root, preview and install REA for your host (Codex shown):

```sh
node src/cli.mjs install --target codex --scope user --category mcps --service rea --dry-run
node src/cli.mjs install --target codex --scope user --category mcps --service rea --allow-scope-root
```

The installer checks `~/.local/bin/rea`, `~/.local/bin/rea.cmd`, and `PATH`, then writes the resolved launch path through its runtime launcher where required. A missing executable reports an unmet prerequisite and leaves REA unwired. Static analysis needs no model credential, and the generated command receives no credential file. Because a later general sync removes managed optional entries and `--category everything` excludes REA, reselect `--category mcps --service rea` after either sync.

The integration keeps upstream's full tool catalog. To narrow a session, supported source builds read `REA_MCP_TOOL_FAMILIES` from the host's REA environment; see [upstream configuration](https://github.com/morluto/rea/blob/5fde39454e5457448c87b107c0fc034d1674a74b/docs/getting-started/installation.md). Family selection and hot/cold catalog refresh remain off by default.

## Verify the installed route

With the reviewed `rea` executable on `PATH`, run:

```sh
AGENT_SURFACE_LIVE_REA=1 node tests/suites/live-rea.test.mjs
```

This opt-in suite creates disposable homes and host configs, compares JSON and TOML launch entries, starts the exact generated command with a minimal `PATH` from another working directory, and analyzes an Electron source fixture. It asserts two parsed JavaScript files, one exposed API, and a matched renderer/main IPC pair without executing the fixture, calling a model, downloading packages, or qualifying Ghidra, IDA, Hopper, Frida, or model-driven usage.

Verified on Linux with Node 24.22.1 at commit `5fde39454e5457448c87b107c0fc034d1674a74b`: MCP initialization, tool discovery, and all fixture assertions passed offline, and the pruned runtime dependency audit reported zero advisories. Native Windows/macOS execution and model-driven sessions remain unqualified.
