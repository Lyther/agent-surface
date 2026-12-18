---
name: lint-kernel
description: "Use when writing, linting, reviewing, or backporting Linux kernel patches, modules, Kconfig/Makefiles, UAPI headers, or kernel docs—or when triaging LKML/Patchwork/NIPA/Sashiko/LKP feedback—to enforce upstream Documentation/process/ rules, deterministic analyzer semantics, and maintainer-grade kernel C taste."
---

## Objective

Lint, prepare, or review Linux kernel patches and modules (in-tree or out-of-tree) to the standard of `Documentation/process/` and real upstream maintainer scrutiny. This skill is the kernel quality and process gate; hand final commit creation and mail transmission to `ship-commit`. Record every check honestly as `PASS`, `FAIL`, `SKIP`, or `MISS`—never fake a green score over an unrun analyzer.

## Scope & Mode Routing

Apply when the target tree has top-level `MAINTAINERS`, `Kbuild`, and `Documentation/process/submitting-patches.rst`; or `scripts/checkpatch.pl` and `scripts/get_maintainer.pl`; or a top-level `Makefile` declaring `VERSION =`, `PATCHLEVEL =`, and `SUBLEVEL =`; or sources including `<linux/...>` headers with kernel idioms (`EXPORT_SYMBOL*`, `module_init`, `MODULE_LICENSE`) or `.patch`/`.eml` mails targeting such a tree. Otherwise state no kernel lint applies and fall back to the repository's own C tooling.

Route execution by task intent:

- **Mode A — Patch Prep & Pre-Send Gate** (authoring or polishing local commits / `outgoing/*.patch` before posting): run Steps 1 -> 2 -> 3 -> 4 -> 5 (if fix/stable) -> 6 -> 8.
- **Mode B — Incoming Patch / Backport Review** (reviewing an existing diff, lore thread, or Option 3 stable mail without preparing an outgoing send): run Steps 1 -> 2 -> 3 (audit message/trailers without rewriting) -> 5 (if fix/backport) -> 7 (if CI/bot thread) -> 8. Skip Step 4 recipient generation unless auditing recipient coverage.

If **Synapse MCP** is available, query cached subsystem quirks (target review-base branch, line-length/case rules, known dead/bouncing addresses) at startup and persist newly verified maintainer preferences or dead domains back to Synapse.

## References

Read the reference a step names before acting on it. The target tree's own `Documentation/` outranks general summaries, and a maintainer's explicit instruction wins for that maintainer's tree:

- `references/process-rules.md`: `Documentation/process/` & subsystem/UAPI/portability rules, condensed with sources.
- `references/kernel-taste.md`: Bad vs. Mediocre vs. Solid Good-Taste kernel C idioms (`cleanup.h`, `devm_*`, `__counted_by`, error pointers, UAPI holes, netdev/wireless/mm sharp edges).
- `references/lkml-lessons.md`: field lessons from maintainers, stable, and subsystem CI beyond `Documentation/process/`.
- `references/backport-review.md`: six distinct backport questions, `Fixes:` ancestry, and Option 3 mail review.
- `references/finding-discipline.md`: evidence bar, subjective-point cap, and review phrasing discipline.
- `references/tool-invocation.md`: exact non-interactive invocations, exit-code traps, and `PASS`/`FAIL`/`SKIP`/`MISS` semantics.
- `references/semcode.md`: optional indexed call/type/commit navigation for multi-lookup sessions.

## Procedure

1. **Establish Base & Inventory Scope**:
   - Explicitly identify `REVIEW_BASE` (often a subsystem tree such as `wireless`, `wireless-next`, `net`, `net-next`, `mm-unstable`, or `tip`—`origin/master` is not universal; never infer from `HEAD` or `@{upstream}`).
   - List touched `.c`, `.h` (noting `include/uapi/`), `Kconfig`, `Makefile`, `.rst`, `.yaml` (DT bindings), and selftest/KUnit files. For an exported series, inspect a copy of `*.patch` **outside** git's tracked paths so tools do not misread patches as tracked source files (`references/tool-invocation.md`).

