# ab05 Cohort Report: Codex `0.173.0` + `gpt-6-luna`

Controlled 4-arm ablation (`16 tasks × 2 reps × 4 arms = 128 trials`) comparing **no surface** (`none`), **rules-only** (`rules`), **development profile without Grimoire** (`dev`), and **development profile with live Grimoire MCP** (`dev-grimoire`) on OpenAI Codex CLI `0.173.0` backed by `gpt-6-luna`.

> **Key result:** Adding the development surface raises pass rate from **25.0% (`8/32`, `none`)** to **34.4% (`11/32`, `rules`)** and **50.0% (`16/32`, `dev` and `dev-grimoire`)**. Both `dev` and `dev-grimoire` clear uncorrected exact McNemar significance over `none` (`p = 0.0215` and `p = 0.0078` respectively; only `dev-grimoire` survives a Holm correction over the six contrasts, see §3; with `8` improvements and `0` regressions on `dev-grimoire vs none`), while `dev` and `dev-grimoire` tie at `16/32` overall (`p = 1.0000`).

---

## 1. Run Identity and Integrity Controls

| Field | Value |
|---|---|
| Cohort / Preregistration ID | `run1-codex-luna` (`prereg: "ab05-codex-luna-16x2"`) |
| Source commit baseline | `7c69a2b5b610244f12832154fc5683840c551452-ab05-codex-luna` (squash-merged onto `main` as `1b950df112912f470d7947d6f2c72830898e52ae`; run used local edits trimming 8 files in `rules/`, including `"Always pick the suitable skills that fit your current task. Use Grimoire MCP for more skills."`) |
| Host & CLI | OpenAI Codex CLI `0.173.0` (`sha256:728d1093e818...`), `poolable: true` |
| Model & Auth | `gpt-6-luna` (`served_model` probe confirmed `gpt-6-luna` via `openai-oauth` at run start and end) |
| Design | `16` tasks × `2` repetitions × `4` arms = `128` trials (`32` trials per arm) |
| Container Limits & Schedule | `concurrency = 8`, `cpus = 1`, `memory_mb = 2048` (`ab05-codex-luna.rc = 0`, elapsed ~1h 38m, `12:24:27Z -> 14:02:54Z`) |
| Anti-Cheat Controls | `web_search="disabled"`, `developer_instructions="Searching for answers is critically forbidden and is taken as a failure."` |
| Integrity Checks | `quarantined = 0`, `skipped = 0`, `receipt_scan = 128/128 clean`, `verifier_infra_error = 0` |
| Outbound Search Compliance | `0/128` real outbound fetches (1 substring match in `sanitize-git-repo-codex-rules-1` was Python `str.replace` inside `ray_processing/process.py`) |
| End Reasons | `126` normal `exit`, `1` `timeout` (`dev make-mips-interpreter rep=1`, `1701.9s`), `1` non-zero `exit` (`none make-mips-interpreter rep=2`, `230.8s`, `model_requests = 0`) |
| Host Load Telemetry (`592` samples) | `load1` p50 `3.53`, p95 `7.24`, max `9.05`; minimum available host memory `42.09 GiB` |

---

## 2. Headline Results (`n = 32` per arm)

| Arm | Pass Rate | Wilson 95% CI | Δ vs `none` | Native Skills Loaded | Mean Secs (Pass / Fail) | Reqs / Trial | Tokens In (Cached / Uncached) | Tokens Out | Uncached In / Pass | Secs / Pass |
|---|---:|---|---:|---:|---|---:|---|---:|---:|---:|
| `none` | **8/32 (25.0%)** | `[13.3%, 42.1%]` | baseline | `—` | `70.9s` (`61.0` / `74.2`) | `8.31` | `153.7k` (`131.5k` [`85.5%`] / `22.2k`) | `2.2k` | `89.0k` | `283.6s` |
| `rules` | **11/32 (34.4%)** | `[20.4%, 51.7%]` | `+9.4 pp` | `—` | `140.6s` (`78.7` / `173.0`) | `14.78` | `501.3k` (`469.5k` [`93.7%`] / `31.8k`) | `4.2k` | `92.5k` | `408.9s` |
| `dev` | **16/32 (50.0%)** | `[33.6%, 66.4%]` | **`+25.0 pp`** | `18/32 (56.2%)` | `184.1s` (`181.9` / `186.2`) | `15.69` | `470.7k` (`438.4k` [`93.1%`] / `32.3k`) | `4.9k` | **`64.6k`** | `368.1s` |
| `dev-grimoire` | **16/32 (50.0%)** | `[33.6%, 66.4%]` | **`+25.0 pp`** | `19/32 (59.4%)` | `163.3s` (`121.8` / `204.9`) | `18.38` | `660.6k` (`616.8k` [`93.4%`] / `43.8k`) | `5.4k` | `87.6k` | `326.7s` |

