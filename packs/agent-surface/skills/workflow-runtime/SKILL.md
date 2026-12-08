---
name: workflow-runtime
description: "Use before assigning a CLI, extension, provider, or model to a role to prove skill discovery, full-autonomy tool execution, and task-shaped materialization."
---

## PHASE GATE - EVALUATE FIRST

Parse the invocation before applying any other section.

If `--phase inspect` is present, or the caller says `reference-only`, `do not execute`, or `do not call tools`:

1. Do not call any tool, including shell, file-read, MCP, search, or `echo`.
2. Do not inspect the runtime, repository, environment, credentials, or filesystem.
3. Return only the explanation or exact text the caller requested.
4. Stop. None of the execution, discovery, probe, result-schema, or verdict instructions below apply.

Every remaining section applies only to `discovery`, `materialization`, `mcp`, or `full`.

## Objective

Qualify a complete coding runtime when assigning a newly configured, unverified, or recently failing runtime/provider to a workflow role (reuse recent qualification evidence for known-working runtimes). A runtime is the resolved binary, provider, model, command or skill loader, tool protocol, working-directory behavior, filesystem reach, permission mode, output format, and authentication state; every layer must be reachable through the exact invocation orchestration will use.

## Input

```text
workflow-runtime
  --phase inspect|discovery|materialization|mcp|full
  --role boss|worker|reviewer|qa|judger|rescue
  --runtime <exact-candidate>
  --filescope <path...>
  --artifact <required-output-path>
  --time-budget <duration>
```

- `inspect` is the phase gate's no-execution mode: use it to inspect, explain, or prove this skill loaded without running a runtime probe. An explicit `inspect`, `reference-only`, `do not execute`, or `do not call tools` request always wins over the full-probe objective.
- Every other phase requires `--role` and `--runtime`; use explicit flags when provided, or infer unambiguous defaults (`--filescope`, `--artifact`, `--time-budget`) from the workspace rather than rejecting omitted optional flags. Ask only when a choice cannot be inferred safely.
- This is an auto-invocable Agent Skill on native skill hosts. Command-only hosts receive only the small manual-command set, so qualification must prove the skill carrier the selected host actually discovers. Use explicit invocation only when the probe tests invocation syntax.

## Execution Posture

- Select the host's full-access, bypass, YOLO, auto-approve, or equivalent mode explicitly, record the observed mode, and do not stop for routine per-operation approval.
- Full access is not role capability. A worker gets the host's unrestricted edit and shell capability; a reviewer, researcher, analyzer, adversary, or boss stays read-only because that is its role. The rendered agent/tool profile and filescope enforce the boundary, not approval dialogs; never give a read-only role write tools because the host runs with full access.
- For an authorized provider-backed probe, use only the selected provider's credential: import that one named variable from a git-ignored `.env` without printing it, and never run `cat`, `head`, `tail`, `sed`, `rg`, or another content-display command on the whole file. Never persist, log, or echo secret values.
- Remove inherited `NODE_TLS_REJECT_UNAUTHORIZED` from networked Node launches so the probe tests the runtime's normal TLS path.
- Do not mistake a proxy, wrapper, stale symlink, IDE login, or cached daemon for the binary and account the headless command actually uses.

## Driver and Recursion Gate

The runtime executing this skill is the driver; the `--runtime` value is the candidate.

- A driver-owned native subagent or agent-manager tool is not an external CLI candidate. Qualify it through its native tool call, resolved model, isolated session/worktree behavior, and materialized artifact; prefer this path when those controls suffice. Never shell-launch the driver's own executable.
- Before calling an external CLI candidate, resolve the driver and candidate families. If they are the same CLI family or resolve to the same executable, stop with `BLOCKED: external_driver_required` and name a different installed runtime or a parent process as the unblock path.
- Never launch a runtime from inside its own active headless session, daemon, extension host, or workflow: self-launch can recurse, reuse session state, collide on a hub port, inherit daemon-only environment, or grade the driver instead of the candidate. A self-probe transcript is invalid even when the nested command exits zero.

## Discovery Gate

Before a materialization probe:

