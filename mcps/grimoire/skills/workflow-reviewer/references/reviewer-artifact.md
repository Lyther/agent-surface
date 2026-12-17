# Reviewer Artifact & Extended Batch Checklist (`reviewer.json` v3)

Load this reference for the extended batch-review domain checklist and exact `reviewer.json` (v3) artifact shape.

## Extended Batch-Review Domains

Check each domain touched by the batch (replace matching checklist items with `qa-review`, `qa-trace`, or `qa-audit` when deeper domain coverage is needed, recording their findings as reviewer evidence):

- **Security and privacy**: auth/authz, injection, path traversal, unsafe shell/process use, secret exposure, sensitive logs, unsafe defaults, evidence redaction.
- **Docs**: README, adapter docs, command help, schemas, examples, and operational notes match changed behavior; missing docs for changed public behavior are `minor` unless an AC names them.
- **Dependencies**: additions and updates are justified, risk-researched, reflected in lockfiles, and covered by vulnerability/license expectations; phantom deps or unreviewed lockfile churn are `major` or `blocker`.
- **Tests**: cover meaningful behavior and failure paths, not just snapshots or mock choreography; weakened, skipped, or sabotaged gates—and test deletions that drop unique reachable behavioral protection without verified equivalent coverage—are `blocker`.
- **Config, CI, and deployment**: workflow YAML, package scripts, generated manifests, install paths, permissions, release packaging.
- **Compatibility**: public CLI/API/config contracts, generated target paths, migration behavior, backward compatibility, stale artifact cleanup.
- **Maintainability**: unnecessary complexity, duplicated policy, broad refactors hidden in feature work, TODO placeholders, scope creep outside BOSS FILESCOPE.
- **Operations**: when behavior affects installs, automation, security, or deployments, errors, logs, dry-runs, backups, and recovery paths stay understandable.

## `reviewer.json` (v3) Shape

```json
{
  "schema_version": "workflow.v3",
  "run_id": "same value as boss.workflow.run_id",
  "round_id": 1,
  "review_round": 1,
  "aggregate_status": "PASS|REJECT|PARTIAL",
  "tasks_reviewed": [
    {
      "task_id": "T1",
      "status": "PASS|REJECT|UNKNOWN",
      "review_mode": "rerun|log_only",
      "consecutive_rejections": 0,
      "ac": [
        { "id": "AC1", "status": "PASS|FAIL|UNKNOWN", "evidence": "exact log line or diff location" }
      ],
      "independent_verify_results": [
        { "cmd": "same verify command", "exit_code": 0, "evidence_ref": "..." }
      ],
      "isolation": {
        "filescope_respected": true,
        "dependencies_accepted": true
      },
      "issues": [
        { "severity": "blocker|major|minor", "title": "short name", "evidence": "what in diff/logs proves it", "fix": "concrete instruction" }
      ]
    }
  ],
  "tasks_skipped_by_worker": ["T3", "T4"],
  "partial": { "accept": ["T1", "T2"], "reject": ["T5"], "deferred": ["T3", "T4"] },
  "batch_invariants": {
    "run_id_match": true,
    "branch_and_base_match": true,
    "parent_hashes_valid": true,
    "filescope_respected": true,
    "stop_reason_consistent": true,
    "cross_task_coherent": true,
    "secrets_redacted": true
  },
  "run_state_update": { "accepted_task_ids": [], "rework_task_ids": [], "deferred_task_ids": [], "closed_task_ids": [] },
  "escalation": { "recommend": "NONE|REWORK|JUDGER", "reason": "", "escalated_task_ids": [] },
  "workflow": {
    "dir": ".agent-surface/workflows/<run_id>",
    "file": "reviewer.json",
    "owner": "workflow-reviewer",
    "run_id": "same value as top-level run_id",
    "round_id": 1,
    "parent_artifact_hashes": [
      "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    ],
    "next_skill": "workflow-boss|dev-feature|dev-fix|dev-refactor|dev-chore|workflow-worker|workflow-judger|workflow-close"
  }
}
```
