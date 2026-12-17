# `dev-chore` Extended Gate Criteria, Helpers & Workflow JSON

Load this reference for extended gate checklists, helper routing, and the routed-worker `tasks_processed[]` JSON shape.

## Extended Gate Details

- **Gate 2 (Dependency Review)**: Before adding any new dependency, record the concrete gap in existing repo/stdlib/installed options and review maintenance, license, security advisories, install-script/native-code risk, transitive footprint, compatibility, lockfile impact, and rollback path. Renamed, wrapped, relocated, or generated copies of existing logic are still the same implementation.
- **Gate 3 (Duplicate Ownership Patterns)**: Consolidate parallel implementations of a business rule, validation, authorization decision, state transition, data shape, retry policy, or formatting rule; multiple sources of truth joined by sync glue; generic helpers overlapping domain helpers without delegating; copy-pasted UI/API/query/error paths; and compatibility wrappers with no consumer or removal condition. Prefer deleting/consolidating the new duplicate inside FILESCOPE.
- **Gate 6 (Real Entry-Point UX & Operability Matrix)**:
  - **UI**: goal completion, reachable loading/empty/error states, keyboard/focus behavior, accessibility, and no dead ends.
  - **CLI/API**: discoverable inputs, stable contracts, actionable errors, correct exit/status codes, promised machine-readable output, and no false success.
  - **Service/operations**: startup, configuration failure handling, and logs needed to diagnose the changed path.
  - A returning function, rendering component, or mocked transcript is not user-complete; real acceptance claims belong to verify commands with real dependencies.

## Helpers

Helper output is evidence, never a replacement for ownership or completion discipline:

- `ops-deps`: dependency capability, risk, maintenance, license, advisory, and lockfile review.
- `qa-trace`: verify a suspected wrong premise, root cause, ownership path, race, or trust boundary before changing it.
- `lint-python`, `lint-rust`, `lint-go`, `lint-typescript`, `lint-shell`, `lint-kernel`: touched-file checks.
- `dev-spec`, `verify-test`, `verify-edge`, `verify-performance`, `verify-readiness` (`agent-surface-specialists:verify-readiness`): specification, fault discrimination, and shipped-bit proof.
- `qa-review`: independent broad review after implementation, never a substitute for this in-development loop.
- Parallel read-only discovery when scopes are independent and synthesis stays with the current owner.

## Workflow Mode `tasks_processed[]` Example

```json
{
  "task_id": "T1",
  "status": "PASS",
  "summary": "PIVOTED: reused the existing session boundary and removed a parallel token cache",
  "files_changed": ["src/session.ts"],
  "evidence_refs": [
    ".agent-surface/workflows/<run_id>/rounds/round-000/evidence/T1/session-test.log"
  ],
  "verify_results": [
    {
      "cmd": "npm test -- test/session.test.ts",
      "class": "build_test",
      "exit_code": 0
    }
  ],
  "self_audit": [
    {"check": "direction still reaches accepted outcome", "result": "pass"},
    {"check": "existing solution searched before new construction", "result": "pass"},
    {"check": "changed invariants have one owner", "result": "pass"},
    {"check": "complexity and security controls are proportionate", "result": "pass"},
    {"check": "real user or operator path exercised", "result": "pass"}
  ],
  "decisions": ["Reused src/session.ts; rejected a second cache because it duplicated expiry ownership"],
  "assumptions": [],
  "known_limitations": [],
  "user_visible_behavior_changed": false,
  "contracts_touched": [],
  "blocker": null
}
```
