---
name: verify-test
description: "Use when verifying a change with tests, checking whether a green test run truly proves correctness, or auditing a suite for fault discrimination, weakened assertions, skips, and unjustified substitutes. Do NOT use for pre-implementation RED specs (/dev-spec), shipped package proofs (verify-prove), or overall readiness sign-off (/verify-readiness)."
---

## Objective

Run tests, expose false-green results (weakened assertions, skips, mocked real paths, circular oracles), and prove whether the suite genuinely discriminates real faults on Critical and High surfaces. Coverage % alone never proves test quality.

PASS requires ALL of:

- real implementation exercised against real or disposable real dependencies with isolated state;
- no suite weakening since baseline (no newly skipped/`xfail`/`.only`/deleted cases, loosened assertions, diluted thresholds, or disabled gates);
- for fixes/regressions: failing pre-fix -> passing post-fix proof (including the exact original reported scenario);
- nondeterministic paths repeated with seeds pinned/reported;
- every test substitute for a called boundary has a valid `SUBSTITUTE_JUSTIFICATION` (`rules/test.md`) and is excluded from proving that boundary;
- when certifying "tests are good enough" on Critical/High surfaces, at least one real fault-discrimination check confirms the suite catches broken behavior (no `UNPROTECTED` surface or `SURVIVING_FAULT`).

Missing real tooling, services, or credentials keep that layer `BLOCKED`, never a silent substitute pass.

## Procedure

### 1. Clean Room & Layered Run
- Set explicit test env (`NODE_ENV=test`, etc.), reset/seed ephemeral isolated state (never shared host DBs).
- Run unit scope first, then integration against real/disposable real dependencies (`Testcontainers`, ephemeral server), asserting observable world state (DB row, file, event) rather than `200 OK` alone. Cover every claimed mode/engine/version.

### 2. Anti-Deception Audit (diff against baseline)
- **Skips & Gates**: flag new `skip`/`xfail`/`.only`/`it.skip`/`t.Skip`, deleted/renamed tests, disabled lint/type/CI gates, or lowered thresholds.
- **Oracles & Assertions**: reject `assert True`, `expect(true).toBe(true)`, throw-only checks, or mock-call assertions on Critical/High paths; verify expectations come from specs/standards/invariants rather than copied buggy output.
- **Substitutes**: audit mocks/fakes/stubs/spies/emulators/in-memory stores/monkeypatches/test-mode toggles; reject convenience/speed/offline/CI excuses (`rules/test.md`).
- **Regression bite (for fixes)**: confirm regression test fails on the pre-fix code and passes post-fix.
- **Flake check**: rerun a failure only when nondeterminism or races are suspected (`pass-on-retry = FLAKY`, consistent fail = `BROKEN`); pin RNG/time inputs and run enough iterations to distinguish flake from deterministic failure.

### 3. Fault Discrimination (when judging suite strength)
1. **Map risk first**: list Critical/High surfaces (`auth`, `money`, `merge/clobber`, `install identity`, `persistence`, `concurrency`, `secrets`, `trust-boundary parsers`), map protecting tests, and mark gaps `UNPROTECTED`.
2. **Optional coverage signal**: scope branch misses on Critical/High files only (filtering generated/config/helpers).
3. **Discriminate** using real evidence where available:
   - *PASS-eligible*: real pre-fix/historical buggy tree, disposable real dependency failure (down/denied/timeout), or property/invariant checks across generated inputs.
   - *Diagnostic-only*: planted fault / mutation / assertion-weakening probe (a `SURVIVING_FAULT` fails the quality claim, while killing a planted fault alone cannot prove real acceptance).
4. **Classify gaps**: `KILL` (unprotected critical failure path -> FAIL), `SAD` (unhandled/untested supported failure), `EDGE` (boundary class -> hand to `verify-edge` in Grimoire), `NOISE` (boilerplate).

Hand hostile I/O fuzzing to `verify-edge`, shipped-bit proof to `verify-prove` (Grimoire), and broad matrix certification to `/verify-readiness`.

## Output

```markdown
# TEST & DISCRIMINATION REPORT

## Run
- Unit / Integration (real deps): PASS|FAIL|BLOCKED — <observed state>
- Critical surfaces & unexercised modes: <protected/unprotected list>

## Anti-deception & Discrimination
- Skips / weakened assertions / disabled gates since baseline: none | <list>
- Regression pre-fix FAIL -> post-fix PASS: yes | n/a | no (no = REJECT)
- Substitutes found & justification: none | <path + valid/invalid, excluded from boundary PASS>
- Discrimination method & result: <real-pre-fix|real-dep-failure|property|diagnostic> -> caught|SURVIVING_FAULT|not run
- Missing real layers: none | BLOCKED <layer + unblock>

## Flake & Gaps
- Flake / seeds: <0 retries | FLAKY | BROKEN; seeds>
- Gaps (`KILL`/`SAD`/`EDGE`/`NOISE`): <ranked list>

## Verdict
PASS | FAIL | BLOCKED
```
