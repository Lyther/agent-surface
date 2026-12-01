---
name: verify-readiness
phase: verify
description: "Certify or reject high-level readiness claims (production-ready, release-ready, E2E passed, 100% supported) against an explicit matrix and severity gate."
---

## OBJECTIVE

Certify or reject high-level readiness claims with real, scoped proof. Use before claiming a product, subsystem, MCP, adapter, harness, deployment path, or release is `stable`, `production-ready`, `release-ready`, `deployment-ready`, `E2E passed`, `100% implemented`, or `all features supported`.

Do not use for ordinary narrow edits; use `verify-test`, `qa-review`, `qa-trace`, or Grimoire specialists (`verify-edge`, `verify-performance`, `verify-prove`) for narrower checks.

## CORE RULE

Readiness is scoped and severity-ordered. PASS requires ALL of:

- The support matrix is complete and honest (`supported | unsupported | deferred | blocked`).
- Every supported path has real proof through the actual entry point and dependency path (substitutes never prove the replaced boundary; missing real deps keep that item `BLOCKED`).
- No open Critical or High design, security, or production-break findings remain in scope (`qa-trace` preferred, or security/logic `qa-review`; `NOT_RUN` prevents PASS).
- Shipped bits (artifact, generated output, installed service, or deployed revision), not source-tree-only demos, were exercised (`verify-prove` in Grimoire when shipped/installed).
- Docs/configs match the claim without overclaiming, and hygiene nits never outrank design kills.

## PROTOCOL

1. **Define the Claim Boundary**: rewrite vague claims into a one-sentence claim + explicit support matrix. Hidden exclusions or unproven absolute claims (`all`, `100%`) = `FAIL`.
2. **Source & Scope Integrity**: inspect Git state, generated files, lockfiles, schemas, docs; ensure zero placeholders/stubs/`todo!()`/disabled gates; inventory every test substitute (`rules/test.md`) and exclude its boundary from acceptance evidence.
3. **Design & Production-Break Hunt (before hygiene)**: probe `qa-trace` and catastrophic kill surfaces — data loss/corruption, auth/tenant break, unbounded cost/resource burn, single point of failure, unobservable silent-success failure, missing rollback/recovery, destructive automation, irreversible external effects. Open Critical/High -> `FAIL`.
4. **Artifact & Real Acceptance Matrix**: verify `verify-prove` (Grimoire) identity (`cmd`, commit, artifact digest/checksum, clean-room vs source-tree) and execute real acceptance scenarios for every `supported` matrix row (observable end-state + exit code).
5. **Discrimination & Ops Controls**: require `verify-test` discrimination evidence on Critical/High surfaces when "tests prove it" underwrites readiness; verify secret scan, auth/authz, file permissions on secrets/DBs/sockets, restart/rollback lifecycle, healthchecks, and docs parity.
6. **Claim Audit & Verdict**: classify each major claim `PROVEN | FALSE | NOT_RUN | BLOCKED`. Output exact verdict `PASS | FAIL | BLOCKED` (no "mostly ready" or "production-ready except").

## CHAT OUTPUT

```markdown
Readiness: PASS|FAIL|BLOCKED
Claim: <exact scoped claim>
Scope: <repo/subsystem/target/deployment>

Design/security gate:
- source: qa-trace|qa-review|...
- open Critical: <n> — open High: <n>
- blockers: <none or list>

Supported matrix:
- <id>: proven|failed|not run|blocked — <evidence or blocker>

Discrimination: proven|failed|not run|n/a — <evidence>

Checks:
- `<command or scenario>` -> passed|failed|not run

False or unproven claims:
- <claim>: FALSE|NOT_RUN|BLOCKED — <why>

Blockers:
- <blocker>; human-in-the-loop: yes|no; unblock: <concrete action>
```

Hard rules: vague scope -> `BLOCKED`; open Critical/High -> `FAIL`; no design/security pass -> cannot `PASS`; source-tree-only runs never prove release/install/deployment readiness; `tests passed` / `build passed` alone are never production readiness.
