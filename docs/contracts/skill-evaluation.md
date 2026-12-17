# Skill Evaluation Contract

This contract defines the evaluation invariants, arm definitions, load detection rules, listing gates, ledger schema, and promotion criteria for the isolated evaluation lab in [evals/](../../evals/README.md).

## Core evaluation invariants

Every retrieval, trigger, and task-outcome evaluation enforces six invariants:

1. **Clean-room install and index**: freeze the source commit, rendered arm tarballs (or Grimoire SQLite index), host CLI versions, models, and container resource caps before scored runs. Run every arm in a fresh `HOME` and workspace, verify actual installed manifests rather than relying on intended flags, and never carry memory or solutions across arms.
2. **Committed held-out and blind fixtures**: write task and query text independently of skill names, hide expected IDs and relevance grades from models, and separate tuning sets from held-out validation sets. Once a labeled set is tuned against, freeze a new held-out set before claiming validation. Retrieval benchmarks and task-verifier cohorts stay separate claims.
3. **Paired arm isolation**: run paired comparisons in seeded group order with matched tools and budgets. Retain every failed, aborted, skipped, quarantined, and `BLOCKED` attempt in the denominator; never drop or silently replace attempts after seeing outcomes.
4. **Host-record load attribution**: determine skill loads strictly from each host's execution record (never from assistant narration). Treat `inotifywait` opens as a cross-check only and record reads of workspace `SKILL.md` files separately as an exposure covariate.
5. **Secret scrubbing before publication**: inject credentials via `cohort.py` stdin and `docker exec -e` only (never in argv, images, tarballs, or ledgers). Scan every attempt and listing capture with `evals/scrub.py` against exact secrets and credential patterns (filtering known placeholders via frozen `--fingerprint` hashes). Quarantine leaks and halt the cohort instead of redacting in place; keep raw receipts private.
6. **Preregistered promotion gates**: freeze hypotheses, arm digests, metrics, thresholds, and stop rules before outcomes. A retrieval hit or skill load proves discovery only; task-benefit claims require official or hidden world-state verifiers. Prefer the smaller, cheaper change when arms are indistinguishable within experiment precision.

## Arm profiles (`evals/arms.py`)

Each arm is rendered into a disposable directory by the production installer (`node src/cli.mjs install --target <host> --scope user --dest <dir> --no-mcps -y`, general sync first followed by category installs) and packed into a deterministic tarball with fixed member `mtime = 1767225600` (`2026-01-01T00:00:00Z`) and gzip `mtime = 0`. Sources are never edited in place; modified profiles render from hard-linked copies. Every installed Claude Code arm receives `.claude/CLAUDE.md` with `@agent-surface/rules.md` via `arms.add_operator_files` because the installer keeps `CLAUDE.md` user-owned.

| Profile | Contents | Role |
|---|---|---|
| `none` | Empty directory (`installed=False`, no operator files) | Baseline without `agent-surface` |
| `rules` | Codex-only `.codex/AGENTS.md` (with `rules/tool.md` removed) + single-entry manifest | Rules-only ablation without skills, agents, or MCP |
| `dev` / `dev-minus-dev-fix` | General sync + `--category development`, with or without `dev-fix` | Development profile outcome ablation |
| `full` / `full-minus-dev-fix` | General sync + `external` + `development,cybersecurity,private`, with or without `dev-fix` | Full non-MCP profile baseline (Description Arm `A`) and outcome ablation |
| `full-descB` / `full-descC` | `full` with single-line descriptions (`<= 200` chars) replaced on `dev-fix`, `verify-test`, and `qa-review` (plus Codex `agents/openai.yaml` `short_description`) | Candidate (`B`: trigger-first) and diagnostic (`C`: what + when) description arms |

`evals/images.py arms` verifies every rendered tarball before a cohort can start (`dev-fix` presence/absence, empty `none`, `dev` subset of `full`, exact single-line diff on `full-descB`/`full-descC`, and exact rule-section diff on `rules`) and writes `arm_sha256` into `arms.json`.

