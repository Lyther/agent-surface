# Synapse Architecture (`v0.5.0`)

Synapse is a local-first shared memory and advisory lock MCP server. Each host session spawns its own stdio `synapse-bridge` process opening shared SQLite files under `~/.synapse` in WAL mode (`busy_timeout=5000`); SQLite serializes concurrent writers across processes with no daemon, network listener, or token files.

On Claude Code, Codex, and Droid, `synapse-hook` runs after each tool call to deliver records written by other agents as `additionalContext`. Other hosts and idle sessions read new records via `memory_recall({ since })`.

## System context

```text
host session (any MCP host)
  |-- stdio -----------------> synapse-bridge   one process per session; serves 7 tools
  `-- PostToolUse hook ------> synapse-hook     Claude Code, Codex, Droid only; exits per call
                                    |
                                    v
    ~/.synapse/<project-hash>.sqlite   ~/.synapse/global.sqlite   (WAL; SQLite serializes writers)
```

Trust boundary: one local user and cooperating agents. Nothing listens on the network. Stored records are untrusted data, labeled as evidence in both tool responses and hook output.

## Source tree and dependencies

```text
mcps/synapse/
  src/
    constants.ts   Runtime limits, utf8Bytes, domain errors. Pure Node (zero third-party imports).
    contract.ts    Zod tool input schemas, DTOs, TOOL_DESCRIPTIONS, SERVER_INSTRUCTIONS, IStore.
    model.ts       Row types, mappers, SCHEMA_SQL, external-id codec (project/global/cross-project).
    namespace.ts   Project key canonicalization (git root / realpath) and SHA-256 DB path hashing.
    fsguard.ts     Owner-only ~/.synapse directory permissions (0700 on POSIX, owner ACL on Windows).
    identity.ts    Agent ID derivation (SYNAPSE_AGENT_ID -> MCP client name -> agent-<pid>).
    clock.ts       Clock seam for deterministic tests.
    store.ts       Only SQLite layer: WAL open, FTS5 recall, locks, forget scrub, cross-project read, claimUnseen.
    tools.ts       7 tool specs (JSON Schema + annotations) and validated dispatcher.
    server.ts      Stdio MCP server (bin: synapse-bridge); resolves project routing on initialize.
    hook.ts        PostToolUse runner (bin: synapse-hook); reads host event JSON and claims unseen rows.
  schema.sql       Canonical DDL mirror of model.ts SCHEMA_SQL.
  install.mjs      Atomic build swap + ~/.local/bin shim linking for synapse-bridge and synapse-hook.
  scripts/host-acceptance.mjs   End-to-end headless PostToolUse delivery check per hook host.
  test/            contract, store, server, roots-routing, multiprocess, hook tests + scrubbed host payloads.

agent-surface integration:
  src/compiler/synapse-hook.mjs       Idempotent PostToolUse JSONC merge and Droid file-selection rule.
  src/compiler/install.mjs            Invokes synapse-hook planning wherever Synapse MCP is wired or pruned.
  src/compiler/targets.mjs            Per-target MCP routes; Codex synapse overrides; Deep Agents SYNAPSE_ROOTS=ignore.
  src/registry/optional-services.json First-party MCP contract, launcher prerequisites, and wiring notes.
```

Dependency direction stays strictly acyclic:

- **Server path**: `server -> tools, store, contract, identity, namespace, clock`; `tools -> contract, constants`; `store -> model, constants, namespace, fsguard`; `model -> constants`; `contract -> constants` (+ `zod`).
- **Hook path**: `hook -> clock, constants, namespace, store`. `synapse-hook` has **no runtime `zod` or `@modelcontextprotocol/sdk` import** (`store.ts` and `model.ts` use type-only imports from `contract.ts` and read runtime limits from `constants.ts`).
- `store.ts` owns all SQLite calls; `hook.ts` builds no SQL. Nothing imports `server.ts` or `hook.ts`.

## Runtime and tool contract

### `synapse-bridge` (stdio MCP server)

`synapse-bridge` resolves project routing once after MCP `initialize`, lazily opens DB files on first tool call, and exits cleanly when stdin closes. Locks are owned per server process (`agentId#pid`), so multiple sessions sharing one host label keep separate leases.

