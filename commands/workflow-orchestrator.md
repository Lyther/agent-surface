---
name: workflow-orchestrator
phase: arbitrate
description: "Coordinate multi-step, reviewed, or formal orchestrated workflows with runtime preflight, bounded retries, liveness checks, and formal workflow.v3 ledger handoffs."
---

## Objective

Control execution shape without becoming the implementer, reviewer, or release judge. Default to one owner (`standard`); add roles only when risk, independent parallelism, or release proof requires them. Fetch role playbooks (`workflow-boss`, `workflow-worker`, `workflow-reviewer`, `workflow-judger`, `workflow-rescue`, `workflow-close`, `workflow-doctor`, `workflow-runtime`) from Grimoire (`grimoire_get` / `grimoire_search`, pack `agent-surface-specialists`).

## 1. Admission Control & Profile Routing

Pick the lightest profile justified by the task and repository evidence:

| Profile | Use for | Shape |
|---|---|---|
| `direct` | tiny, obvious, reversible edit with an obvious check | inspect -> edit -> focused check -> report |
| `standard` (default) | ordinary bounded implementation | one owner runs the direct loop (`rules/core.md`); no BOSS, ledger, or external reviewer |
| `reviewed` | security-sensitive changes, public/shared contracts, or high regression cost | one writer -> local verification -> one independent read-only `qa-review` (max 2 rework cycles) |
| `orchestrated` | >=2 independent writable workstreams or a multi-round dependency graph needing durable state | `workflow-boss` -> isolated worker sessions -> integration -> `workflow-reviewer` (`workflow.v3`) |
| `release` | readiness, deployment, artifact, or formal acceptance claims | freeze candidate -> `ship-artifact` -> `verify-prove` -> `/verify-readiness` |
| `audit` | read-only QA or analysis (`qa-review`, `qa-audit`, `qa-trace`, `ops-report`) | findings & evidence only; no implementation without a new task decision |
| `parallel` | bounded read-only probes or isolated experiments (`ops-swarm`, `/dev-converge`) | independent packets; one owner synthesizes |
| `ship` | committing, tagging, deploying accepted changes (`/ship-*`) | commit/release/deploy only |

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
- Mutate ledger state only via `agent-surface` CLI (`node scripts/agent-surface.mjs` inside the agent-surface source checkout):

```bash
agent-surface workflow init --run <run_id>
agent-surface workflow apply --role <role> --run <run_id> --artifact <path>
agent-surface workflow close --run <run_id> --state closed|quarantined|aborted
agent-surface workflow doctor --run <run_id>
```

If neither `agent-surface` on `PATH` nor `scripts/agent-surface.mjs` is available, do not start a formal run and never hand-edit `run.json`, `events.ndjson`, or `current.json` (fall back to `reviewed`).

For `orchestrated` / `release` runs, spawn `workflow-boss` (<=5 tasks per batch, normally <=3) only when >=2 writable tasks are genuinely independent/isolated or durable long-running/release state is required; otherwise downgrade to `reviewed`. Pair routed workers (`dev-feature`, `dev-fix`, or `workflow-worker`) with `workflow-worker` (Grimoire) so `worker.json` and evidence refs advance cleanly.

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
- Use an external headless runtime when native delegation lacks a required model or when provider-family diversity materially improves independent high-risk review (`ops-swarm/references/runtime-catalog.md`).
- Before assigning any external/headless runtime, qualify it with `workflow-runtime` (Grimoire): real repo read, symbol lookup, harmless command, scratch write (for writers), artifact materialization, and model/identity verification.
- Inject only the credential the selected provider needs; never print secrets or unrelated repo content.

## 5. Liveness, Recovery & Termination

- Track per-run monitor budgets in `.agent-surface/workflows/<run_id>/agents.json` (`workflow.monitor.v2`; scale timeouts to real build/test durations):
  - Plan/BOSS & Judger/Rescue: ~2 min first output, ~3 min no-progress, ~10 min role timeout.
  - Worker: ~3 min first output, ~5 min no-progress, ~40 min role timeout.
  - Reviewer/QA: ~3 min first output, ~5 min no-progress, ~15 min role timeout.
- Real progress means an inspected file, materialized diff/artifact, or check result — never "still working". On timeout: poll once, interrupt if stalled, retry once or switch to a probed runtime, then downgrade or escalate to the user after a second stall. Mark late superseded outputs `stale`.
- Parallel writers need separate worktrees and disjoint files, generated outputs, lockfiles, migrations, ports, databases, and fixtures. Reconcile worker outputs via one integration owner (`/dev-converge` when comparing competing patches).
- Run `workflow doctor` before each formal transition. Use `workflow-judger` only after repeated substantive rejection (2 review rejections); use `workflow-rescue` only for concrete spec/context/runtime breakdowns; close runs cleanly with `workflow-close`.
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