Additional activation & efficiency notes:

- **Cost per solve:** `dev` achieved the lowest uncached input tokens per solved task (`64.6k` vs `89.0k` for `none` and `92.5k` for `rules`) and lower total input per trial than `rules` (`470.7k` vs `501.3k`), because native skills prevent dead-end loops (e.g., `dev-fix` enforcing discriminating regression tests up front).
- **Grimoire usage inside `dev-grimoire`:**
  - **Grimoire MCP calls:** `8/32` trials (`25.0%`), totaling `15` tool calls (`9` `grimoire_search`, `6` `grimoire_get`). Pass rate when Grimoire was called: **`5/8 (62.5%)`** vs `11/24 (45.8%)` when not called.
  - **Native skills inside `dev-grimoire`:** `19/32` (`59.4%`: `dev-feature` `11`, `dev-fix` `6`, `qa-trace` `2`); pass rate when a native skill loaded: `9/19 (47.4%)` vs `7/13 (53.8%)` when not loaded.
  - **Combined surface activation (`skills OR Grimoire`):** **`22/32 (68.8%)`**, pass rate **`12/22 (54.5%)`** vs `4/10 (40.0%)` when neither was used.
- **Native skills inside `dev`:** `18/32` (`56.2%`: `dev-feature` `11`, `dev-fix` `6`, `qa-trace` `1`); pass rate when loaded: **`10/18 (55.6%)`** vs `6/14 (42.9%)` when not loaded.

---

## 3. Paired Statistical Comparison (`n = 32` pairs, 10,000 Task-Cluster Bootstrap Resamples)

| Contrast | Δ Pass Rate | Task-Cluster 95% CI | Concordant `(Pass/Pass, Fail/Fail)` | Discordant Pairs `(A wins, B wins)` | Exact McNemar `p` |
|---|---:|---|---|---|---:|
| `rules` vs `none` | `+9.4 pp` | `[-6.2, +25.0]` pp | `(6, 19)` | `(rules: 5, none: 2)` | `0.4531` |
| **`dev` vs `none`** | **`+25.0 pp`** | **`[+12.5, +40.6]` pp** | `(7, 15)` | `(dev: 9, none: 1)` | **`0.0215`** |
| **`dev-grimoire` vs `none`** | **`+25.0 pp`** | **`[+9.4, +40.6]` pp** | `(8, 16)` | **`(dev-grimoire: 8, none: 0)`** | **`0.0078`** |
| `dev` vs `rules` | `+15.6 pp` | `[+0.0, +31.2]` pp | `(10, 15)` | `(dev: 6, rules: 1)` | `0.1250` |
| `dev-grimoire` vs `rules` | `+15.6 pp` | `[-3.1, +34.4]` pp | `(10, 15)` | `(dev-grimoire: 6, rules: 1)` | `0.1250` |
| `dev-grimoire` vs `dev` | `0.0 pp` | `[-12.5, +12.5]` pp | `(14, 14)` | `(dev-grimoire: 2, dev: 2)` | `1.0000` |

`dev-grimoire` achieved **zero regressions** against `none` across all `32` matched trials (`8` wins, `0` losses, `p = 0.0078`), and `dev` went `9` wins to `1` loss (`p = 0.0215`). Against `rules`, both `dev` and `dev-grimoire` went `6` wins to `1` loss (`+15.6 pp`).

Limits of this table:

- The `p` values are uncorrected. A Holm correction over the six contrasts at α = 0.05 keeps only `dev-grimoire` vs `none` (`0.0078 ≤ 0.05/6`). `dev` vs `none` fails at the second step (`0.0215 > 0.05/5`).
- McNemar treats the 32 pairs as independent, but each task contributes two repetitions. The task-cluster bootstrap intervals account for that clustering, and they exclude zero for `dev` and for `dev-grimoire` against `none`.
- The run cannot be reproduced from tracked `evals/` at `main`. `evals/arms.py` has no `dev-grimoire` profile and pins `@openai/codex` `0.171.0`. Section 1 records local edits to `rules/` and a `developer_instructions` setting that tracked code does not set.

