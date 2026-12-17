---
name: workflow-orchestrator
description: "Coordinate multi-step, reviewed, or formal orchestrated workflows with runtime preflight, bounded retries, liveness checks, and formal workflow.v3 ledger handoffs."
---

## Objective

Control execution shape without becoming the implementer, reviewer, or release judge. Default to one owner (`standard`); add roles only when risk, independent parallelism, or release proof requires them. Fetch role playbooks (`workflow-boss`, `workflow-worker`, `workflow-reviewer`, `workflow-judger`, `workflow-rescue`, `workflow-close`, `workflow-doctor`, `workflow-runtime`) from Grimoire (`grimoire_get` / `grimoire_search`, pack `agent-surface-specialists`).

## 1. Admission Control & Profile Routing

Pick the lightest profile justified by the task and repository evidence:

| Profile | Use for | Shape |
|---|---|---|
| `direct` | tiny, obvious, reversible edit with an obvious check | inspect -> edit -> focused check -> report |
| `standard` (default) | ordinary bounded implementation | one owner, the smallest in-scope change and its check (Standard in `rules/task.md`); no BOSS, ledger, or external reviewer |
| `reviewed` | security-sensitive changes, public/shared contracts, or high regression cost | one writer -> local verification -> one independent read-only `reviewer` subagent running `qa-review` (escalate if rework stops converging) |
| `orchestrated` | >=2 independent writable workstreams or a multi-round dependency graph that needs durable state; independent workstreams without that need use parallel worktrees (`rules/task.md`) | `workflow-boss` -> isolated worker sessions -> integration -> `workflow-reviewer` (`workflow.v3`) |
| `release` | readiness, deployment, artifact, or formal acceptance claims | freeze candidate -> `ship-artifact` -> `verify-readiness` (Grimoire `agent-surface-specialists`) |
| `audit` | read-only QA or analysis (`qa-review`, `qa-audit`, `qa-trace`, `/boot-report`) | findings & evidence only; no implementation without a new task decision |
| `parallel` | bounded read-only probes or isolated experiments (`dev-converge` in Grimoire or parallel worker packets) | independent packets; one owner synthesizes |
| `ship` | committing, tagging, deploying accepted changes (`/ship-commit`, `/ship-release`, or `ship-*` in Grimoire) | commit/release/deploy only |

- `direct` or `standard`: collapse immediately; never open `.agent-surface/workflows/` merely because this command was invoked.
- `reviewed`: handoff is the Git diff and check output; create no BOSS, judger, or rescue artifacts.
- Only `orchestrated` and `release` may create or rehydrate the formal `.agent-surface/workflows/` ledger.

## 2. Formal Workflow Ledger (`workflow.v3`)

Ledger files under `.agent-surface/workflows/` are project-local and gitignored:

```text
.agent-surface/workflows/current.json
.agent-surface/workflows/<run_id>/run.json
.agent-surface/workflows/<run_id>/events.ndjson
.agent-surface/workflows/<run_id>/rounds/round-<round_id>/
.agent-surface/workflows/<run_id>/{boss,worker,reviewer,judger,rescue,agents}.json
```

- One active formal run per project. Never pick a handoff by `mtime` or chat history.
- Task-state buckets (`active`, `accepted`, `rework`, `deferred`, `closed`) are mutually exclusive.
- Mutate ledger state only via `agent-surface` CLI (`node src/cli.mjs` inside the agent-surface source checkout):

```bash
agent-surface workflow init --run <run_id>
agent-surface workflow apply --role <role> --run <run_id> --artifact <path>
agent-surface workflow close --run <run_id> --state closed|quarantined|aborted
agent-surface workflow doctor --run <run_id>
```

If neither `agent-surface` on `PATH` nor `src/cli.mjs` is available, do not start a formal run and never hand-edit `run.json`, `events.ndjson`, or `current.json` (fall back to `reviewed`).

For `orchestrated` / `release` runs, spawn `workflow-boss` (sizing batches by coherence, isolation, and reviewability) only when >=2 writable tasks are genuinely independent/isolated or durable long-running/release state is required; otherwise downgrade to `reviewed`. Pair routed workers (`dev-feature`, `dev-fix`, `dev-refactor`, `dev-chore`, or `workflow-worker`) with `workflow-worker` (Grimoire) so `worker.json` and evidence refs advance cleanly.

## 3. Minimum Worker Contract

Give the writer of a bounded task:

```text
Objective:
Current behavior:
Expected behavior:
Must remain unchanged:
Filescope:
Acceptance checks:
```

## 4. Runtime Selection & Preflight

- Use the current runtime's native subagent or agent-manager tools first when they can select the required model, isolate the task, and materialize artifacts.
- Use an external headless runtime when native delegation lacks a required model or when provider-family diversity materially improves independent high-risk review (`workflow-runtime` in Grimoire).
- Qualify newly configured, unverified, or recently failing external runtimes with `workflow-runtime` (Grimoire); reuse existing qualification evidence for known-working runtimes.
- Inject only the credential the selected provider needs; never print secrets or unrelated repo content.

## 5. Liveness, Recovery & Termination

- Track per-run monitor budgets in `.agent-surface/workflows/<run_id>/agents.json` (`workflow.monitor.v2`), sizing `time_to_first_output_ms`, `no_progress_timeout_ms`, and `role_timeout_ms` to actual model latency and build/test duration rather than fixed short defaults.
- Real progress includes active tool/process execution as well as inspected files, materialized diffs/artifacts, or check results. On timeout: poll, interrupt if stalled, retry or switch to another healthy runtime on transient stalls, and escalate when stalls repeat for the same cause. Mark late superseded outputs `stale`.
- Parallel writers need separate worktrees and disjoint files, generated outputs, lockfiles, migrations, ports, databases, and fixtures. Reconcile worker outputs via one integration owner (`dev-converge` in Grimoire `agent-surface-specialists:dev-converge` when comparing competing patches).
- Run `workflow doctor` before each formal transition. Use `workflow-judger` when rework fails to converge or hits a disputed/high-risk impasse; use `workflow-rescue` only for concrete spec/context/runtime breakdowns; close runs cleanly with `workflow-close`.
- Stop only when the selected lightweight profile passed checks/review, `workflow-close` closed/aborted the formal run, a role set `requires_human: true`, an external prerequisite blocked acceptance, or quarantine triggered.

## Output

```text
Profile: standard|reviewed|orchestrated|release|audit|parallel|ship
State: developing|verifying|reviewing|acceptance|done|blocked|stalled
Owner: <role/runtime>
Materialized: <diff/artifact/check ref or none>
Elapsed: <wall time>
Next: <skill, command, action, or human decision>
```
