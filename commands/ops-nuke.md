---
name: ops-nuke
phase: improve
description: "Respawn an unmaintainable project while preserving the current implementation as a rollback."
---

## OBJECTIVE

Rebuild the same project from a clean foundation when correcting the current implementation costs more than replacing it. This is not an aggressive refactor but rebuilding the project with minimal complexity: inventory the existing product, freeze clear requirements, redesign the system, create an isolated orphan worktree, rebuild the product, prove required feature parity, and pause for final human review.

> Previously, we branched from the first commit. It's not always clean.

The original branch and worktree (including uncommitted edits and untracked files) remain untouched as the executable reference and rollback path.

## When It Is Justified

- the foundation or ownership model is wrong, not merely untidy;
- normal changes repeatedly multiply code, states, adapters, and regressions;
- duplicate implementations and compatibility layers prevent a reliable source of truth;
- bounded cleanup or refactoring would retain the same failed design;
- the required product is understood well enough to rebuild;
- estimated rebuild and parity cost is lower than repair plus continuing maintenance.

## Stages

```text
assess -> inventory -> redesign -> user-approve -> isolate-respawn -> rebuild -> compare -> final-review
```

### 1. Assess

Ground on the live repository: current Git status and untracked runtime assets (`.env`, certs, local fixtures/DBs), deployed artifacts, and supported versions; build, test, package, install, deployment, and runtime entry points; architecture, dependency graph, storage, migrations, external integrations, shared-state hazards (ports, sockets, containers/volumes, DB schemas, global binary links), and operating constraints; measured change amplification and recurring failure patterns.

Compare `bounded repair | staged replacement | full respawn`. Recommend respawn only when it wins on expected delivery cost, retained complexity, proof difficulty, and future change cost; sunk cost is no reason to keep a failed design.

### 2. Inventory the Product

Ground what currently runs on the live implementation, tests, and Git history rather than stale documents, but distinguish intentional product behavior from accidental legacy bugs or workarounds (never enshrine old bugs as required parity). Persist a single compact ledger at `./agent-surface/ops-nuke/ledger.md` (ensure `./agent-surface/` is in `.git/info/exclude`, never tracked; update cells in-place—no narrative diaries or extra log files):

| Surface | Current behavior | Required in respawn | Deliberate change | Acceptance proof | Status |
| --- | --- | --- | --- | --- | --- |
| User journeys | | keep/drop/change | | | pending |
| API/CLI/UI | | keep/drop/change | | | pending |
| Data and migrations | | keep/drop/change | | | pending |
| Integrations/config | | keep/drop/change | | | pending |
| Packaging/operations | | keep/drop/change | | | pending |
| Reliability/security/performance | | keep/drop/change | | | pending |
| ... | | ... | | | ... |

Dynamic investigation is allowed.

### 3. Redesign

Research the domains, latest progress, SOTA libraries, difficulties & failures, and the repository's real operating environment.

- Match the architecture to the requested maturity.
- Do not copy legacy implementation code into the respawn; contracts are being redesigned, and transplanting old modules imports hidden coupling and bugs.
- Prefer proven libraries for established domain logic.
- Define vertical slices that deliver end-to-end, directly observable behavior (verifiable CLI/API I/O, state transitions, or UI flows matching the real product surface—never add synthetic UI eye-candy) and cover the full design.
- Define runtime isolation boundaries (separate ports, sockets, DB schemas/files, containers/volumes, local binaries) alongside data migration, compatibility, cutover, and rollback where the product requires them.

