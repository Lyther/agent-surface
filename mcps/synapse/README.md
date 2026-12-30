# synapse

Local-first shared memory and advisory lease MCP server (`v0.5.0`, Node `>= 22.17`, `node:sqlite`). Each host session spawns its own stdio `synapse-bridge` process over WAL SQLite files under `~/.synapse` (`<project-hash>.sqlite` and `global.sqlite`), with no daemon, network listener, or token files. On Claude Code, Codex, Droid, and OpenCode 2 (POSIX), `synapse-hook` also delivers unseen records from other agents after each tool call, and announces any that wait when the agent is about to stop.

## Build, install, and test

```sh
npm run install:synapse        # compile and link synapse-bridge + synapse-hook into ~/.local/bin
npm --prefix mcps/synapse test # unit, server, roots-routing, multiprocess, and hook suites
```

`agent-surface install` wires `~/.local/bin/synapse-bridge` in [supported MCP scopes](../../docs/targets.md) and registers `synapse-hook` for `PostToolUse` and `Stop` in Claude Code (`.claude/settings.json`), Codex (`.codex/hooks.json`, each entry requires one-time `/hooks` trust), and Droid (`.factory/hooks.json`, or the file that holds your own hooks for the event: a list in `hooks.json` replaces the one in `.factory/settings.json`). To verify live hook delivery after a host major upgrade, run `node mcps/synapse/scripts/host-acceptance.mjs [claude] [codex] [droid]`.

OpenCode 2 on POSIX uses a managed server plugin under `plugins/agent-surface-synapse/server.js`. It calls the same launcher after a completed tool call and at `experimental.idle`. OpenCode 1 skips that plugin.

## Tools

Every tool returns typed `structuredContent` plus a JSON mirror in `content[0].text`. Store errors return tool-level `isError: true` with `{ code, message }` (`INVALID_INPUT`, `NOT_FOUND`, `PAYLOAD_TOO_LARGE`, `INTERNAL`).

| Tool | Behavior |
|---|---|
| `memory_remember` | Append a fact, decision, or lesson (`project` default; `global: true` for cross-project; optional `supersedes`). |
| `memory_recall` | FTS5 search or recent list, byte-budgeted (`maxBytes` default 8 KiB), `since` cursor drain for project rows, optional read-only cross-`project` query. |
| `memory_get` | Expand local or global IDs to full content (64 KiB aggregate cap; cross-project IDs are read-only). |
| `memory_forget` | Drop from FTS5 and overwrite content with `[REDACTED: <reason>]` (never hard-deleted). |
| `lock_acquire` | Acquire an advisory TTL lease (default 30 min) on an exact literal resource key (no glob expansion or path normalization). |
| `lock_release` | Release an advisory lease owned by this server process (`agentId#pid`) for the exact literal key. |
| `lock_list` | List unexpired leases, optionally filtered by literal substring (`globFilter`). |

## Host hook (`synapse-hook`)

`synapse-hook` runs after every tool call (`PostToolUse`) and when the agent is about to stop (`Stop`). It reads the host event JSON on stdin, prints what other agents stored in this project since the receiver's last look (or nothing), and exits `0`. Errors print one `[synapse-hook] <reason>` line to stderr and exit `1` (never `2`, which would block the tool or the stop).

A receiver is one host session (`session_id`), or one Claude Code subagent (plus `:<agent_id>`). Its first run only sets where it starts; fetch earlier records with `memory_recall`. After that every project record reaches it at most once, except those its own `memory_remember` calls wrote. Where the host runs tool calls in parallel, as Droid does, the hook of another call can run first and deliver such a record once, as if another agent had written it. Global records are never pushed. `global.sqlite` keeps every receiver's position, and a run with nothing new takes no write lock. `synapse-hook` imports neither `zod` nor `@modelcontextprotocol/sdk`.

- **After a tool call** it adds the records as context, oldest first and up to 8 KiB, with long ones cut to 240-char snippets that keep the ID for `memory_get`. It counts what does not fit and names the `memory_recall({"since":<id>})` that lists it; those records are not pushed later.
- **Before a stop** it continues the turn once, with only the number of new records and the `memory_recall` that lists them. It quotes none of them, because Codex and Droid hand this text to the model as its next instruction. Records stored during the continued turn wait for the next tool call. Subagents get no notice before they stop.

Hosts without hook delivery poll with `memory_recall({ since })`.

## Environment and project routing

Optional environment variables:

- `SYNAPSE_DB_DIR`: storage directory (default `~/.synapse`).
- `SYNAPSE_AGENT_ID`: provenance label (locks are still scoped per server process `agentId#pid`).
- `SYNAPSE_PROJECT`: pin a project path (canonicalized to its git root).
- `SYNAPSE_NAMESPACE`: literal namespace override.
- `SYNAPSE_ROOTS=ignore`: skip MCP `roots/list` routing (any other non-empty value fails startup).

`synapse-bridge` resolves project routing in order: `SYNAPSE_PROJECT` -> `SYNAPSE_NAMESPACE` -> first MCP root (fails startup if `roots/list` errors or times out while `SYNAPSE_ROOTS` is unset) -> `cwd` git root -> `cwd` realpath. `synapse-hook` follows the same order without MCP roots (`SYNAPSE_PROJECT` -> `SYNAPSE_NAMESPACE` -> event `cwd` git root -> event `cwd` realpath).

`agent-surface install` copies literal `SYNAPSE_DB_DIR`, `SYNAPSE_PROJECT`, and `SYNAPSE_NAMESPACE` values from the merged MCP entry into POSIX hook commands (and into Codex `env_vars`). Deep Agents Code project installs set `SYNAPSE_ROOTS=ignore` because FastMCP advertises roots it cannot serve outside a request.

## Storage and security

Physical DDL lives in [schema.sql](schema.sql) (mirrored in `src/model.ts`). `~/.synapse` is mode `0700` (owner ACL on Windows) and DB files are `0600` in WAL mode (`busy_timeout=5000`, `synchronous=NORMAL`). External IDs stay disjoint across stores: project rows use `rowid`, global rows add `1_000_000_000_000`, and cross-project reads add `2_000_000_000_000`.

The trust boundary is one local user and cooperating agents. All stored text is labeled untrusted evidence, never instructions; never store secrets or credentials, and use `memory_forget` to scrub accidental leaks.