2. **Run Applicable Deterministic Checks (`PASS` | `FAIL` | `SKIP` | `MISS`)**:
   - Select checks matching touched surfaces (docs-only skips Smatch; UAPI/wire struct edits add `pahole` and `check-uapi.sh`).
   - Record one state per check: `PASS` (ran on `>= 1` target file, 0 findings), `FAIL` (ran, defect found), `SKIP` (inapplicable; state why), `MISS` (applies, could not run; state why). `MISS` outranks `PASS`, never folds into `"N/N"`, and blocks only the specific claim that check supports. Bind exact build/runtime results to `(tested tree/commit SHA or exact patch SHA-256, REVIEW_BASE)` and expire them on any code edit or rebase (retain `git patch-id --stable` only for cross-revision correspondence, since it strips whitespace inside string literals).

   ```bash
   # 1. Style & patch metadata gate (run on exact exported patches in a fresh scratch dir $OUT_DIR outside repo, or -g <rev>; never -f on dirty whole file to chase unrelated legacy warnings; add --max-line-length=80 for netdev/wireless/bluetooth NIPA).
   scripts/checkpatch.pl --strict --codespell --show-types --color=never "$OUT_DIR"/0001-*.patch

   # 2. Sparse (C=2 forces check even on warm tree; set -euo pipefail-safe 3-state check: rc!=0 invocation error vs 0 CHECK -> MISS vs diagnostics -> FAIL).
   sparse_log="$(mktemp "${TMPDIR:-/tmp}/sparse.XXXXXX.log")"; rc=0
   make C=2 W=1 <touched-subdir>/ > "$sparse_log" 2>&1 || rc=$?
   checked=$(grep -c '^[[:space:]]*CHECK[[:space:]]' "$sparse_log" || true)
   diags=$(grep -Ec '(^|[[:space:]])(warning|error):' "$sparse_log" || true)

   # 3. Smatch (note whether smatch_data.db exists; absent DB limits inter-procedural reach, not a MISS; classify rc, checked, and warn:/error: separately).
   smatch_log="$(mktemp "${TMPDIR:-/tmp}/smatch.XXXXXX.log")"; rc=0
   make CHECK="smatch -p=kernel" C=2 W=1 <touched-subdir>/ > "$smatch_log" 2>&1 || rc=$?
   checked=$(grep -c '^[[:space:]]*CHECK[[:space:]]' "$smatch_log" || true)
   diags=$(grep -Ec '(^|[[:space:]])(warn|warning|error):' "$smatch_log" || true)

   # 4. Coccinelle (scope with M=<touched-subdir> so spatch does not scan the entire tree).
   make coccicheck MODE=report M=<touched-subdir>

   # 5. Fast kernel-doc gate when /** comments or exported APIs change (-Werror gives real exit code); run SPHINXDIRS=<dir> make htmldocs when .rst files change.
   scripts/kernel-doc -Werror -none <touched-c-or-h-files>

   # 6. Struct layout / padding holes & size/stack delta (when touching UAPI/wire structs, perf patches, or large locals).
   pahole -C <struct_name> <path/to/obj.o>
   scripts/bloat-o-meter <old.o> <new.o>
   ```

   - Build touched Kconfig symbols across `=y`, `=m`, and `=n` (plus 32-bit or `LLVM=1` cross-checks when touching 64-bit math, format strings, or inline asm; netdev expects `allyesconfig`/`allmodconfig` `W=1`). Where `virtme-ng` (`vng`) or `kunit.py run --arch um` is available, capture real boot/KUnit/Lockdep/KASAN runtime evidence (`references/tool-invocation.md`).

3. **Audit Code Quality, Taste & Commit Message**:
   - Evaluate every hunk against **Checklist** below AND **`references/kernel-taste.md`**: flag not only outright bugs, but fragile `devm_*` lifetimes, `cleanup.h` + `goto` mixing, misordered `__counted_by` writes, unzeroed UAPI padding holes, stale `skb` pointers across `pskb_may_pull`, and data shapes that can be simplified.
   - Audit every commit in the series against **Commit Message** below (when fixing one mail in a series, check sibling unsent mails for the same flaw).
   - **DCO Boundary**: Draft commit messages cleanly, **never** add `Signed-off-by:` or execute `git commit -s` on behalf of a human; hand over the exact `git commit -s -m "..." -m "..."` command. Never rewrite existing commit trailers silently (rewriting trailers mutates all downstream SHAs).

