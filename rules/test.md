# Testing Requirements

## Actually Useful Tests

Coverage is a floor, not the goal; each test has a concrete defect pattern that can happen in real-world scenarios. A test must actually fail when its protected behavior breaks.

Test Tiers:

1. **Unit Tests** — Individual functions, utilities, components
2. **Integration Tests** — API endpoints, database operations, service boundaries
3. **E2E Tests** — Critical user flows

Claim done only if checks ran and passed after your last edit.

Claim E2E, release-ready, or production-ready only after a real run through the real entry point and real dependencies.

Prefer real implementations and disposable existing dependencies.

## Troubleshooting Test Failures

1. Check test isolation and environment state.
2. Verify test fixtures and any boundary substitutes match real dependency contracts.
3. Fix root causes in code; never weaken, skip, or game assertions to pass.