All arms in one `--no-mcps` comparison hold host CLI version, model, Harbor runner (`0.26.0`), resource caps, and scenario instructions constant. MCP-enabled comparisons (such as `ab05`'s `dev-grimoire` arm in [docs/evals/ab05-codex-luna.md](../evals/ab05-codex-luna.md)) treat MCP tool availability as an explicit separate arm factor.

## Load detection (`evals/detect.py`)

Hosts scan installed `SKILL.md` files at startup, so file-open events alone cannot distinguish a load from catalog indexing. Loads are derived from host execution records against `arm-skills.txt`:

| Host | Recorded load signal |
|---|---|
| `opencode` | `skill` tool call (`name` input) for an installed skill, or `read`/`bash` resolving to an installed `<skill>/SKILL.md` |
| `droid` | `Skill` tool call (`skill` input), `Read`/`Execute` resolving to an installed `<skill>/SKILL.md`, or `Script` JS invoking `tools.<Name>({...})` with string-literal arguments (labeled `Script: <Name>`) |
| `claude-code` | `Skill` tool call (`skill` input), or `Read`/`Bash` resolving to an installed `<skill>/SKILL.md` from stream-json `assistant` events |
| `codex` | Shell call in rollout records resolving to an installed `<skill>/SKILL.md`, covering both `function_call` (`exec_command`) and Codex `0.173.0+` `custom_tool_call` (`exec`) V8 JS scripts invoking `tools.exec_command` or `tools.write_stdin` (expanded via `_script_calls`) |

Attribution rules:

- Expand `~`, `$HOME`, recorded working directories, and single leading `cd DIR &&` prefixes. Unresolvable paths count only if `inotifywait` confirms an open after `startup_end`.
- Record skill-tool calls for uninstalled names under `failed_skill_lookups`, never as loads.
- Record reads of non-installed `SKILL.md` files (such as `/app/skills/...` in repository scenarios) under `workspace_skill_reads` as an exposure covariate.
- Record all mismatches between execution records and `inotifywait` under `audit_disagreements` with causes. Expected disagreements (such as cached `Skill` tools in Droid/Claude Code that open no file) do not fail a cell; unexplained disagreements are counted against preregistered limits.
- Qualify each host with the three control tasks under `evals/scenarios/controls/` (`use-by-name`, `use-by-file`, `no-skill`, 2 reps each) whenever host CLI versions, images, or `detect.py` change.

## Listing capture (`evals/listing.py`)

Description arms can compare only skills whose descriptions reach the model intact. Capture runs once per host image and profile on a trivial prompt before the cohort:

- **Capture method**: `opencode`, `claude-code`, and `codex` run through `capture_proxy.py` (which records model request bodies without saving request headers); `droid` reads the "Available skills" reminder from its session transcript.
- **Classification**: each installed skill is marked `surfaced` (plus `truncated` if shortened), `name-only`, or `absent`; host-bundled skills appear under `not_installed_but_listed`.
- **Gate**: exclude any host/skill pair whose description is not `surfaced` untruncated unless truncation is the preregistered factor under test.

## Ledger fields, end reasons, and analysis

`evals/cohort.py` appends one JSONL row per attempt to `ledger.jsonl`, accompanied by `cohort.json` (start/end served-model probes and `poolable` verdict), `order.json`, `hosts.json`, and `arms.json`.

### Written ledger fields (`evals/cohort.py`)

| Group | Fields | Notes |
|---|---|---|
| Cell & run identity | `scenario`, `profile`, `desc_arm`, `host`, `model`, `served_model`, `rep`, `attempt_no`, `prereg`, `purpose` | `served_model` comes from `evals/served.py` start probe; `purpose` (`timing-probe`, `capacity-ramp`) excludes rows from outcome analysis |
| Provenance & caps | `harbor`, `cli_version`, `source_commit`, `arm_sha256`, `image_id`, `cpus`, `memory_mb`, `agent_timeout_sec`, `concurrency` | `harbor` and `cli_version` both null indicate a launch failure |
| Outcome & end state | `started`, `ended`, `harbor_exit`, `exception`, `end_reason`, `output_cap`, `verifier_reward`, `dev_fix_installed`, `timeouts_are_outcomes` | `end_reason` from `evals/endreason.py`: `exit`, `output_cap`, `timeout`, `capacity`, `error`, or `setup_failure`; `output_cap` is populated for `opencode` and null for `codex`, `droid`, and `claude-code` |
| Load attribution | `skills_loaded`, `load_evidence`, `audit_loads`, `audit_disagreements`, `skill_files_scanned`, `workspace_skill_reads`, `failed_skill_lookups` | Written from `evals/detect.py` |
| First-load timing | `first_load_seconds`, `calls_before_first_load`, `first_target_load_seconds`, `calls_before_first_target_load` | Null when nothing loaded or when `target_skill` never loaded |
| Trigger queries | `query_id`, `query_class`, `target_skill`, `split` | Populated for `--queries` runs (`should-trigger`/`near-miss`, `dev`/`held-out`), including `skipped` rows |
| Cost & timing | `tokens_in`, `tokens_cache`, `tokens_out`, `model_requests`, `factory_credits`, `cost_usd`, `seconds_env`, `seconds_setup`, `seconds_agent`, `seconds_verifier`, `seconds_total` | `tokens_in` is total prompt tokens summed across requests (including cache reads/writes on Claude Code and Droid); `cost_usd` is unused (null) |
| Integrity & stops | `receipt_scan`, `scrub_input_echo`, `skipped`, `group_incomplete`, `status`, `hits`, `hit_names` | Quarantine sets `status: "quarantined"` with hit labels only (never matched bytes) |

Optional planned fields not yet emitted by `cohort.py`: `listing` (currently stored per image by `listing.py`), `pressure`, `steps_done`, and generalized `asset_installed` (currently `dev_fix_installed`).

### Attempt classes and `evals/analyze.py`

`python -m evals.analyze --params analysis-params.json --ledger LEDGER.jsonl --out result.json` computes all cohort tables strictly from the frozen parameter file and ledgers (exiting `2` with no output if any row's `arm_sha256`, `desc_arm`, or `dev_fix_installed` disagrees with frozen parameters):

- **Denominators**: launch failures and retried `capacity` ends share up to 3 retries per cell (`-a2`..`-a4`) and are excluded from the denominator; exhausted capacity cells record a `skipped` row (`BLOCKED`, inside the denominator). Setup failures, agent-end failures, verifier failures, `skipped`, `group_incomplete`, and `quarantined` rows stay inside the denominator (`ATTEMPT_CLASSES`), with missing rewards scored as `0`.
- **Metrics and intervals**: per-cell rates (should-trigger recall, near-miss false triggers, misrouting, load rate) with Wilson 95% intervals; paired arm contrasts with two-stage task/query cluster bootstrap intervals; `sq1-o1` per-scenario Newcombe intervals and merged shared-fix readings; target-by-loaded misrouting matrices; median time-to-first-load with load counts; mean cost fields; and labeled sensitivity tables (e.g., dropping quarantined groups or pooling `dev` queries).

## Validity gates and promotion rules

### Validity gates

- **Baseline must fail**: without-asset pilot runs (using separate seeds) must show the failure the asset targets; scenarios above the preregistered baseline pass ceiling are excluded or rebuilt before scored runs.
- **Verifier qualification**: every scenario verifier must score `1` on the reference fix + test, `0` on the untouched state, and `0` on a code-only fix without a discriminating regression test.
- **Step completion**: for staged procedures, check world-state artifacts per step split by body load to catch description-only shortcuts.
- **Pressure strata**: discipline skills run with and without prompt pressure, reported per stratum rather than pooled; refusals count as scored attempts.
- **Held-out counter-rules**: rules added after a failure must be tested on held-out scenarios not used to discover the defect.
- **World-state grading only**: grade repository state, files, hooks, and verifier sandbox execution; reject self-reported agent narration as proof.

### Promotion criteria

| Change type | Promotion requirement (per skill and host) | Fallback |
|---|---|---|
| Description `B` over `A` | Listing gate passes for both arms; held-out `B - A` intervals meet preregistered recall, false-trigger, and confusion margins; no outcome regression | Keep `A` (inconclusive results keep `A`) |
| Description `C` over `B` | `C` beats `B` by the preregistered practical threshold on held-out queries | Operator decision; keep `B` meanwhile |
| Skill body or rule change | Candidate beats current arm by the practical-effect rule on held-out outcome scenarios with zero near-miss regression | Keep current version |
| Cross-host divergence | Host results diverge beyond preregistered margin | Operator decision |

Claims apply only to the tested hosts, CLI versions, models, and scenarios. Editing a description or skill after inspecting outcomes starts a new arm requiring fresh held-out inputs.

## Preregistration fields

Freeze one JSON file before the first scored attempt (amendments are separate files naming the change and reason):

- **Identity**: `id`, `frozen_at`, `contract_commit`, falsifiable `hypothesis`.
- **Artifacts & environment**: `arms` (profile hashes, `source_commit`, description texts), `hosts` (CLI versions, models, Harbor version, caps, gateway output limits, served-model probe), `credentials` decision.
- **Inputs & design**: `scenarios` or `queries` (hashes, `dev`/`held-out` splits from `evals.queries select`), `pilot` settings, `repetitions`, `seeds`, `exclusions`, `input_fingerprints` (`evals.scrub --fingerprint`).
- **Decision & safety**: `metrics`, `thresholds`, `detector` qualification & disagreement cap, `listing` gate outcomes, `stop_rules`, `cost_cap` (cap + reserve per host), `analysis` (`evals/analyze.py` hash + `analysis-params.json`).

## Known deviations and lab limits

- **Pre-import Claude Code rows**: attempts run before `.claude/CLAUDE.md` added `@agent-surface/rules.md` lacked `agent-surface` rules and cannot pool with later rows.
- **Unified `tokens_in`**: older receipts using host-specific prompt token definitions cannot compare across hosts.
- **No-MCP boundary**: `--no-mcps` isolates rule and skill ROI; MCP-dependent effects require dedicated MCP arms.
- **Audit rescans**: rendered-arm runs can trigger post-startup skills-directory rescans in Claude Code and OpenCode; `detect.py` logs each rescan as one disagreement and relies on host execution records.
- **Droid output-cap visibility**: Droid does not emit a distinct output-cap stop reason, so capped Droid runs classify as `error` or `exit`.
