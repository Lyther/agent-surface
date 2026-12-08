# ops-swarm runtime launch shapes

Companion reference for `ops-swarm`. Pick the model and provider in [runtime-catalog.md](runtime-catalog.md), then verify the CLI binary, login, model access, and live `--help` before launching. Reuse current access evidence; keep full-autonomy qualification in `workflow-runtime` (Grimoire).

## One packet per launch

Give research, analysis, and critic packets read-only controls verified for the runtime; give each writer its own worktree (`$repo`) with the narrowest write autonomy needed. Prefer the driver's native subagent/agent-manager when it selects the required model, isolates work, and returns artifacts; launch a headless CLI when cross-family diversity or isolated capabilities are needed.

| Runtime | Read-only packet | Writing packet changes | Native fan-out |
|---|---|---|---|
| Kilo CLI | `kilo run --dir "$repo" --model "$model" --variant "$effort" --agent ask --format json "$packet"` | `--auto --agent code` instead of `--agent ask` | Task tool or `@agent-name` |
| Claude Code | `claude -p "$packet" --model "$model" --permission-mode plan --output-format json` | `--permission-mode acceptEdits` + explicit `--allowedTools` rules (e.g. `"Bash(npm test:*)"`) | Agent tool / agent teams |
| Codex | `codex exec -m "$model" -c "model_reasoning_effort=\"$effort\"" -C "$repo" -s read-only --ephemeral --json "$packet"` | `-s workspace-write` instead of `-s read-only` | Parent-spawned subagents |
| Grok Build | qualify read-only controls first (`--permission-mode plan` alone is unverified) | `grok --cwd "$repo" -m "$model" --reasoning-effort "$effort" --permission-mode dontAsk --allow "$rule" -p "$packet" --output-format json` (never `bypassPermissions`) | `.grok/agents` roles |
| Antigravity CLI | qualify read-only profile first | `agy --add-dir "$repo" --print "$packet"` (explicit output path needed for reach) | Plugin agents |
| Droid | `droid exec --cwd "$repo" -m "$model" -r "$effort" -o stream-json "$packet"` (read-only default) | `--auto low` (edits) or `--auto medium` (local build/git); never add `-w` beside `--cwd` | Task tool / `--mission` (requires `block` rules on push/deploy) |
| Cline | resolve binary and read live `--help` before use (incompatible CLI builds); low-budget Clinepass fallback | per live CLI `--help` | — |
| Kimi Code | check `[[permission.rules]]`; `--plan` cannot combine with `-p` | `kimi -m "$model" -p "$packet" --output-format stream-json` inside `$repo` | Check current runtime |
| DSH | qualify selected profile's permissions first | `dsh --profile headless "$packet"` | Check current runtime |

Rules that govern every launch:

- Start CLIs without a workspace flag (Claude Code, Kimi Code, DSH) inside `$repo`. Record the resolved model ID returned by the runtime in `probe_ref`.
- A worktree does not stop reads, network access, pushes, or deploys. Enforce boundaries with native runtime controls (`--disallowedTools`, `--deny`, `block` rules, `[[permission.rules]]`), never prompt wording alone. Run unqualified runtimes without push or deploy credentials.
- Untrusted targets (external repos, web pages, artifacts) can inject instructions or run repo scripts under verification commands (`npm test`): isolate those packets in a container or VM with scrubbed environment, no credentials, and restricted network.

## Context controls

Policy: cap context at ≤ 300K tokens (or model cap if smaller). Host configs already set general caps; pass a per-launch flag only to go lower or on runtimes lacking a general setting, and record the effective value. Never raise above 300K or add per-model maps where a general key exists.

| Runtime | General control |
|---|---|
| Claude Code | `autoCompactWindow` in settings (`CLAUDE_CODE_AUTO_COMPACT_WINDOW` env or `--autocompact <size>` overrides) |
| Codex | `model_context_window` in `config.toml` (compacts around 90%, clamped to model max) |
| Droid | `compactionTokenLimit` in settings (clamped to model max) |
| Grok Build | No general key: set `context_window` per `[model."<id>"]` (compacts at 80%) |

References: [Claude model config](https://code.claude.com/docs/en/model-config#context-window-and-auto-compaction), [Droid settings](https://docs.factory.com/droid-cli/settings#context-and-compaction), [Grok settings](https://docs.x.ai/build/settings/reference).

## Worker-led packets

Assign a worker lead only when the probe confirms fan-out, and name the exact mechanism in the prompt:

```text
Runtime: <runtime id from probe>.
Model: <model>; subagents: <model/tier per subtask>.
Fan-out: <Task tool | custom droids | Agent tool | @agent-name | parent subagents>.
Write scope: <worktree path and files>, or read-only.
Forbidden: <push, deploy, prod access, anything outside packet>.

Worker lead for packet <packet_id>: spawn independent subagents sized to the packet's subtasks, isolate write surfaces, verify evidence, and return changed files, evidence refs, blockers, residual risk, and actual models run.
```

## Host notes

- **Kilo**: in VS Code driver sessions use `agent_manager_models` + `agent_manager` (never shell out to `kilo`). Confirm `share` is `disabled` before launching; abort packet on config validation failure (`probe_result=failed`).
- **Droid**: Task tool / custom droids / `--mission` require `--auto high`, which also permits push/deploy. Add `block` rules and verify via `droid rules check --command 'git push'` inside `$repo`; otherwise keep Droid single-agent. Treat `--mission` validators as internal evidence, not the swarm verifier.
- **Claude Code / Codex / Antigravity CLI**: Claude Code uses Agent tool/teams (dynamic workflows only for large repeatable fan-out); Codex spawns subagents from parent or single-role `codex exec`; Antigravity CLI loads its staged plugin via `agy plugin install`.

## Provider adapter record

When `--state` or formal audit logging is requested, record probed providers (selected, failed, or skipped):

```json
{
  "provider": "name",
  "model": "name-or-id",
  "role": "worker|critic|judge|synthesizer",
  "capabilities": ["tools", "web", "long-context"],
  "privacy": "local|private|external",
  "launch_shape": "native_subagent|native_agent_manager|headless_cli|api|other",
  "observed_latency": "fast|medium|slow|unknown",
  "probe_command": "redacted command or null",
  "probe_result": "ok|failed|skipped",
  "failure_notes": []
}
```
