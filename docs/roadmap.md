# Roadmap

This document tracks live open work and admission gates only. Completed milestones and release history live in [CHANGELOG.md](../CHANGELOG.md) and git history.

## Planned targets and admission gate

Four hosts remain under `planned` in `src/registry/targets.json`:

| Target | Current status | Required before implementation |
|---|---|---|
| `amp` | Planned | Probe shared portable roots (`.agents/skills`, `AGENTS.md`) and qualify native MCP/skill loading |
| `auggie` | Planned | Verify current package/CLI format, native discovery, and bounded task execution |
| `crush` | Planned | Verify config schema, non-destructive merge format, and native discovery |
| `warp` | Planned | Keep local CLI and cloud workspace boundaries distinct; qualify real local discovery |

Every new target must clear the loader-first gate before adding an adapter:

1. Check whether the host already imports existing portable outputs (`.agents/skills`, `AGENTS.md`, or sibling MCP configs); skip adding a duplicate adapter if native imports cover the workflow cleanly.
2. Review current upstream package, license, and security advisory status before running the client.
3. Prove real native discovery and one bounded harmless task on the target platform, keeping CLI, desktop GUI, and cloud workspaces as separate evidence claims.

## Open runtime qualifications

- **DSH (`dsh`)**: requalify the skills-only adapter on a fixed build past `CVE-2026-82533` (`< 0.1.2-alpha.1`) before clearing `DSH_REQUALIFY_AFTER_SECURITY_UPDATE`. Keep manual commands, subagents, and MCP deferred until DSH publishes stable file contracts.
- **Windows and Linux per-OS routes**: run native loader checks on real Windows and Linux machines for Zed (`AppData/Roaming/Zed`), Goose (`AppData/Roaming/Block/goose/config`), Cline (`MyDocuments`, `xdg-user-dir DOCUMENTS`, and per-IDE extension guards), Grok Build (`GROK_HOME` and Windows paths), and Trae editions.
- **Unverified GUI and extension surfaces**: qualify Trae international IDE user rules and MCP loading, Trae CN IDE, Trae CLI project agents, Cursor `~/.cursor/rules` global loading, Kiro IDE 1.x, and extension-originated MCP calls in Cline and Kimi Code IDE extensions.
- **Grok Build open checks**: evaluate default `promptMode` (`extend` vs base prompt), bundled `reviewer` `default_fork_context`, and newer builds past `1.0.46`.

## Evaluation lab follow-ups

Open work from [docs/evals/ab05-codex-luna.md](evals/ab05-codex-luna.md) and [docs/contracts/skill-evaluation.md](contracts/skill-evaluation.md):

- **Next benchmark cohort (`ab06`)**:
  - Pass `--ulimit nofile=1024:1024` in Docker attempts so Valgrind runs cleanly on C/C++ heap-safety tasks.
  - Separate safety-refused password/archive cracking tasks from general engineering suites.
  - Measure the Grimoire `v2.1.0` `SEARCH_GET_HINT` and `<= 250`-character line-1 domain triggers on a live cohort.
- **Tracked lab alignment**: add a first-class `dev-grimoire` profile and update the pinned `@openai/codex` version in `evals/arms.py` when running reproducible MCP-enabled cohorts from `main`.
- **Optional contract fields and detector controls**: add `listing`, `pressure`, `steps_done`, and generalized `asset_installed` ledger fields before resuming trigger or pressure-strata cohorts; requalify `evals/detect.py` on `full` profiles across scored hosts and on OpenCode's gateway route.
