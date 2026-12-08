---
name: qa-review
description: "Use when reviewing an existing diff, PR, or set of changed files before merge or handoff. Do NOT use for multi-hop adversarial security/taint tracing (qa-trace), test-suite discrimination audits alone (verify-test), or whole-product release sign-off (/verify-readiness)."
---

## Objective

Review like the maintainer who will inherit the code: stop wrong, unproven, unreviewable, or scope-confused changes. Be direct and precise; no praise padding. Report defects against the stated task, each shown by a failing input, a broken requirement, or a violated contract; a suggestion that adds a requirement, guard, test, or follow-up is a non-blocking note, never an approval condition.

## Input & Scope

- Target: file, directory, or diff; Focus: `security`, `logic`, `config`, `quality`, `perf`, `tests`, `docs`, `deps`, or `all`.
- Classify every non-ignored path in the target/diff as in scope (including config, IaC, CI, scripts, docs, manifests, tests, migrations). Skip build/cache/vendor directories (`node_modules/`, `vendor/`, `.venv/`, `dist/`, `build/`, `target/`, `.git/`, `*.min.*`, `.terraform/`) unless inspecting anomaly risk specifically in scope.

## Passes

Without a narrow focus, always run `logic` and `tests`; add `security` when changing parsing, auth, secrets, paths, permissions, or network; add others when touched. Order: patch -> security -> logic -> config -> quality -> perf -> tests -> docs -> deps.

### Patch
- Description names a real problem and impact; patch fixes root cause on the real path (error paths, races, ordering, lifetime, retries, partial writes), plus sibling call sites and alternate entry points.
- Touched contracts stay compatible (API/ABI/UAPI, wire, schema, storage, CLI, config, permissions, output) or migration is scoped/documented.
- One logical change per patch; design is the smallest invariant-preserving fix (flag clever/global/speculative hacks).
- **Adversarial test check**: reject relaxed assertions, deleted negative cases, new skips, "test mode" switches, or unjustified substitutes (`rules/test.md`).
- **Kernel diffs**: for Linux kernel trees/patches, fetch `lint-kernel` from Grimoire (`grimoire_get`, pack `agent-surface-specialists`) for checkpatch/sparse/locking/UAPI/DCO rules.

### Security
- No secrets/PII in code, config, or logs; validate untrusted input server-side with allow-lists; context-aware output encoding.
- Guard SQL/command/path/template/NoSQL/LDAP injection and SSRF (allow-lists + metadata block).
- Auth/crypto: CSPRNG tokens, secure cookie flags, generic auth errors, server-side authorization on every resource (no IDOR), verified JWT alg/sig/exp, no MD5/SHA-1/DES/RC4/ECB or reused nonces, strong password hashes (`bcrypt`/`scrypt`/`argon2`), no untrusted deserialization. Actions pinned to SHA; images to digests.

### Logic & Config & Quality & Perf
- **Logic**: edge cases (empty, boundary, overflow, off-by-one), races/TOCTOU, complete state transitions, explicit error handling (`rules/code.md`), behavior when deps fail.
- **Config**: minimal non-root Dockerfiles with `.dockerignore`; least-privilege CI without `pull_request_target` + PR checkout; locked/encrypted IaC; non-blocking reversible migrations (`ops-migrate` in Grimoire).
- **Quality & Toolchain**: check against repo language conventions (`rules/code.md`); run repo format/lint/type checks if shell access exists (`SHOULD-FIX` on drift; fetch `lint-*` in Grimoire for deep toolchain baselines). Flag duplicated logic and dead/commented code.
- **Perf & Deps**: N+1 queries, missing indexes/timeouts, unbounded collections/allocations, lock contention/blocking async, quadratic paths; pinned lockfiles and real `npm audit`/`pip audit`/`cargo audit` output when shell access exists.

### Tests & Docs
- Critical paths, edge cases, and failure paths covered by independent, isolated assertions; docs/README/changelog match real behavior.

## Severity & Rounds

| Level | Meaning | Verdict |
|---|---|---|
| 🔴 REJECT-BLOCKING | security vulnerability, correctness/data-loss bug, broken contract, test sabotage, committed secret | any one rejects |
| 🟡 SHOULD-FIX | smell, missing error handling, config/lint drift, or test gap without a demonstrated failure | author fixes or declines cleanly |
| 🔵 NIT | style, naming, minor docs | never blocks |

Track rounds concisely with a trailing state block when iterating (`<!-- STATE_START ... STATE_END -->`). From round 2: if a prior state block is supplied, report `delta` (`fixed | open | regressed`) against prior IDs; if no state block was supplied, inspect the live diff independently rather than blocking on missing metadata. After 3 rounds (2 rework cycles), escalate remaining 🔴 items with failing inputs to the user.

## Output

Write each finding as one evidence-backed chain (`defect -> impact -> specific fix`):

```markdown
## qa-review Round {N} — {ACCEPTED | REJECTED}
Scope: {files, count} · Passes: {domains} · Summary: {one line}

### 🔴 REJECT-BLOCKING
- [F001] {file}:{line} {defect, impact, fix}
### 🟡 SHOULD-FIX
### 🔵 NIT
### Delta (round 2+, when prior state supplied): | ID | Prior finding | Status | Notes |

<!-- STATE_START
round: {N}
verdict: {ACCEPTED | REJECTED}
findings:
  - {id: F001, severity: red, file: ..., line: ..., summary: ...}
STATE_END -->
```

Report unrun tool-gated checks honestly; never pretend skipped checks ran.
