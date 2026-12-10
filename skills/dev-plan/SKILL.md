---
name: dev-plan
description: "Use before editing code on non-trivial multi-module or multi-architecture changes to produce a grounded, file-scoped implementation plan with interfaces, ordered steps, acceptance checks, and rollback risks."
---

## Objective

Deconstruct a non-trivial engineering change into a concrete, inspectable plan backed by repository files rather than guesses, before writing production code.

Skip `dev-plan` for straightforward edits where the done-check fits in one line (`dev-fix` / `dev-feature`); use it when multiple modules interact, ordering matters, or competing architectures need comparison first.

## Procedure

1. **Reconstruct reality first**: read the relevant manifests, entry points, callers, existing tests, and constraints in the repository. Never cite symbols, paths, config keys, or flags you did not inspect.
2. **Surface material ambiguity**: if two reasonable designs diverge materially on behavior, data, security, or irreversible side effects (`rules/hitl.md`), stop and present the viable options with a clear recommendation before finalizing edits.
3. **Define the boundary**:
   - Goal and explicit Non-Goals (preventing scope creep).
   - Affected contracts/schemas/migrations and invariants that must hold.
   - Dependencies or generated artifacts impacted.
4. **Order the work**: write numbered, atomic steps where each step names target files, exact change, and the cheapest check that proves it. Keep cleanup/refactoring separate from behavior changes unless inseparable.
5. **Define verification & risks**: name the narrow checks per step, the broader gate before finishing, and any rollback or failure risk.

## Output

```markdown
## Plan: <short title>

### Goal & Non-Goals
- Goal:
- Non-Goals:

### Grounded Constraints & Contracts
- Touched files/modules:
- Invariants / compatibility boundaries:

### Ordered Steps
1. <action> — `<path>` -> verify: `<command or observation>`
2. ...

### Verification & Risks
- Acceptance proof:
- Risks / rollback notes:
```

Wait for confirmation only when ambiguity or explicit request requires sign-off before execution; otherwise hand straight into `dev-feature` / `dev-fix` if execution was also requested.