- **Server routing precedence** (`src/server.ts`): `SYNAPSE_PROJECT` (canonicalized to git root/realpath) -> `SYNAPSE_NAMESPACE` (literal key) -> first MCP root (when the host advertises `roots` and `SYNAPSE_ROOTS` is unset; failed or timed-out `roots/list` fails startup) -> `cwd` git root -> `cwd` realpath.
- Setting `SYNAPSE_ROOTS=ignore` skips `roots/list`; any other non-empty value fails startup.
- Every tool returns both typed `structuredContent` and a JSON mirror in `content[0].text`. Store errors return tool-level `isError: true` with `{ code, message }` (`INVALID_INPUT`, `NOT_FOUND`, `PAYLOAD_TOO_LARGE`, `INTERNAL`) so callers can retry or recover.

| Tool | `readOnlyHint` | `destructiveHint` | Behavior |
|---|---|---|---|
| `memory_remember` | `false` | `false` | Append live record (`project` default, `global: true` for cross-project, optional `supersedes`). |
| `memory_recall` | `true` | `false` | FTS5 search or recent list, byte-budgeted (default 8 KiB), `since` drain, optional read-only `project`. |
| `memory_get` | `true` | `false` | Expand local or global IDs up to 64 KiB aggregate content (`PAYLOAD_TOO_LARGE` above cap). |
| `memory_forget` | `false` | `true` | Drop from FTS5 and overwrite content with `[REDACTED: <reason>]` audit tombstone. |
| `lock_acquire` | `false` | `false` | Acquire TTL lease (default 30 min) on an exact literal resource key (no glob expansion). |
| `lock_release` | `false` | `false` | Release lease owned by this server process for the exact literal key. |
| `lock_list` | `true` | `false` | List unexpired leases, optionally filtered by a literal substring (`globFilter`). |

### `synapse-hook` (PostToolUse runner)

`synapse-hook` reads host PostToolUse event JSON from stdin, resolves routing (`SYNAPSE_PROJECT` -> `SYNAPSE_NAMESPACE` -> event `cwd` git root -> event `cwd` realpath), claims unseen rows, prints `{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"..."}}` or nothing, and exits 0.

- Internal errors write one `[synapse-hook] <reason>` line to stderr and exit 1 (never exit 2, which hosts treat as a blocking signal).
- Receiver identity is `session_id`, plus `:<agent_id>` when present (isolating Claude Code subagents; Droid subagents carry distinct `session_id` values).
- Own-write filtering recognizes `mcp__synapse__memory_remember` (Claude Code, Codex) and `synapse___memory_remember` (Droid) across each host's `tool_response` shape.

## Data model and hook cursors

Physical DDL lives in [schema.sql](schema.sql) and applies identically to `<project-hash>.sqlite` and `global.sqlite` (WAL mode, `synchronous=NORMAL`, `foreign_keys=ON`, mode `0600`).

