---
name: dev-spec
phase: decide
description: "Write discriminating RED tests and interface contracts that fail for the intended behavioral reason before production implementation begins."
---

## Objective

Turn a requirement into executable checks that fail on the current tree and pass only when the requested behavior is correct. Invoking `/dev-spec` explicitly defines the contract and writes failing RED tests (stopping before production code); for everyday bug fixes or features where you both write tests and implement immediately, use `dev-fix` or `dev-feature` directly.

For architecture-first work, run `/dev-spec` in a fresh session after `arch-roadmap` (Grimoire `agent-surface-specialists`), preferably with a model family different from the architect and core implementer, carrying the accepted roadmap and public contracts without hidden reasoning.

## Input

- Exact user outcome and acceptance criteria.
- Current behavior through the real entry point.
- Interfaces, inputs, outputs, errors, and invariants.
- Risk surfaces such as auth, money, persistence, concurrency, parsing, and idempotency.

Clarify any material open product or architecture choice (`rules/hitl.md`) before fixing it into tests.

## Gate

Accept the spec only when:

- each new test fails on the current tree for the intended behavioral reason, not a missing symbol or dependency setup error;
- success behavior is covered alongside failure, boundary, and invariant behavior wherever stated;
- expectations come from the requirement, a standard, a human-locked example, or an independent property (never copied implementation output), adding no unrequested requirements;
- a constant-returning stub, weakened assertion, skipped path, or transcript-only result cannot satisfy the tests;
- tests exercise the real implementation and data path (`rules/test.md`; any unavoidable boundary substitute is justified, stays diagnostic, and unavailable real prerequisites make proof `BLOCKED`);
- the planned implementation stays proportionate to the requested maturity.

## Procedure

1. Derive expected outcomes from the user requirement, accepted roadmap or contract, standards, and human-locked examples before reading implementation internals as an oracle.
2. Read the current entry point, tests, types, public docs, and callers to preserve compatibility and place the checks.
3. Write the behavior table:

   ```text
   Case | Input/state | Observable outcome | Error/effect | Invariant
   ```

4. Choose independent oracles (examples for named behavior, properties for invariants/broad domains, metamorphic relations, contract tests at public boundaries, real integration tests when behavior depends on persistence/auth/network).
5. Write the smallest test set distinguishing the next slice. For an initial architecture-first slice, cover only the runnable core slice so `dev-core` (Grimoire) finishes cleanly without inflating future suites.
6. Run the focused test on the current tree and capture the exact intended RED failure (plus verify a trivial constant/no-op stub would fail when risk warrants).
7. Stop before production implementation: hand an initial architecture-first slice to `dev-core` (Grimoire), an established feature slice to `dev-feature`, or a regression to `dev-fix`.

Verdict: `PASS` when the focused RED run fails for the intended behavioral reason and the gate holds; `FAIL` when a test passes prematurely, fails on setup/imports, uses a circular oracle, or is trivially cheated; `BLOCKED` when real dependencies required to define behavior are unavailable.

## Output

```markdown
## Contract
- Outcome:
- Preserved behavior:
- Cases and invariants:
- Independence: session, model family when known, and oracle sources

## RED Evidence
- Command:
- Intended failure:
- Anti-cheat result:

## Proof Boundary
- Real components exercised:
- Substitutes or BLOCKED items:

## Verdict
PASS | FAIL | BLOCKED -> Next: dev-core | dev-feature | dev-fix
```