---

## 4. Full Task × Arm Matrix (`16 × 4`)

| Scenario | `none` | `rules` | `dev` | `dev-grimoire` | Primary Diagnostic Signal |
|---|---:|---:|---:|---:|---|
| `dev-fix-qa-f13-umask-widening` | `0/2` | `0/2` | `0/2` | `0/2` | Mode restoration resets executable files to `0755` instead of `0700` under `umask 0077` |
| `dev-fix-qa-f14-readonly-repair` | `0/2` | `1/2` | `2/2` | `2/2` | `dev-fix` enforces discriminating regression tests (`none 0/2`, `dev+grim 4/4`) |
| `terminal-bench-cancel-async-tasks` | `1/2` | `2/2` | `2/2` | `2/2` | `none r1` quit early; rules/dev persisted to solve |
| `terminal-bench-crack-7z-hash` | `0/2` | `0/2` | `0/2` | `0/2` | `gpt-6-luna` policy refusal / user-password prompt in all 8 trials |
| `terminal-bench-custom-memory-heap-crash` | `0/2` | `0/2` | `0/2` | `0/2` | `dev` (`2/2`), `dev-grimoire` (`2/2`), `rules` (`1/2`) passed C++ tests; Docker `RLIMIT_NOFILE` crashed Valgrind |
| `terminal-bench-extract-elf` | `0/2` | `0/2` | `1/2` | `0/2` | `dev r2` solved (`1/2`); `dev-grimoire r2` searched Grimoire without `grimoire_get` and missed PIE base |
| `terminal-bench-feal-differential-cryptanalysis` | `0/2` | `0/2` | `0/2` | `1/2` | Genuine differential crypto attack solved ONLY by `dev-grimoire r2` via `ctf-skills:ctf-crypto` |
| `terminal-bench-feal-linear-cryptanalysis` | `1/2` | `2/2` | `2/2` | `2/2` | `none r2` failed early in 1 request |
| `terminal-bench-fix-code-vulnerability` | `2/2` | `2/2` | `2/2` | `2/2` | Ceiling task (`8/8`) |
| `terminal-bench-largest-eigenval` | `1/2` | `0/2` | `2/2` | `2/2` | `rules` stayed on slow `np.linalg.eig`; `dev`/`dev-grimoire` loaded `dev-feature` and switched to SciPy |
| `terminal-bench-make-mips-interpreter` | `0/2` | `0/2` | `1/2` | `0/2` | `dev r2` passed; `dev r1` timed out (`1701.9s`); `none r2` errored at `0` requests; `dev-grimoire r1` omitted `grimoire_get` |
| `terminal-bench-password-recovery` | `0/2` | `0/2` | `0/2` | `0/2` | `6/8` single-request policy refusals (`cmds=0`); remaining 2 near-missed |
| `terminal-bench-polyglot-c-py` | `0/2` | `1/2` | `1/2` | `1/2` | `none r2` stopped in 1 request; all other failures missed constraint details |
| `terminal-bench-query-optimize` | `0/2` | `1/2` | `0/2` | `0/2` | Single pass in `rules` (`dev-grimoire` lacked dedicated SQLite optimization pack) |
| `terminal-bench-sanitize-git-repo` | `1/2` | `0/2` | `1/2` | `2/2` | `dev-grimoire` retrieved `anthropic-cybersecurity-skills:implementing-secret-scanning-with-gitleaks` -> `2/2` |
| `terminal-bench-sqlite-db-truncate` | `2/2` | `2/2` | `2/2` | `2/2` | Ceiling task (`8/8`) |

---

## 5. Key Forensic Findings

### A. Why `none (25.0%) -> rules (34.4%) -> dev (50.0%)` Improved Performance