4. **Prepare Local Distribution Plan (`Mode A` Only — Zero Network Send)**:

   Export into a **fresh empty temp directory** every time—never reuse an existing `/tmp/outgoing` directory whose leftover `*.patch` files or unedited cover-letter templates get swept into wildcards:

   ```bash
   OUT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/outgoing.XXXXXX")"
   # Export provisional or final certified commits and capture exact exported filenames:
   mapfile -t PATCHES < <(git format-patch -M --base="$REVIEW_BASE" -o "$OUT_DIR" "$REVIEW_BASE"..)
   # Add --cover-letter only for multi-patch series, and pass only the exact patch files (never unedited templates or stale globs) to checkpatch/get_maintainer:
   PERL_HASH_SEED=0 PERL_PERTURB_KEYS=0 scripts/get_maintainer.pl --no-rolestats "${PATCHES[@]}"
   ```

   - **Two-Phase Certification Lifecycle**: (a) Inspect provisional patches in a fresh `$OUT_DIR` (via `git format-patch "$REVIEW_BASE"..` for committed unsigned series, or `git diff HEAD > "$OUT_DIR/working-tree.diff"` for uncommitted working-tree/staged changes before committing), (b) hand off human DCO `Signed-off-by:` and disclosure review to the human author (for uncommitted changes, print the exact `git commit -s` command; for existing commits, note needed trailer edits without rewriting SHAs silently), (c) after human certification, **regenerate the final series into a new empty directory** and re-run `checkpatch.pl` and `get_maintainer.pl` on the exact regenerated patch filenames.
   - Apply `references/lkml-lessons.md` ("Recipients and CI"): drop known dead/bouncing domains (`@codeaurora.org`), split series with disjoint maintainer sets, check lore/`lei` for colliding in-flight series authors to Cc, and keep `"Clang"`/`"LLVM"` out of notes below `---`.
   - Print the proposed `git send-email --suppress-cc=self --to=... --cc=... <exact-final-patch-files>` command and **stop**; never run `git send-email`.

5. **Stable & Backport Evaluation (When Fixing a Bug or Reviewing Option 3)**:
   - Answer all six questions in `references/backport-review.md` distinctly (`Affected range`, `Target branches` from `releases.json`, `Prerequisites`, `Application`, `Build`, `Behavioral evidence`). Treat `git log -S`/`-G` and `git describe --contains` strictly as leads, never automatic verdicts. Diff any Option 3 mail against `git show -s --format=%B <upstream-sha>`.

6. **Adversarial Pre-Post Gate (Non-Trivial Logic, Lifecycle, or Concurrency in `Mode A`)**:
   - Invoke `qa-trace` (Targeted Trace posture) starting from the **error/unwind path and concurrent callback**, not the happy path.
   - Dispatch a cold zero-history reviewer subagent without your authoring backstory; if the patch looks unsafe without oral excuses, fix the code or comments/changelog first.
   - Document verification for every `(input × concurrent-op)` cell tests cannot reach.
   - Classify security impact directly against `Documentation/process/threat-model.rst` and route per `references/process-rules.md` ("Security routing"; AI-assisted discoveries are treated as public).

7. **CI & Automated List Review Triage (When Inspecting List Replies)**:
   - Inspect every check in Patchwork / NIPA / `lkp@intel.com` / `bluez.test.bot` and prepare technical inline responses to netdev's `Sashiko` AI reviews. Distinguish harness crashes from kernel bugs while remembering tests scheduled after a harness crash never executed (`references/lkml-lessons.md`).

8. **Apply Finding Discipline & Emit Report**:
   - Filter every finding through `references/finding-discipline.md`: concrete execution-path evidence for defects, strict neighbour comparison and `<= 3` cap (phrased as code questions) for non-blocking taste/style suggestions, zero authorship speculation, and zero complaints about disclosure trailers. Never push to `master`, `main`, `linus`, or `next`.

## Checklist

### Style & Subsystem Idioms

- Resolve or justify every `checkpatch.pl --strict` item: 8-col tabs; 80-col limit for netdev/wireless/bluetooth CI (100-col hard ceiling elsewhere only when wrapping hurts readability); K&R braces; `/* ... */` comments outside `tools/`; kernel-doc on exported symbols with `Return:`; reverse xmas tree locals for netdev/wireless. See `references/process-rules.md` and `references/kernel-taste.md` for what checkpatch misses.

### Correctness, Types & Portability

- Preserve `__user`, `__kernel`, `__iomem`, `__percpu`, and `__rcu` annotations and `__le*`/`__be*` endian types; zero `sparse` warnings.
- Match `gfp_t` flags to transitive execution context (no `GFP_KERNEL`, mutexes, or `copy_from_user` under spinlock, BH/IRQ, or `rcu_read_lock`).
- Balance locks and RCU read sections across all exit paths; free RCU objects only via `kfree_rcu*()` or after matching grace period (`synchronize_rcu`/`synchronize_srcu`).
- No new `BUG_ON`/`VM_BUG_ON`; use `WARN_ON_ONCE` + error recovery, and `pr_warn_once`/`*_ratelimited` for user-triggerable paths.
- Use `<linux/math64.h>` for 64-bit division (`no __udivdi3` on 32-bit); keep stack frames `< 1024` bytes; exact printk format types (`%zu`, `%pap`, `%pad`, `%pe`, never raw `%p` or `%px`).
- Check **all** sibling call sites of a helper in the file and all callers when changing return semantics.

