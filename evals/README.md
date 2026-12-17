# Evaluation Lab

Isolated Python lab (`evals/`) that evaluates `agent-surface` rules and skills on real host CLIs (`opencode`, `droid`, `claude-code`, `codex`) through [Harbor](https://github.com/harbor-framework/harbor) `0.26.0` (pinned in `evals/uv.lock`). Each attempt runs in one disposable Docker container from a pinned host image with a pre-rendered arm tarball extracted into `HOME`.

Normative rules for arms, load detection, listing classification, ledger semantics, validity gates, and promotion criteria live in [docs/contracts/skill-evaluation.md](../docs/contracts/skill-evaluation.md). This README documents lab operations and CLI commands.

## Environment requirements

Run cohorts on a dedicated Linux host with Docker and `uv`, never on an operator workstation. Cap `--cpus` and `--memory-mb` on every attempt (each task's `task.toml` supplies defaults unless overridden by CLI flags). The host CLI timeout is set 100 s below the agent timeout so slow attempts end on the host limit before Harbor kills the container.

## Workflow commands

```sh
# 1. Sync a clean source tree (with submodules initialized) and evals/ to the lab host
rsync -a --exclude .git ./ HOST:lab/src/ && git rev-parse HEAD | ssh HOST 'cat > lab/src/.source-commit'
rsync -a evals/ HOST:lab/repo/evals/

# 2. Render and pack arms into reproducible tarballs, verifying profile invariants
cd lab/repo
PYTHONPATH=$PWD python3 -m evals.images arms --src ../src --out ../arms

# 3. Build one pinned base + CLI image per host (tags: sq-host/<host>:<version>)
PYTHONPATH=$PWD python3 -m evals.images build --out ../images

# 3b. Layer scenario Dockerfiles onto host images once (tags: sq-scn/<scenario>:<host>)
PYTHONPATH=$PWD python3 -m evals.images scenarios --host-images ../images/hosts.json --hosts droid \
  --scenario evals/scenarios/dev-fix/qa-f10-launcher-exec-bit

# 3c. Optional: build the NET_ADMIN offline helper image used by Codex attempts
PYTHONPATH=$PWD python3 -m evals.images offline

# 4. Run a seeded cohort (secrets come on stdin as NAME=value lines, never in argv)
cd evals
PYTHONPATH=$PWD/.. uv run --frozen python -m evals.cohort \
  --host-images ../../images/hosts.json --arms ../../arms/arms.json \
  --scenario scenarios/controls/use-by-name --scenario scenarios/controls/no-skill \
  --profiles dev --out ../../out-controls

# 5. Capture host skill listings per host image and profile
cd ..
PYTHONPATH=$PWD python3 -m evals.listing capture \
  --host-images ../images/hosts.json --arms ../arms/arms.json --out ../listing

# 6. Validate and select blind-labeled trigger queries
PYTHONPATH=$PWD python3 -m evals.queries check --candidates cand.jsonl --src ../src --desc-texts desc.json
PYTHONPATH=$PWD python3 -m evals.queries select --candidates cand.jsonl --labels s1.jsonl s2.jsonl \
  --src ../src --desc-texts desc.json --out ../queries

# 7. Scan receipts (or fingerprint known placeholder strings before a freeze)
PYTHONPATH=$PWD uv run --frozen --project evals python -m evals.scrub --fingerprint known.json ../arms
printf 'FACTORY_API_KEY=%s\n' "$KEY" | PYTHONPATH=$PWD uv run --frozen --project evals \
  python -m evals.scrub --known known.json --quarantine ../quarantine ../out-controls

# 8. Analyze ledgers against a frozen parameter file
PYTHONPATH=$PWD python3 -m evals.analyze --params analysis-params.json \
  --ledger ../out-controls/ledger.jsonl --out ../result.json
```

`ledger.jsonl` records one row per attempt; `jobs/` stores Harbor's `result.json`, trajectory, and verifier output.

## Arms and images (`arms.py`, `images.py`)

- **Render path**: `arms.render` runs `node src/cli.mjs install --target <host> --scope user --dest <dir> --no-mcps -y` (general sync first, then each category in the profile). `--no-mcps` writes only non-MCP outputs inside `--dest`, leaving no launchers, hooks, or host-global state to strip.
- **Profiles (`arms.PROFILES`)**: `none` (empty directory, `installed=False`), `rules` (Codex-only `.codex/AGENTS.md` without `rules/tool.md`, plus its single-entry manifest), `dev`, `dev-minus-dev-fix`, `full` (`external` + `development,cybersecurity,private`), `full-minus-dev-fix`, `full-descB`, and `full-descC`. Modified arms render from hard-linked source copies (`external`, `node_modules`, and `mcps` symlinked) so the source checkout is never edited.
- **Operator-managed files**: `arms.add_operator_files` writes `.claude/CLAUDE.md` containing `@agent-surface/rules.md` into every installed Claude Code arm because the installer intentionally leaves `CLAUDE.md` user-owned.
- **Reproducible tarballs (`arms.pack`)**: entries are sorted with `uid=0`, `gid=0`, empty owner names, and fixed member `mtime = 1767225600` (`2026-01-01T00:00:00Z`), wrapped in a gzip header with `mtime = 0`. Member timestamps stay at `2026-01-01` rather than epoch `0` because epoch-0 files triggered full skills-directory rescans in OpenCode and Claude Code.
- **Verification**: `images arms` checks `dev-fix` presence/absence, empty `none` arms, `dev` subset inclusion in `full`, exact single-line description diffs (plus Codex `agents/openai.yaml` `short_description`) when `--desc-texts` is supplied, and exact rule-section diffs for `rules`.

## Scenarios and trigger fixtures

- **Controls (`scenarios/controls/`)**: `use-by-name`, `use-by-file`, and `no-skill` verify load detection and body delivery.
- **QA-history tasks (`scenarios/dev-fix/`)**: `qa-f10-launcher-exec-bit` (pre-fix `8409748`, fix `3e49f8d`), `qa-f13-umask-widening`, and `qa-f14-readonly-repair` (both pre-fix `3cc20e1`, fix `ad6e446`). Each Dockerfile unpacks `environment/app.tar.gz` to `/app` and `/opt/base` under unprivileged user `qa`.
- **QA-history packs and verifier**: `qa-f13` and `qa-f14` fetch the pack revisions pinned in `environment/submodules.txt` for commit `3cc20e1` (omitting opt-in packs unused by those suites), while live arm renders read the current 16 submodules under `external/`. `tests/world.py` (kept identical to `evals/world.py`) runs four offline grading stages (`weakening`, `suites`, `regression`, `discriminate`).
- **Trigger fixture (`scenarios/trigger/`)**: `/app` holds `pocket-ledger`, a small dependency-free Node repo with a documented bug, a skipped test, an uncommitted diff, and zero `SKILL.md` files, so any skill read counts as an installed skill load.

## Gateway, isolation, and credential handling

- **Environment variables**: set `LAB_GATEWAY_URL`, `LAB_NO_PROXY` (covering the gateway), and optional `LAB_BUILD_PROXY` (used for image builds and verifiers via `${LAB_BUILD_PROXY}`) from a private untracked file. Site endpoints are never committed.
- **Secret injection**: pass keys on `cohort.py` stdin as `NAME=value` lines (a bare first line maps to `FACTORY_API_KEY` for Droid). Keys enter containers only via `docker exec -e` and never appear in images, argv, build args, tarballs, or ledgers.
- **Codex forwarder and offline isolation**: Codex forwards its process environment to child commands, so Codex containers receive a placeholder token while a sibling container sharing the network namespace injects `LAB_GATEWAY_KEY` on `127.0.0.1:47613` (and adds `Retry-After: 15` to bare HTTP 429 responses). A `NET_ADMIN` helper container (`sq-host/offline:1`) restricts Codex attempts to the gateway IP/port until verification starts.
- **Served-model probes (`served.py`)**: `cohort.py` probes each host at cohort start and end (`x-litellm-model-name` for gateway hosts; `droid exec -o stream-json` init event for Droid) and records `served_model` and `poolable` in `cohort.json`.
- **Retries, stops, and spend caps**: launch failures (`harbor` and `cli_version` both null) and `end_reason: capacity` share up to 3 retries per cell (`-a2`, `-a3`, `-a4`). Pass `--spend HOST=CAP:RESERVE` for Droid (`factory_credits`) and gateway hosts (`tokens_in + tokens_out`); pass `--timeouts-are-outcomes` on benchmark suites where task timeouts represent task failures rather than host faults.
- **Receipt scrubbing (`scrub.py`)**: `cohort.finish_attempt` and `listing.check_clean` scan every copied trajectory, log, task folder, and archive member for injected secrets and credential patterns. Exact secret matches and non-fingerprinted pattern matches quarantine the directory (`0700`/`0600`), record `status: quarantined`, and stop the cohort.

## Unit tests

Run the offline Python test suite from the repository root:

```sh
uv run --frozen --project evals python -m unittest discover -s evals/tests -t .
```

The tests cover load detection (including Codex `0.173.0+` `custom_tool_call` `exec` scripts), end-reason classification, secret scrubbing, query selection, cohort control flow, and `analyze.py`.