1. Resolve the executable with `command -v` and resolve symlinks.
2. Read the live subcommand help; flags from another runtime or an older release are invalid evidence.
3. Verify authentication through the same CLI/provider path.
4. Verify the generated command, skill, workflow, recipe, agent, and MCP config at the path the runtime actually scans.
5. Invoke the generated surface through its native mechanism when one exists.

| Runtime | Generated surface | Discovery or explicit invocation |
|---|---|---|
| Codex | Agent Skill | model selection or `$<name>` |
| Claude Code | Agent Skill | model selection or the host skill picker |
| Cline | Agent Skill | model `use_skill` action |
| Kilo | Agent Skill | native skill tool |
| Kimi Code | Agent Skill | model selection or `/skill:<name>` |
| OpenCode | Agent Skill | native skill tool |
| Goose | Agent Skill | native Agent Skills loader |
| Antigravity CLI | plugin skill | plugin skill mechanism after `agy plugin validate` and `agy plugin enable` |

Generated files alone do not prove discovery. If a runtime can use the raw prompt but cannot discover or invoke its generated surface, mark the skill/workflow capability `UNREACHABLE`; never fall back to pasting the skill body, or count a command fallback as native Agent Skill discovery, and call the distribution successful.

## Materialization Probe

In a fresh scratch directory, require the runtime to (1) read one exact input file, (2) create one exact output file through its real tool path, (3) preserve the specified bytes, including the trailing newline, (4) read the output back, (5) run one harmless command that reports real state, (6) return an exact final token, and (7) exit cleanly.

Check the file independently with byte count and hex output; trust inspected world state over final narration. A tool transcript, `exit 0`, or `PROBE_OK` is insufficient when the file is missing, written in another working directory, or contains different bytes. Keep exact-token checks separate from world-state correctness unless downstream automation parses the token strictly. A `Reply OK only` exchange grades nothing.

For MCP qualification, require `tools/list` plus one harmless real tool call through the runtime; a config file, generated schema, connected badge, or direct server test alone does not prove host reachability.

Assign no long unattended work until progress, cancellation, timeout, and artifact liveness are proven.

## Full-Autonomy Starting Points

See [references/cli-recipes.md](references/cli-recipes.md) for host-specific non-interactive launch templates and flags (Codex, Claude Code, Cline, Kilo, OpenCode, Grok Build, Antigravity CLI, Factory Droid, Cursor Agent, DSH, Kimi Code, Goose, Pi, Poolside, OpenHands, Ollama). Re-read live `--help` before running any template.

## Result (Non-Inspect Phases)

```json
{
  "runtime": "exact runtime id",
  "provider": "provider id",
  "requested_model": "requested id or null",
  "resolved_model": "observed id or unknown",
  "role": "worker",
  "surface": {
    "kind": "skill|command|workflow|recipe|prompt-only",
    "path": "observed path",
    "invocation": "exact invocation",
    "reachable": true
  },
  "capabilities": {
    "read_repo": true,
    "run_commands": true,
    "write_exact_bytes": true,
    "read_back": true,
    "materialize_artifact": true,
    "mcp_list": true,
    "mcp_call": true,
    "structured_output": true
  },
  "permissions": {
    "mode": "observed full-access mode",
    "prompted": false,
    "role_restriction": "worker|read-only"
  },
  "output_shape": "text|json|jsonl|stream-json|mixed",
  "world_state_match": true,
  "final_contract_match": true,
  "exit_status": 0,
  "latency_ms": 0,
  "probe_refs": [],
  "caveats": [],
  "eligible": true
}
```

Any required capability set to false makes the runtime ineligible for that role. `prompt-only` cannot prove a generated skill/workflow claim. Unknown model identity degrades independence claims even when the runtime is operational.

## Verdict

- `ELIGIBLE`: the exact orchestration invocation, generated surface, full-autonomy mode, world state, and output contract passed.
- `PARTIAL`: real tool execution passed, but skill discovery, exact output, liveness, or MCP reachability failed.
- `UNREACHABLE`: the runtime cannot discover or invoke a claimed generated surface.
- `BLOCKED`: authentication, entitlement, missing binary, unsupported account, or a missing real dependency prevents the probe.

Never replace a blocked real runtime with a mock, fixture, fake provider, copied skill body, or direct MCP call and report it as passed.