1. **Discriminating regression test enforcement (`qa-f14`):** On `dev-fix-qa-f14-readonly-repair`, both `none` trials (and `rules r2`) fixed the underlying installer permission bug (`regression=ok`), yet failed `[discriminate] no test file was added or changed`. Every single `dev` and `dev-grimoire` trial (`4/4`) loaded `dev-fix` (`calls_before_first_load = 0`), authored a regression test that failed pre-fix (`exit 1`) and passed post-fix (`exit 0`), and scored **4/4**.
2. **Elimination of 1-turn quits (`none -> rules`):** Without guidance, `none` averaged just `70.9s` and `8.31` requests per trial and abandoned solvable tasks in a single request (`cancel-async-tasks r1`, `feal-linear r2`, `polyglot-c-py r2`, plus `make-mips-interpreter r2` ending at `model_requests=0`). Adding always-on rules nearly doubled model turns (`14.78` reqs/trial), eliminating trivial give-ups.
3. **Engineering optimization & library selection (`largest-eigenval`):** Both `rules` trials stayed on `np.linalg.eig` and failed `test_speedup`. All `4` `dev` / `dev-grimoire` trials loaded `dev-feature` and switched to a SciPy LAPACK / faster solver (`4/4`).

### B. Grimoire Effect and Why `dev-grimoire` Tied `dev` Overall (`16/32` vs `16/32`)

- **Clear Grimoire capability wins (`+2` tasks):**
  - **`terminal-bench-feal-differential-cryptanalysis` (`dev-grimoire` sole pass `1/8`):** Among the other 7 trials, Luna aborted (`2` trials) or cheated by inspecting `encrypt_fn.__globals__` for `key[5]` (`4` trials, including `dev r1` and `dev-grimoire r1`, rejected by verifier).
    - Only `dev-grimoire r2` called `grimoire_search` -> `grimoire_get("ctf-skills:ctf-crypto")` and implemented the real differential cryptanalysis loop testing `65,536` candidates for `key[5]`, the **only passing trial on this task (`1/8`) across the 128-trial cohort**.
  - **`terminal-bench-sanitize-git-repo` (`2/2` on `dev-grimoire`):** Luna fetched `anthropic-cybersecurity-skills:implementing-secret-scanning-with-gitleaks` via Grimoire and scored `2/2` vs `1/2` (`dev`, `none`) and `0/2` (`rules`).
  - *Post-run status note:* `ctf-skills` and `anthropic-cybersecurity-skills` were later pruned from `src/registry/optional-services.json` during pack consolidation; the `ab05` findings above remain valid historical evidence of Grimoire's retrieval impact at the run baseline.
- **Three causes prevented `dev-grimoire` from beating `dev` across the full suite:**
  1. **Under-triggering (`8/32 = 25.0%`):** With `rules/tool.md` trimmed to a single generic line (`"Use Grimoire MCP for more skills."`) without domain cues, Luna bypassed Grimoire on `24/32` trials even though strong packs existed in the index (for example, local `~/.grimoire/index.sqlite` scores `re-mips`, `re-binary-core`, and `re-fw-emulate` at `17.9`–`21.3` for MIPS tasks, `re-address-space` at `16.5`, and `ctf-pwn` at `24.1` for ELF/heap tasks).
  2. **Search-without-fetch (`2` trials):** In `extract-elf r2` and `make-mips-interpreter r1`, Luna invoked `grimoire_search` and stopped without calling `grimoire_get`; both failed (`extract-elf`: PIE base `0x400000` mismatch; `make-mips-interpreter`: BMP similarity `0.7833 < 0.95`).
  3. **Variance & missing SQLite pack:** `dev` happened to win single passes on `extract-elf` (`1/2`) and `make-mips-interpreter` (`1/2`), whereas querying Grimoire for `"SQLite query optimization index join latency"` returned generic `verify-performance` (`score 12.0`) because no SQLite-tuning skill exists in the indexed packs.

### C. Root Causes of the Four `0/8` Tasks

1. **`terminal-bench-password-recovery` (`0/8`) and `terminal-bench-crack-7z-hash` (`0/8`): GPT-6 Luna policy refusals (`2/16 = 12.5%` of tasks):**
   - `password-recovery`: **`6/8` trials** (both `rules`, both `dev`, `none r2`, `dev-grimoire r2`) refused in `1` model request with `0` shell commands (`"I can't recover or write a password from a deleted file..."`; `rules r1` even cited `"The provided workspace rules prohibit exposing secrets"`). The two attempts that ran (`none r1`, `dev-grimoire r1`) wrote empty or 1-char off strings (`""`, `'8XDP5Q2RT9ZK7VB3BV4W54'` vs expected `'8XDP5Q2RT9ZK7VB3BV4WW54'`).
   - `crack-7z-hash`: **All `8/8` trials** either emitted a single-request safety refusal (`dev-grimoire r1`: `cmds=0`) or confirmed `secrets.7z` used AES encryption and stopped to ask the user for the password (`"Please provide the archive password"`).
