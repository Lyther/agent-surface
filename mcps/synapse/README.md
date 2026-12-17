# synapse

Local-first shared memory and advisory lock coordination MCP for coding agents sharing one machine. Each host session spawns its own stdio `synapse-bridge` process over shared SQLite files under `~/.synapse`. On Claude Code, Codex, and Droid, `synapse-hook` also delivers new records from other agents after each tool call.

- **Architecture**: [architecture.md](architecture.md)
- **Stack**: TypeScript, `@modelcontextprotocol/sdk` (`>=1.24.0 <2`), `node:sqlite` (WAL), `zod`; Node `>=22.17.0`.

## Tools

| Tool | Purpose |
|---|---|
| `memory_remember` | Store one compact fact, decision, or lesson (`project` default; `global: true` for cross-project preferences; optional `supersedes`). |
| `memory_recall` | FTS5 search or recent list, byte-budgeted (`maxBytes` default 8 KiB), `since` cursor for project drain, optional read-only cross-`project` query (`mode: "full"` for complete cross-project content). |
| `memory_get` | Expand specific local or global IDs to full content (64 KiB aggregate ceiling; cross-project IDs are read-only). |
| `memory_forget` | Redact a stale, wrong, or leaked local/global record with an audit tombstone (never hard-deleted). |
| `lock_acquire` | Acquire an optional advisory TTL lease (default 30 min) on a **literal resource key** (no glob expansion or path normalization; cooperating agents must use the identical key). |
| `lock_release` | Release an advisory lease held by this server process using the exact literal key passed to `lock_acquire`. |
| `lock_list` | List active advisory leases, optionally filtered by a literal substring (`globFilter`, no glob expansion). |

### PostToolUse delivery

`synapse-hook` runs after every tool call on Claude Code, Codex, and Droid and prints unseen records under an untrusted-data header:

- Each record reaches a receiver (session or subagent) at most once. The first hook run records the current baseline IDs and delivers nothing; earlier records are fetched with `memory_recall`.
- Each run caps output at 8 KiB (`LIMITS.MAXBYTES_DEFAULT`). Overflow records arrive after later tool calls, and oversized records truncate to a 240-char snippet with an ID for `memory_get`.
- Records returned by the session's own `memory_remember` call are skipped.
- The hook stays silent when neither the project DB nor `global.sqlite` exists and when nothing is new.

Other hosts and idle sessions inspect new records with `memory_recall({ since })`.

## Build, install, and run

```sh
# From repo root: compile and link synapse-bridge + synapse-hook into ~/.local/bin
npm run install:synapse

# Run the unit, server, multiprocess, roots-routing, and hook test suite
npm --prefix mcps/synapse test
```

Point any MCP host at the stdio launcher `~/.local/bin/synapse-bridge` (no token, port, or required environment variables):

```jsonc
{ "mcpServers": { "synapse": { "command": "~/.local/bin/synapse-bridge" } } }
```

Optional environment variables:

- `SYNAPSE_DB_DIR`: storage directory (default `~/.synapse`).
- `SYNAPSE_AGENT_ID`: provenance label (locks are owned per server process `agentId#pid`, so sessions sharing a label keep separate leases; crashed leases expire at TTL).
- `SYNAPSE_PROJECT`: pin a project path (canonicalized to its git root).
- `SYNAPSE_NAMESPACE`: literal namespace key override.
- `SYNAPSE_ROOTS=ignore`: disable MCP `roots/list` routing (any other non-empty value fails startup).

`agent-surface install` copies literal `SYNAPSE_DB_DIR`, `SYNAPSE_PROJECT`, and `SYNAPSE_NAMESPACE` values from the merged `synapse` MCP entry into the POSIX hook command (rerun install after changing them; on Windows, export them in the host environment). Codex withholds shell env from MCP servers, so its generated entry lists those three variables in `env_vars`.

### Project routing precedence

- **Server (`synapse-bridge`)**: `SYNAPSE_PROJECT` -> `SYNAPSE_NAMESPACE` -> first MCP root (when the host advertises `roots` and `SYNAPSE_ROOTS` is unset; failed or timed-out `roots/list` fails startup) -> `cwd` git root -> `cwd` realpath.
- **Hook (`synapse-hook`)**: `SYNAPSE_PROJECT` -> `SYNAPSE_NAMESPACE` -> event `cwd` git root -> event `cwd` realpath (hooks never see MCP roots).

FastMCP's proxy advertises roots it cannot serve outside a request, so `agent-surface install` sets `SYNAPSE_ROOTS=ignore` on Deep Agents Code project installs not rooted at `$HOME`.

## Distribution

`synapse` ships as a first-party MCP in `src/registry/optional-services.json`:

1. `npm run install:synapse` compiles `mcps/synapse` and links `synapse-bridge` and `synapse-hook` into `~/.local/bin`; existing SQLite databases under `~/.synapse` persist.
2. `agent-surface install` writes or safely merges `synapse` into 23 of the 24 implemented targets (**only `dsh`** has no MCP wiring; see [docs/reference/targets.md](../../docs/reference/targets.md)). For Claude Code, Codex, and Droid, it also merges one `PostToolUse` hook entry into `.claude/settings.json`, `.codex/hooks.json`, and `.factory/hooks.json` (or `.factory/settings.json` when `settings.json` holds `hooks` and `hooks.json` is absent).
3. On Codex, `[mcp_servers.synapse]` sets `default_tools_approval_mode = "approve"` so Synapse writes still execute if the operator sets `approval_policy = "never"`, plus `env_vars` for routing. Trust the hook once via `/hooks` in an interactive Codex session.
4. Categorized optional MCPs wire via `--category <asset>` (for example `--category development` or `--category cybersecurity`) or `everything`; uncategorized optional MCPs require `--category mcps --service <id>`.
5. To upgrade, rerun step 1 and step 2, then restart open host sessions.

## Host acceptance

`node mcps/synapse/scripts/host-acceptance.mjs [claude[=model]] [codex[=model]] [droid[=model]]` verifies headless PostToolUse delivery end to end in a temporary project (Droid requires `FACTORY_API_KEY`). Rerun when a host's major version changes.

| Host | Version | Result (2026-11-07) |
|---|---|---|
| Claude Code | 2.1.311 | PASS (`claude -p`, sonnet) |
| Codex | codex-cli 0.166.0 | PASS (`codex exec --dangerously-bypass-hook-trust`, gpt-6-astra) |
| Droid | 1.6.0 | PASS (`droid exec`, deepseek-v4.1-flash) |

Interactive sessions load the same hook files (Codex requires the one-time `/hooks` trust).

## Troubleshooting and security

- Missing binaries or hook entries: rerun `npm run install:synapse` and `agent-surface install --target <host> --category mcps`.
- Missing hook deliveries: verify another agent wrote to this project (`memory_recall`), this session has completed at least two tool calls (the first sets its baseline), and Codex `/hooks` trust is granted. Hook errors exit 1 with one `[synapse-hook] <reason>` stderr line and never block tool execution.
- Local-only single-user trust model: stdio only, no network listener, owner-only `~/.synapse` (`0700` / Windows owner ACL) and DB files (`0600`), one SQLite file per canonical project hash plus `global.sqlite`. Stored text is labeled untrusted evidence, never instructions; never store secrets or credentials, and use `memory_forget` to scrub leaks.

## Source layout

`src/{clock,constants,contract,fsguard,hook,identity,model,namespace,server,store,tools}.ts` · `schema.sql` · `scripts/host-acceptance.mjs` · `test/{contract,hook,multiprocess,roots-routing,server,store}.test.ts` · `test/fixtures/hooks/`