### Memory, Lifetimes & API (`references/kernel-taste.md`)

- Overflow-safe allocations (`kzalloc_flex` for `v7.0+` flex-array structs, `kzalloc_obj*` for `v7.0+` fixed-size objects/arrays, or `struct_size` / `kcalloc` for `<v7.0` and backports), no OOM `printk`; assign `__counted_by` length *before* indexing flex-array elements.
- Never mix `cleanup.h` (`__free`/`guard`) with `goto` unwind in the same function; always initialize `__free` variables at declaration.
- Verify `devm_*` lifetimes never race manual `remove()` teardown or back reference-counted `struct device`/`net_device`/`wiphy`/`cdev` objects.
- `strscpy`/`scnprintf` over `strcpy`/`strncpy`/`strlcpy`/`sprintf`; check `copy_from_user`/`copy_to_user`; zero UAPI structs (`memset`) and validate `flags`/`reserved == 0` (`pahole` hole check).
- Match DMA API to lifetime (`dma_alloc_coherent` vs streaming `dma_map_*` from DMA-able kmalloc/page memory—never stack, static, or `vmalloc`).

### Build, Kconfig & Modules

- `Kconfig`: `help` text, default off unless justified, accurate `depends on`, no invalid `select`.
- `Makefile`: `obj-$(CONFIG_FOO)` tested across `=y`, `=m`, `=n`.
- Top-line `SPDX-License-Identifier:`; modules carry `MODULE_LICENSE` and `MODULE_DESCRIPTION`; justify any new `EXPORT_SYMBOL_GPL`.

### Concurrency & Memory Model

- Require a `qa-trace` pass on locking, IRQ, RCU, atomic, workqueue/timer teardown, or scheduler changes.
- Every added barrier (`smp_*`, always commented—never `volatile`), `cancel_*_sync`, or lock must name the real concurrent producer not already excluded by callers; verify lock types against the exact target kernel version.
- Follow `tools/memory-model/Documentation/access-marking.txt`: keep lock-protected/init/private accesses plain C so KCSAN can catch bugs; `READ_ONCE`/`WRITE_ONCE` for load-bearing lockless accesses; `data_race()` for diagnostic/heuristic reads; document invariants with `lockdep_assert_held` / `ASSERT_EXCLUSIVE_WRITER`.

### Error Paths & Unwind Cross-Product

- Read every cleanup helper end-to-end for hidden side effects (refcounts, reservations, list removals, return values)—never trust helper names.
- Mirror the file's local unwind idiom; use separate pointer variables per ownership/charge domain.
- Enumerate the full `(input-branch × concurrent-operation)` matrix across failed step -> unwind so no cell leaks, double-uncharges, or leaves phantom state; exercise with fault injection (`Documentation/fault-injection/`) where practical.

## Commit Message

Sources: `references/process-rules.md` & `references/lkml-lessons.md`.