Use all of your skills (don't forget to check Grimoire) as needed.

### 4. Explicit User Authentication

Before creating or clearing the respawn worktree, present the following concisely in chat:

```text
Current design and implementation:
Why it fails:
Prove `nuke` > `clean`:
What may happen during the work:
Your plan and estimated time:
New architecture & implementation:
Why it's better:
Potential failure/issue/risk and trade-off:
Data migration:
Test, QA, and acceptance checklist:
IR and fallback:
```

Then ask and make sure the user fully understands the operation, procedure, risk, and request the user's explicit approval.

Users can be lazy; confirm they have enough knowledge about changes.

### 5. Create the Isolated Respawn

Only after authentication:

1. Ensure `./agent-surface/` is listed in `.git/info/exclude` (never `.gitignore`, never tracked).
2. Re-read live Git status and all untracked/ignored paths (`git status --porcelain=v2 -uall --ignored`). Leave the original worktree untouched (never run `stash push`, `reset`, `clean`, or `checkout` on it). Record the full pre-nuke untracked path set + stateful hashes in `./agent-surface/ops-nuke/untracked.manifest`, CoW-clone stateful assets into an immutable `./agent-surface/ops-nuke/baseline-state/`, pin `HEAD` in `ledger.md`, and create `refs/ops-nuke/baseline` at `HEAD` (`git update-ref refs/ops-nuke/baseline HEAD`).
3. Create an isolated orphan worktree at `./agent-surface/ops-nuke/worktree` and verify its tree and index are completely empty.
4. Provision isolated writable runtime state for the respawn by CoW-cloning from `baseline-state/`, bind the parent worktree outside `./agent-surface/ops-nuke/` read-only for respawn runs.
5. Use standard toolchain/framework scaffolding (or Grimoire—never harness `/init` commands) to construct a clean initial skeleton.

The original worktree should be clean before freezing.

### 6. Rebuild

For each vertical slice:

1. Implement the minimal complexity complete user outcome.
   > Better design and good code taste are more important. Simplify for future work and maintenance, not a smallest LOC challenge.
2. Add discriminating tests through `dev-spec` when a behavior needs a new executable contract.
3. Exercise the real entry point and the dependencies available for that slice.
4. Check and remove temporary files and duplications before starting the next slice.
5. Update documents, update the slice's rows in `./agent-surface/ops-nuke/ledger.md` in-place, output a concise status (no need to pause/stop or ask for another approval), and commit the slice atomically.

Pick the proper development workflow. Don't be lazy in complex projects or bloated in simple projects.

### 7. Compare and Loop

Run an independent `verify`, `audit`, `review`, and/or other checks against the respawn candidate. Update each matrix row `Status` in `./agent-surface/ops-nuke/ledger.md` in-place as `implemented | passed | blocked | dropped` (one concise line per blocker—never write multi-page review diaries).

> Heavyweight check suites increase time cost and are not always necessary for low-risk slices. Decide which/how many checks to run case by case based on project and slice risk—avoid paranoid ceremony, but never mark a required row `passed` without concrete acceptance proof.

Green unit tests do not establish parity: compare observable behavior, data effects, packaging, configuration, and primary user journeys against the approved matrix contracts (referencing the untouched original worktree only for unchanged `keep` user outcomes, never for redesigned contracts or legacy bugs). Repeat `rebuild -> compare` while any required (`keep`/`change`) row is not `passed`.

The design can change during rebuild if there are defects, better approaches, existing wheels, etc. Investigate and then provide options; ask the user.

Advance to Final Human Review only when all required rows are `passed`. If required rows remain unpassed and a round moves zero rows (or stalls > 2 rounds on the same blockers), pause and escalate the blocking rows to the user.

### 8. Final Human Review

Self-review is required before the actual human review. Ground an independent reviewer from another model family (e.g., a separate headless runtime) or at least subagents:

- The actual implementation progress.
- Dependencies and external resources validation.
- Static code check and analysis.
- Deploy and run. Dynamic checks include feature tests, simulated user behaviors & interactions, performance, and validation of other potential issues.
- Stop and clean the isolated test environment (processes, containers, temporary volumes/DBs); never back-propagate test/mock data into the original worktree or live development state.
- (optional, not a blocker) Challenge and suggest better ideas to improve the work.

The reviewer can overestimate severity, treat unreachable/no-impact items as issues, or bloat the project. Accept or push back their feedback per entry.

Never replace the default branch, merge, force-push, delete or remove the original; those are separate user-authorized publication and cleanup decisions after final review.

Everything is ready; inform the user for the final human review.

## Abort and Rollback

At any point before publication, keep the ability to stop using the respawn worktree and revert to the original worktree. Any modifications to the original require the users' approval.

Aborting the respawn follows a strict full-state teardown and reconciliation order:

1. Stop active respawn instances, unmount any overlay mounts, and release ports/sockets.
2. Reconcile the original worktree to exact pre-nuke state: restore drifted previously-clean tracked paths from `refs/ops-nuke/baseline` (never overwrite paths that had pre-existing staged or unstaged edits at freeze from `HEAD`; restore those only from separately saved index/worktree diffs); atomically restore any mutated/missing stateful untracked files via CoW reflink + `rename()` from `baseline-state/`.
3. Before deleting `./agent-surface/ops-nuke/`, confirm with the user whether to retain `ledger.md` (diagnostics, inventory, lessons) or specific salvaged artifacts.
4. Unlock and remove `baseline-state/`, remove the worktree cleanly, and delete the temporary respawn branch & `refs/ops-nuke/baseline`.
