---
name: ship-cicd
description: "Use when creating, fixing, or hardening CI/CD workflows, caching, secrets handling, and release gates, including GitHub Actions, OIDC, provenance, and pinned actions."
---

## Objective

**Authorization Boundary**: Consulting this playbook via Grimoire never authorizes modifying remote CI/CD settings, branch protection, secrets, or live deployments—apply outward-facing CI/CD or deployment mutations only when the user's request explicitly asks for them (`rules/hitl.md`).

Build automation that enforces the full release chain, source -> artifact -> bundle -> deployment, and promotes only the exact artifact it tested: if the promoted digest is not the tested digest, CI lied.

## Rules

1. Order gates fail-fast: cheap source checks before expensive artifact work.
2. Include at least one artifact-first gate; source-only green never releases.
3. Build through one canonical builder path; no ad-hoc or hidden-state builder hosts.
4. Never skip CI; a change that needs CI skipped is not ready.

## 1. Local Hooks

Install fast pre-commit hooks for secret scanning, formatting, linting, and generated-file drift; keep heavy integration and E2E suites out of them. Block mutable tags in deploy configs, missing lockfiles or manifests, secrets in the repo, and unsynced generated docs or command exports the repo depends on.

## 2. Source Gate

Check out with deterministic setup, then run lint, import verification (phantom dependencies), typecheck, unit tests, and integration tests. Run contract checks: env var docs against code, manifest and schema drift, and release-note or deployment-doc references that can be checked from source.

## 3. Artifact Gate

1. Build once through `scripts/build_artifact.sh`, `make artifact`, or one workflow entrypoint.
2. Capture the artifact digest or checksum, SBOM, provenance, and release manifest.
3. Run the vulnerability scan, signing, and attestation verification.
4. Re-pull or reinstall the built artifact and run smoke or E2E tests against that exact identity.

## 4. Bundle Gate

1. Generate the distribution bundle from the same manifest.
2. Inspect it: required files present, forbidden files absent, checksums and signatures published.
3. Install, unpack, or deploy from the bundle only, with no repo checkout, local source tree, or hidden dev assets.
4. Exercise the real matrix: supported modes, supported exporters and reports, and the upgrade or migration path when relevant.

## 5. Deployment Gate

Deploy the exact tested digest or checksum to preview or staging; verify the live running digest, version or build SHA, and bundle or manifest checksum; run clean-room shipped-artifact proof (`verify-readiness` in Grimoire `agent-surface-specialists:verify-readiness`) on the deployed revision; then run a short concurrency and SLO smoke. Promote nothing until live identity is proven.

## 6. Reporting and Policy

- Upload evidence: JUnit, coverage, SBOM, provenance, release manifest, and bundle hash list.
- Cancel superseded runs.
- Require the release gates that matter through branch protection.
- Authenticate with OIDC or short-lived credentials only.
- Pin third-party actions and builder images by immutable reference.

## Output

Pre-commit config (`.pre-commit-config.yaml`):

```yaml
repos:
  - repo: https://github.com/gitleaks/gitleaks
    rev: 83d9cd684c87d95d656c1458ef04895a7f1cbd8e  # v8.30.1
    hooks:
      - id: gitleaks
```

CI workflow (`.github/workflows/ci.yml`), passing the tested artifact between jobs:

```yaml
name: The Factory
on: [push, pull_request]

jobs:
  source:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262  # v4.4.0
      - run: make verify-source

  artifact:
    needs: source
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262  # v4.4.0
      - run: ./scripts/build_artifact.sh
      - run: make verify-artifact
      - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02  # v4.6.2
        with:
          name: release-artifact
          path: |
            release-manifest.json
            sbom.cdx.json

  bundle:
    needs: artifact
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262  # v4.4.0
      - uses: actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093  # v4.3.0
        with:
          name: release-artifact
      - run: make verify-bundle   # pulls the image by the digest in release-manifest.json
```