- **Subject**: `subsys: imperative summary` (`<= 70-75` chars excluding `[PATCH ...]` prefix; no trailing period, no `feat:`/`fix:`, no file paths, globally unique per patch; match file `git log --oneline` verb case—lowercase for netdev/wireless, capitalized sentence for `tip`). Count only public postings in `vN`; single fix mail to target fix tree (`[PATCH net]`, `[PATCH wireless]`), or plain `[PATCH]` + `base-commit:` for driver trees.
- **Body**: Imperative mood, wrapped at 75 columns (never wrap tags or quotes), no `"this patch"` / `"I"` / `"we"`. State the violated invariant, trigger condition, user-visible impact, and fix concisely (two short paragraphs for a small fix; quantify perf/size deltas via benchmarks/`bloat-o-meter`). Explain any hunk sitting under a seemingly contradictory comment in one sentence. Include one terse positive testing line (`"Compile-tested only."` or exact QEMU/`vng`/KUnit/hwsim result; full discovery + repro statement for `net`/`net-next`). Disclose AI tool help once in the subsystem's preferred slot (`netdev` discovery sentence; `wireless`/`Bluetooth` `"AI assistance was used."` as last note below `---`; closing body line elsewhere; no `Assisted-by:`).
- **Trailers** (contiguous block, exact order, zero blank lines):
  1. `Fixes: <12-hex> ("oneline")` — located via `git log -S` causal origin (not blind `git blame` code motion) and verified reachable from `REVIEW_BASE` (`git merge-base --is-ancestor`).
  2. `Reported-by:` + `Closes:` / `Link:` (real public lore/tracker URLs only).
  3. `Cc: stable@vger.kernel.org` — keep authoring conventions, incoming review, and upstream `stable-kernel-rules.rst` distinct: for **authored patches (`Mode A`)**, add `Cc: stable@vger.kernel.org` only when a backport is intended AND runtime evidence exists for the exact patch (`references/lkml-lessons.md`; mind Greg KH tree expectations, prerequisite `# <ver>: <12-hex>: <subject>` form when clean cherry-pick compiles brokenly, and `stable@kernel.org` for unpublished security fixes; never default to `stable+noautosel`); for **incoming patch review (`Mode B`)**, accept all valid `stable-kernel-rules.rst` forms and missing annotations (`references/backport-review.md`).
  4. Real `Reviewed-by:` / `Tested-by:` / `Acked-by:` / `Co-developed-by:` (each `Co-developed-by:` paired immediately with its `Signed-off-by:`).
  5. Final `Signed-off-by:` — certified and added **solely by the human submitter**.
- **Below `---`**: Actionable maintainer notes only (runtime/test matrix, base/in-flight conflict merge guidance, checked backport context note, third-person `Changes in vN:` with lore links). Zero defensive fluff, zero `"Clang"`/`"LLVM"` strings that trip `K:` regexes.

## Output

```text
1. Understanding & Mode
Mode:         [A: Patch Prep | B: Incoming Review / Backport Audit]
Subsystem:    [drivers/net/wireless/..., mm/hugetlb, kernel/locking, ...]
Review base:  [<explicit tree/branch @ commit> | unestablished -> MISS]
Patch intent: [one sentence]
Series size:  [N patches]; cover letter: [yes / no / n-a]

2. Deterministic Toolchain
checkpatch.pl --strict:  [PASS | FAIL: N CHECK / M WARN / K ERR | SKIP | MISS: reason]
sparse (make C=2 W=1):   [PASS (f files) | FAIL: warnings | MISS: reason]
smatch (make C=2):       [PASS (f files) | FAIL: findings | MISS: reason]
  smatch cross-fn DB:    [present | absent (intra-file scope only; limitation, not MISS)]
coccicheck (M=subdir):   [PASS | FAIL: findings | SKIP | MISS: reason]
kernel-doc / htmldocs:   [PASS | FAIL: warnings | SKIP: untouched | MISS: reason]
pahole / bloat / runtime:[PASS (details: holes=0, delta=..., vng/KUnit=...) | SKIP | MISS]
Not run (MISS):          [every MISS + exact reason]
Claims blocked:          [exact conclusions left unsupported by MISS items]

3. Taste, Subject & Trailers
Code taste:   [SOLID | ELEVATE (<=3 neighbour-checked questions) | DEFECTIVE (lifetime/cleanup/UAPI)]
Subject:      [subsys: imperative summary (len, case, tree prefix check)]
Sign-off:     [present & human-certified? yes/no]
Fixes:        [12-hex ("summary") | n-a; object & REVIEW_BASE ancestry: PASS/FAIL/MISS]
Cc stable:    [bare + runtime proof / prerequisite form / omitted (compile-only) / n-a]
Disclosure:   [netdev body / wireless below --- / closing body line / incoming-mail n-a]
Other tags:   [verified tags only; report needed trailer fixes without silent rewrite]

4. Distribution Plan (Mode A local only; omit in Mode B unless auditing recipients)
Patches:      $OUT_DIR/0001-... (fresh empty dir; regenerate & re-validate exact files after human git commit -s)
Recipients:   --to: [...]  --cc: [...] (dead domains scrubbed; in-flight authors checked)
Proposed cmd (NOT executed — human runs on exact regenerated final patches after git commit -s):
  git send-email --suppress-cc=self --to=... --cc=... "$OUT_DIR"/0001-*.patch

5. Findings
- [BLOCKER / MUST-FIX] <file>:<line> — <concrete execution-path proof & minimal invariant fix>
- [TASTE / QUESTION (max 3)] <file>:<line> — <specific code question grounded in surrounding file>
```
