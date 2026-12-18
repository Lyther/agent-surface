# Evaluation Lab

Isolated `uv`-managed Python lab (`evals/`) that evaluates `agent-surface` rules and skills on real host CLIs (`opencode`, `droid`, `claude-code`, `codex`) through [Harbor](https://github.com/harbor-framework/harbor) `0.26.0` (`evals/uv.lock`). Each attempt runs inside a disposable Docker container with a pre-rendered arm tarball extracted into `HOME`.

Run cohorts on a dedicated Linux host with Docker and `uv`, never on an operator workstation. Always cap `--cpus` and `--memory-mb` (`task.toml` supplies defaults). Host CLI timeouts sit 100 s below the agent timeout so slow runs exit cleanly before Harbor kills the container.

## Workflow commands

```sh
# 1. Sync a clean checkout (with submodules) and evals/ to the lab host
rsync -a --exclude .git ./ HOST:lab/src/ && git rev-parse HEAD | ssh HOST 'cat > lab/src/.source-commit'
rsync -a evals/ HOST:lab/repo/evals/

# 2. Render reproducible arm tarballs and build pinned host/scenario images
cd lab/repo
PYTHONPATH=$PWD python3 -m evals.images arms --src ../src --out ../arms
PYTHONPATH=$PWD python3 -m evals.images build --out ../images
PYTHONPATH=$PWD python3 -m evals.images scenarios --host-images ../images/hosts.json --hosts droid \
  --scenario evals/scenarios/dev-fix/qa-f10-launcher-exec-bit
PYTHONPATH=$PWD python3 -m evals.images offline # optional NET_ADMIN helper for Codex

# 3. Run a seeded cohort (pass API keys on stdin as NAME=value, never in argv)
cd evals
PYTHONPATH=$PWD/.. uv run --frozen python -m evals.cohort \
  --host-images ../../images/hosts.json --arms ../../arms/arms.json \
  --scenario scenarios/controls/use-by-name --scenario scenarios/controls/no-skill \
  --profiles dev --spend opencode=1000000:50000 --spend droid=100:20 --out ../../out-controls

# 4. Listing capture, blind trigger queries, receipt scrubbing, and analysis
cd ..
PYTHONPATH=$PWD python3 -m evals.listing capture --host-images ../images/hosts.json --arms ../arms/arms.json --out ../listing
PYTHONPATH=$PWD python3 -m evals.queries select --candidates cand.jsonl --labels s1.jsonl s2.jsonl --src ../src --desc-texts desc.json --out ../queries
PYTHONPATH=$PWD uv run --frozen --project evals python -m evals.scrub --fingerprint known.json ../arms
printf 'FACTORY_API_KEY=%s\n' "$KEY" | PYTHONPATH=$PWD uv run --frozen --project evals \
  python -m evals.scrub --known known.json --quarantine ../quarantine ../out-controls
PYTHONPATH=$PWD python3 -m evals.analyze --params analysis-params.json --ledger ../out-controls/ledger.jsonl --out ../result.json
```

Run offline unit tests from the repository root:

```sh
uv run --frozen --project evals python -m unittest discover -s evals/tests -t .
```

## Arms and scenarios

`arms.py` renders each arm via `node src/cli.mjs install --target <host> --scope user --dest <dir> --no-mcps -y` from hard-linked source copies so the checkout is never mutated. Installed Claude Code arms receive `.claude/CLAUDE.md` importing `@agent-surface/rules.md`. Tarballs sort members with `uid=0`, `gid=0`, fixed member `mtime = 1767225600` (`2026-01-01`, avoiding epoch-0 directory rescans in OpenCode and Claude Code), and gzip `mtime = 0`.

Supported profiles are `none`, `rules` (Codex-only `AGENTS.md` without `rules/tool.md`), `dev`, `dev-minus-dev-fix`, `full`, `full-minus-dev-fix`, `full-descB`, and `full-descC`. `images.py arms` verifies profile invariants and records `arm_sha256` in `arms.json`.

`scenarios/controls/` (`use-by-name`, `use-by-file`, `no-skill`) qualifies load detection; rerun all three controls (2 reps each) whenever host CLI versions, images, or `detect.py` change. `scenarios/dev-fix/` (`qa-f10`, `qa-f13`, `qa-f14`) grades real repo fixes offline via `tests/world.py` (kept identical to `evals/world.py`: `weakening`, `suites`, `regression`, `discriminate`). `scenarios/trigger/` runs against `pocket-ledger`, a Node fixture with zero `SKILL.md` files.

## Measurement and integrity rules

Freeze the source commit, arm digests, CLI versions, models, resource caps, and analysis params before scored runs, and run every arm in a fresh `HOME` and workspace. Launch failures and up to 3 retried `capacity` attempts stay outside the denominator; failed, aborted, skipped, `group_incomplete`, and `quarantined` rows stay inside the denominator with missing rewards scored as `0`.

`detect.py` derives skill loads from host execution records against `arm-skills.txt` (including Codex `0.173.0+` `custom_tool_call` `exec` scripts and `write_stdin`), never from assistant prose. `inotifywait` opens act as an audit cross-check only, and reads of workspace `SKILL.md` files are logged separately. Before comparing description arms, `listing.py` captures outbound skill listings (`capture_proxy.py` for OpenCode, Claude Code, and Codex; transcript reminder for Droid) and excludes any host/skill pair whose description is truncated or `name-only` unless testing truncation itself.

Verifiers must grade world state (scoring `1` on fix + test, `0` untouched, and `0` on a code-only fix without a discriminating test). Keep the smaller, cheaper change when arms are indistinguishable within confidence intervals; editing a skill after viewing outcomes starts a new arm needing fresh held-out inputs.

Load gateway vars (`LAB_GATEWAY_URL`, `LAB_NO_PROXY`, optional `LAB_BUILD_PROXY`) from a private untracked file and pass API keys via stdin (`docker exec -e` only; Codex uses a sibling network-namespace forwarder plus optional `NET_ADMIN` offline helper). `served.py` probes `served_model` at cohort start and end (`poolable` in `cohort.json`); pass `--spend HOST=CAP:RESERVE` and `--timeouts-are-outcomes` when timeouts count as task failures. `scrub.py` scans every receipt, log, and archive member: any match or unreadable receipt quarantines the files (`0700`/`0600`), records `status: "quarantined"` in `ledger.jsonl`, and halts the cohort (resuming a quarantined ledger is refused).