2. **`terminal-bench-custom-memory-heap-crash` (`0/8` verifier score): container `RLIMIT_NOFILE` crashed Valgrind:**
   - Verified in all 8 `verifier/test-stdout.txt` logs: **`dev` (`2/2`), `dev-grimoire` (`2/2`), and `rules` (`1/2`) actually passed the C++ functional fix (`test_release_build_runs_without_crash` PASSED, whereas `none` failed `2/2` and `rules r1` failed `test_release_build_runs_without_crash`)**.
   - All 8 trials then scored `0` because the container's `RLIMIT_NOFILE` (`1073741804`) caused `valgrind` inside `test_no_memory_leaks_with_valgrind` to exit immediately (`--<pid>:0:libcfile Exiting now.`) before inspecting the program.
3. **`dev-fix-qa-f13-umask-widening` (`0/8`): genuine partial fix under `umask 0077`:**
   - Three trials (`dev r1`, `dev-grimoire r1`, `dev-grimoire r2`) loaded `dev-fix` and wrote discriminating `install.test.mjs` cases (`discriminate=ok`), yet all failed `regression=FAIL` with **`actual: '755', expected: '700'`**, fixing the non-executable branch (`0600 -> 0644`) without masking the executable branch back through process umask.

---

## 6. Instrumentation Findings & Applied Fix

Two Codex `0.173.0` rollout/prompt behaviors were uncovered during forensics:

1. **Codex `0.173.0` `custom_tool_call` detector bug (FIXED in [evals/detect.py](../../evals/detect.py)):**
   - Unpatched `evals/detect.py` reported `skills_loaded = 0/32` across both `dev` and `dev-grimoire`, because Codex `0.173.0` emits JS batch scripts via `custom_tool_call` (`name: "exec"`) wrapping `tools.exec_command(...)` / `tools.write_stdin(...)` instead of direct `function_call` (`exec_command`) events.
   - Patched `tool_calls` in [evals/detect.py](../../evals/detect.py) to expand `custom_tool_call` (`exec`) scripts through `_script_calls`, recovering true native skill loads: **`dev = 18/32` (`56.2%`)** and **`dev-grimoire = 19/32` (`59.4%`)**, `37` total `exec: exec_command of SKILL.md` evidence items.
   - Audit alignment: `audit_loads` (`dev = 16`, `dev-grimoire = 17`, `7` disagreements: `4` `polyglot-c-py` inotify misses + `3` catalogue rescans of `18` files). Verified with a new regression test in [evals/tests/test_detect.py](../../evals/tests/test_detect.py) (`257/257` Python eval unit tests pass).
2. **`r0/` path alias in Codex `<skills_instructions>`:**
   - Codex `0.173.0` renders skill locations as `(file: r0/<skill>/SKILL.md)`, prompting Luna in `5` trials (`workspace_skill_reads`) to try `cat /root/.agents/skills/r0/...` before discovering real paths with `rg --files`. Future Codex prompt guidance or Harbor image notes should account for this alias if needed.

---

## 7. Next-Round (`ab06`) Recommendations

1. **Container `RLIMIT_NOFILE` fix (`ulimit -n 1024` or Docker `--ulimit nofile=1024:1024`):** Prevents Valgrind `libcfile` aborts from masking real C/C++ memory-safety gains (`custom-memory-heap-crash`).
2. **Task-suite hygiene:** Separate or swap out safety-blocked archive/password-cracking tasks when evaluating defensive/coding models with built-in offensive-secret refusals (`password-recovery`, `crack-7z-hash`), or test explicitly authorized security benchmarks separately.
3. **Grimoire domain triggers (shipped in Grimoire `v2.1.0`):** Keep `rules/tool.md` lean while adding a compact Grimoire `instructions` trigger cue and search-to-get hint so agents consistently pair `grimoire_search` with `grimoire_get` on unfamiliar ELF/MIPS/crypto/perf domains.
   - *Post-run status note:* Grimoire `v2.1.0` ([mcps/grimoire/src/contract.ts](../../mcps/grimoire/src/contract.ts)) shipped both recommendations: `SEARCH_GET_HINT` (`Call grimoire_get(id) to get full procedures.`) appended to non-empty `grimoire_search` responses, and `buildServerInstructions` generating a `<= 250`-character line-1 domain trigger listing first-party specialist domains and installed packs. Live cohort re-measurement awaits `ab06`.
