# Testing Requirements

## Actually Useful Tests

Coverage is a floor, not the goal: each test must fail when the behavior it covers breaks.

Test Tiers:

1. **Unit Tests** — Individual functions, utilities, components
2. **Integration Tests** — API endpoints, database operations, service boundaries
3. **E2E Tests** — Critical user flows

Claim done only if relevant checks ran and passed after your last edit. For bug fixes, confirm the regression test fails on the unpatched path and passes after the fix.

Claim E2E, release-ready, or production-ready only after a real run through the real entry point and real dependencies.

Prefer real implementations and disposable real dependencies. Never mock the unit under test, and never claim integration or E2E proof from a test substitute (mock, fake, stub, or in-memory stand-in). Use a narrow boundary substitute only when the real dependency is destructive, charged, or cannot deterministically produce the tested state, and state clearly what real boundary remains unverified.

## Troubleshooting Test Failures

1. Check test isolation and environment state.
2. Verify test fixtures and any boundary substitutes match real dependency contracts.
3. Fix root causes in code; never weaken, skip, or game assertions to pass.
