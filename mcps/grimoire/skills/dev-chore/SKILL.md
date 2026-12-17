---
name: dev-chore
description: "Use during development when design, reuse, complexity, or UX drifts to make bounded local cleanups before debt compounds."
---

## Objective

Keep development quality improving while problems are still cheap to correct. Find and correct bounded problems: duplicate ownership, hand-rolled replacements for existing capabilities, patching around a disproven design, speculative abstraction, disproportionate security machinery, incomplete user journeys, configuration drift, dependency hygiene, and dead code. Do not make a wrong design cleaner: re-check the outcome, reuse what already works, make the smallest justified correction, prove it, then continue development.

A `dev-chore` PASS means the inspected increment meets these gates; it is not independent review, QA, E2E, readiness, or release approval.

## Modes

- **Routed worker**: BOSS selected route `chore` for an explicit, bounded quality-maintenance task. `dev-chore` owns the worker artifact via `workflow-worker` and edits only inside assigned AC and FILESCOPE.
- **Embedded checkpoint**: `dev-feature`, `dev-fix`, or `dev-refactor` runs `dev-chore` during its task. Inspect the delta and return findings/decisions; the caller keeps code, patch, evidence, and worker-artifact ownership (never write a `dev-chore` worker artifact or advance the ledger).
- **Direct**: invoked outside an active workflow. Make only bounded corrections preserving the accepted product contract, report changed files and checks, and do not auto-commit.

## Triggers

Run the loop at the start of a meaningful increment and whenever one of these appears; stop once that signal's risk is resolved:

- Adding a new helper, type, abstraction, adapter, layer, dependency, service, config flag, state store, or framework.
- Adding a cap, limit, timeout, guard, refusal, allowlist, or validation rule.
- Implementing the same rule, validation, mapping, retry, state, query, UI pattern, or integration a second time.
- A design premise was disproven, a workaround is growing, or two correction attempts failed.
- The diff grows faster than the user outcome, or support infrastructure outgrows the requested behavior.
- A security control adds a service, policy layer, approval path, or major usability cost.
- A user-visible path exists in code but has not run through its real entry point (including failure/recovery).
- Maintenance exposes stale generated output, dependency risk, dead code, config drift, or a broken dev workflow.

## Scope

`dev-chore` replaces duplicates with semantically matching existing implementations; removes speculative indirection, unused config, dead paths, and unnecessary local machinery; pivots implementation strategy inside an accepted contract; fixes local UX already implied by AC; and performs bounded dependency/config/format/generated-metadata maintenance.

Route instead: new behavior/contract → `dev-feature` or `workflow-boss`; proven runtime/security defect needing regression proof → `dev-fix`; broad behavior-preserving restructuring → `dev-refactor`; repo-wide debt audit/prune → `/ops-clean`; unproven root cause/dataflow/race/trust boundary → `qa-trace`; independent broad review → `qa-review`; unsettled product/architecture/security-vs-feature trade-offs → `workflow-boss` or human decision. Never grow a local correction into an opportunistic repo rewrite.

## Quality Loop

### Gate 1: Outcome and Direction

1. State the user/developer outcome in one sentence and the planned item it advances. If the slice works and the increment neither advances a planned item nor fixes an observed defect, stop and propose the next item.
2. Check the implementation premise against task AC, repository contracts, current code, and latest real execution evidence.
3. If the premise is false, stop extending it and return `CORRECTED` (bounded repair keeping design/AC), `PIVOTED` (new local strategy keeping AC), `ROUTE_REQUIRED` (product/contract/filescope/architecture must change), or `BLOCKED` (missing evidence/dependency/env/credential/human action). Passing tests never rescue a broken premise.

### Gate 2: Reuse Before Construction

Search the repository by concept, behavior, symbols, routes, schemas, errors, config keys, and tests (not only the proposed name), then stdlib, framework primitives, and installed dependencies. Compare semantics, failure behavior, lifecycle, ownership, and operational cost; add something new only after recording the concrete gap (and reviewing dependency risk per [references/workflow-and-checklists.md](references/workflow-and-checklists.md)).

### Gate 3: Single Ownership

