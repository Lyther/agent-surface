# Audit Scope, Domains & Verdicts

Read this when auditing a directory, module, or whole repository. The lenses and `references/domain-heuristics.md` cover code, contracts, and trust boundaries; this file adds what a diff review does not ask.

## Settle the Scope First

- **Target & Claim**: The tree, artifact, or deployment, and what the audit should confirm (ready to publish, safe to expose).
- **Domains**: Every domain below unless the request names some. List the ones left out under `Uninspected Scope`.
- **Depth**: The manifest ledger is the default. When the user asks for a quick look, trace the highest-impact surfaces first, list what was not read under `Uninspected Scope`, and report `ADVISORY`.
- **Maturity**: Prototype, MVP, core, usable, production, or business; read it from the project when not given. Apply production, compliance, or supply-chain requirements to an early project only when its data, exposure, or contracts call for them. Auth, secrets, destructive effects, money, and sensitive data keep the full bar at every stage.
- **Reachable Evidence**: Which real dependencies and environments are available, and which are not.

Put the claim, maturity, and audited domains on the report's `Scope` line.

## Domains

- **Architecture**: Does the design serve the current outcome or preserve a disproven premise? Look for two authorities over one fact, synchronization that exists only because of them, and services, compatibility layers, or config options that nothing uses.
- **Code**: Beyond the lenses, flag duplicate implementations, speculative frameworks, and hand-built substitutes for something the repository or the standard library already provides.
- **Security**: Build the threat model first: real assets, actors, trust boundaries, and reachable inputs. Ask for SBOMs, provenance, signing, SAST suites, or compliance controls only when a release, customer, or regulatory contract requires them.
- **Dependencies**: Find packages that are unused, duplicated, vulnerable, abandoned, unpinned, or too heavy for what they do. Check advisories and maintenance at the authoritative source before making a claim about either.
- **Tests**: Find tests that pass on the pre-fix tree, `skip`/`xfail` drift, and boundaries proven only by mocks. Keep diagnostic results apart from integration, E2E, and acceptance evidence.
- **Operations**: At the maturity claimed, check configuration, observability, deployment, migration, rollback, recovery, resource limits, and whether a failure is visible to someone.
- **Repository**: Find dead files, stale scripts, generated debris, broken references, misleading docs, obsolete config, and unclear ownership. Tell tracked product files from ignored local state.

## Verdicts

- `REJECTED`: A confirmed 🔴, or evidence that the claim is false.
- `ACCEPTED`: No open 🔴 in the completed scope, and the evidence the claim needs exists.
- `BLOCKED`: Access, an environment, or evidence the claim needs is missing. An unavailable environment never counts as a pass.
- `ADVISORY`: No pass/fail claim was asked for. Report ranked findings and gaps.

An audit is read-only: change nothing, install nothing, and write no findings file unless the user asks for one. Accepted fixes go to the matching development or operations skill.