- **`memory` + `memory_fts`**: append-only records (`live | superseded | redacted`) with external-content FTS5 over `(content, tags)`. External IDs stay disjoint across stores: project rows use `rowid`, global rows add `1_000_000_000_000`, and read-only cross-project rows add `2_000_000_000_000`.
- **`memory_recall({ since })`**: drains project rows in ascending ID order so cursors never skip rows, while always rescanning low-churn global memory ([src/store.ts](src/store.ts#L193-L202)).
- **`locks`**: literal key (`glob` PK), `agent_id` (`agentId#pid`), `acquired_at`, `expires_at`. Each `lock_acquire` reaps expired rows inside `BEGIN IMMEDIATE` and stamps TTL after winning the write lock.
- **`hook_cursors`**: tracks `(receiver PK, project_after, global_after, own_ids, updated_at)`:
  - **Read-only fast path**: before opening RW handles, `claimUnseen` peeks read-only to check whether live rows exist past the receiver's cursors; idle hook calls take zero write locks.
  - **Global-only bootstrap and migration**: if no `<project-hash>.sqlite` exists yet while `global.sqlite` does, `hook_cursors` lives in `global.sqlite`. When `<project-hash>.sqlite` later appears, `claimUnseen` migrates the receiver under strict lock order (`project` then `global`), inheriting `global_after` and `own_ids` with `project_after = 0` so no initial project rows are skipped and no global rows are duplicated.
  - **At-most-once claim**: first run records current max IDs as baseline and delivers nothing. Later runs lock with `BEGIN IMMEDIATE`, merge unseen live project and global rows oldest-first up to 8 KiB (`LIMITS.MAXBYTES_DEFAULT`, truncating oversized records to 240-char snippets), skip own IDs (retaining unreached IDs in `own_ids`), advance both cursors, commit, and print.

## Host integration and distribution

`agent-surface install` wires `synapse-bridge` across 23 of 24 implemented targets (all except `dsh`) and merges one idempotent `PostToolUse` hook (`matcher: "*"`) for three hosts:

| Host | Hook file and key | Host-specific notes |
|---|---|---|
| Claude Code | `.claude/settings.json` -> `hooks.PostToolUse` | Reloaded automatically; previews output over 10,000 chars. |
| Codex | `.codex/hooks.json` -> `hooks.PostToolUse` | Previews output over 2,500 tokens; requires one-time `/hooks` trust. |
| Droid | `.factory/hooks.json` -> `PostToolUse` (or `.factory/settings.json` -> `hooks.PostToolUse`) | Uses `settings.json` when it defines `hooks` and `hooks.json` is absent so existing hooks stay active. |

`agent-surface` writes no approval, sandbox, or permission mode for any host. On Codex, `[mcp_servers.synapse]` sets `default_tools_approval_mode = "approve"` so Synapse writes still execute if the operator chooses `approval_policy = "never"`, and lists `SYNAPSE_DB_DIR`, `SYNAPSE_PROJECT`, and `SYNAPSE_NAMESPACE` in `env_vars` so shell routing reaches the MCP server as it reaches the hook. `agent-surface` never writes Codex's trust store or sets `--dangerously-bypass-hook-trust` for normal use.

## Fitness gates

- **Host acceptance**: `node mcps/synapse/scripts/host-acceptance.mjs [claude] [codex] [droid]` verifies live PostToolUse marker delivery, cursor advancement, and silence on the follow-up run (passed 2026-11-07 on Claude Code 2.1.311, Codex 0.166.0, and Droid 1.6.0).
- **Concurrent hook delivery**: `test/hook.test.ts` runs six concurrent hook processes for one receiver and verifies at-most-once delivery across scrubbed payloads from all three hosts.
- **Multiprocess durability**: `test/multiprocess.test.ts` runs four real server processes concurrently, SIGKILLs one mid-write, and verifies zero lost acknowledged rows, FTS parity, lock exclusivity, and post-lock TTL timing.
- **Idle hook cost**: `claimUnseen` returns without opening SQLite when neither store exists and takes zero write locks when nothing is new.

## Risks and open revisit triggers

- **Host hook contract drift**: Cursor and Copilot have shipped versions that dropped hook `additionalContext`; rerun `host-acceptance.mjs` whenever Claude Code, Codex, or Droid ships a major version.
- **Codex subagent receiver identity**: observed Codex subagents ran no PostToolUse hooks; if a future Codex release fires hooks for subagents without an `agent_id` field, they would share the parent cursor. Revisit when payloads change.
- **Parallel self-echo**: concurrent tool calls in one session can race a sibling hook before the `memory_remember` hook skips its ID, echoing one redundant line. Revisit if agents act on echoed records.
- **Idle wake**: the hook does not wake idle sessions; consider Claude Code `asyncRewake` only if a workflow requires unprompted wakeups.
- **Additional hosts**: consider native extension adapters for Pi and OpenCode if live cross-agent delivery is needed there, or a tool-result fallback if polling via `memory_recall({ since })` proves insufficient.
- **Deferred features**: lock-event delivery (revisit if agents miss lock releases in practice) and private per-agent memory visibility remain out of scope.