Trace each changed invariant to one authoritative owner. Eliminate parallel implementations, sync-glued duplicate sources of truth, overlapping generic wrappers, copy-pasted error/API/UI paths, and consumerless compatibility wrappers inside FILESCOPE (details in [references/workflow-and-checklists.md](references/workflow-and-checklists.md)).

### Gate 4: Proportional Design

Every new layer, abstraction, dependency, config option, background job, cache, queue, state store, policy mechanism, cap, limit, guard, refusal, or validation rule needs one present-tense justification where defined: a current AC requires it; an observed failure cannot be solved safely at the existing boundary; measured scale/reliability/perf evidence requires it; or it centralizes an already-duplicated invariant. Future flexibility, hypothetical reuse, architectural fashion, or configurability for a single valid value do not count. When the right fix removes behavior, remove it—do not wrap dead/wrong code in a flag or fallback. Pick the option meeting the outcome and non-negotiable constraints with the fewest new concepts and operational obligations.

### Gate 5: Security Versus Feature

1. Never weaken non-negotiable trust boundaries to ship a feature: authentication, authorization, secret handling, cryptography, payments, destructive data mutation, customer data, and explicit project policy.
2. For other security work, name the concrete asset, actor, boundary, failure mode, impact, likelihood/exposure evidence, and smallest effective mitigation; not every imagined threat justifies a new subsystem.
3. Enforce at the existing trust boundary rather than through broad policy engines, approval ceremonies, duplicated validation, or new services.
4. Exercise the feature with the control enabled. A control that silently breaks the required outcome is not complete: fix the UX or surface the real product/security trade-off.
5. Claim no security benefit without an enforced path and relevant proof.

When a required safeguard and requested feature genuinely conflict, quietly drop neither; route the explicit trade-off with evidence and a recommendation.

### Gate 6: User and Operator Outcome

UX and operability are functional quality, not polish. Exercise the changed path through its real entry point against accepted requirements, including reachable failures (UI, CLI/API, and service/operations matrix in [references/workflow-and-checklists.md](references/workflow-and-checklists.md)). Report out-of-scope gaps instead of turning them into new acceptance gates.

### Gate 7: Small Increments

Make one bounded correction at a time, run the cheapest meaningful check after each, and re-run the affected real entry-point scenario when practical. Stop and route when the correction exceeds task scope.

## Workflow Mode & Helpers

Routed worker mode is ON only when `.agent-surface/workflows/<run_id>/run.json` is active, BOSS uses `schema_version: workflow.v3`, `boss.workflow.route = "chore"`, and `run.json.workflow_next_skill = "dev-chore"`. Pair with `workflow-worker` (set `worker` and `workflow.owner` to `dev-chore`), keep autofix/generated refreshes inside FILESCOPE, pivot rather than retrying a disproven premise twice, and consult [references/workflow-and-checklists.md](references/workflow-and-checklists.md) (`grimoire_get({ id: "dev-chore", path: "references/workflow-and-checklists.md" })`) for the helper catalog and `tasks_processed[]` JSON shape.

## Safety

- Never weaken tests, linters, compiler settings, authorization, validation, or security controls to pass.
- Never present mocks, fakes, fixtures, stubs, emulators, synthetic/recorded responses, or local substitutes as real integration, E2E, UX, deployment, security, or readiness evidence.
- Invent no product behavior, APIs, dependencies, threat models, performance needs, scale, or future requirements.
- Run repo-wide formatting, destructive cleanup, dependency mutation, and external commands only within required task scope; irreversible or outward-facing steps still follow `rules/hitl.md`.

## Output

```text
Development quality: PASS|CORRECTED|PIVOTED|ROUTE_REQUIRED|BLOCKED
Outcome: <user/developer outcome inspected>
Direction: <premise retained, corrected, or rejected and why>
Reuse/ownership: <existing capability used or concrete gap; invariant owner>
Complexity/risk: <trade-off and rejected unnecessary machinery>
UX/operations: <real path exercised and result, or not run with reason>
Changed: <files or none>
Size: <lines added/removed in code, tests, and docs>
Checks: <command/scenario -> passed/failed/not run>
Remaining: <real issue or none>
Workflow: <worker path and next skill when routed worker mode is active>
```
