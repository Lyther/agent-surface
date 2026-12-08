---
name: lint-kernel
description: "Use when writing, linting, or reviewing Linux kernel C patches or modules to apply upstream kernel submission and C discipline."
---

## Objective

Lint and prepare Linux kernel C patches, in-tree or out-of-tree modules, to the standard of `Documentation/process/`. This skill is the lint gate; hand the commit and distribution steps to `ship-commit`. Record any unmet constraint or missing optional analyzer explicitly as `MISS`/`not available` without blocking unrelated checks.

## Scope

Apply when the tree has top-level `MAINTAINERS`, `Kbuild` and `Documentation/process/submitting-patches.rst`; or `scripts/checkpatch.pl` and `scripts/get_maintainer.pl`; or a top-level `Makefile` declaring `VERSION =`, `PATCHLEVEL =` and `SUBLEVEL =`; or sources that include `<linux/...>` headers and use kernel idioms (`EXPORT_SYMBOL`, `module_init`, `MODULE_LICENSE`). Otherwise say no kernel lint applies and use the repository's own C tooling.

## References

Read the reference a step names before acting on it. The target tree's own documents outrank both rule files, and a maintainer's explicit request wins for that maintainer's tree.

- `references/process-rules.md`: the `Documentation/process/` rules, condensed with sources.
- `references/lkml-lessons.md`: what maintainers, the stable team and CI taught us beyond those documents.
- `references/backport-review.md`: affected range, target branches, Option 3 mail review.
- `references/finding-discipline.md`: the evidence bar for review findings.
- `references/tool-invocation.md`: what each tool's status and output prove.
- `references/semcode.md`: optional indexed navigation.

## Procedure

1. List the touched `.c`, `.h`, `Kconfig`, and `Makefile` files. For an existing series, check `outgoing/*.patch` instead of the working tree.
2. Select the checks this patch needs (a documentation-only change needs no smatch) and record one state per check: `PASS` (ran, found nothing), `FAIL` (ran, found a defect), `SKIP` (does not apply; say why), or `MISS` (applies but could not run: tool absent, no built tree, no hardware; say why). A `MISS` never counts as a pass or toward an "N/N" score, and it blocks only the claim its check supports: missing sparse blocks "no new type errors", not "checkpatch is clean". The patch states testing in one line; other `MISS` entries stay in your report. A runtime result binds only the patch ID and base it ran on; rerun it after any code change or retarget.

   ```bash
   # Style gate: --strict for new code; add --no-tree for a lone .patch outside a kernel tree.
   # Add --max-line-length=80 for netdev and wireless, whose CI checks at 80 columns.
   # Check a copy of a mail outside the repo: given a git-tracked path, checkpatch reads it as a source file.
   scripts/checkpatch.pl --strict --codespell <file-or-patch>
   # Sparse. C=2 checks every source; C=1 checks only recompiled files, often none on a warm tree.
   make C=2 W=1 <touched-subdir>/
   # Smatch (null derefs, lock imbalance). Its cross-function database is optional and only widens cross-call reach.
   make CHECK=smatch C=2 W=1 <touched-subdir>/
   # Coccinelle semantic patches for kernel anti-patterns.
   make coccicheck MODE=report COCCI=scripts/coccinelle/<area>/<rule>.cocci
   # kernel-doc warnings, when kernel-doc comments change. Capture first so make's status survives the filter.
   make htmldocs > /tmp/htmldocs.log 2>&1; rc=$?
   grep -E 'warning|error' /tmp/htmldocs.log; exit $rc
   ```

   Report how many files each analyzer processed; a pass over zero files is `MISS`. Most of these tools exit 0 with findings (`references/tool-invocation.md`). Build the touched options at `=y`, `=m` and `=n`; netdev also expects `allyesconfig` and `allmodconfig` with `W=1`. Semcode is optional help for repeated lookups, never a prerequisite or a substitute for reading the source.
3. Check every commit in the series against "Commit Message" below. When a review corrects one mail, check every unsent mail for the same defect. Draft the message but never add `Signed-off-by:` or run the sign-off: only the human author certifies the DCO, so hand over the exact `git commit -s -m "subsystem: imperative subject" -m "Body."`.
4. Prepare recipients locally:

   ```bash
   # Against the review base you established (often a subsystem tree; origin/master is not universal).
   git format-patch -M --base=<review-base> --cover-letter -o outgoing/ <review-base>..
   # Keep the defaults: git fallback adds history-derived reviewers that MAINTAINERS alone does not list.
   # Run it per patch, on mails outside git's tracked paths: a tracked path is looked up as a source file.
   scripts/get_maintainer.pl --no-rolestats outgoing/*.patch
   # MAINTAINERS-only inspection, never for deriving recipients:
   #   scripts/get_maintainer.pl --nogit --no-git-fallback outgoing/*.patch
   echo "Proposed: git send-email --to=<maintainer> --cc=<list> outgoing/*.patch"
   ```

   Never run `git send-email` or pipe recipients into it: print the plan and stop; SMTP needs explicit user authorization, and the user runs the send. A root `.get_maintainer.conf` is prepended to the arguments; read it before trusting output. Splice notes below `---` into the exported files; never hand-build a mail. Apply `references/lkml-lessons.md` ("Recipients and CI") before proposing recipients.
5. When the fix may reach stable, answer the six questions in `references/backport-review.md` separately: affected range, target branches, prerequisites, application, build, behavioral evidence. History searches (`git log -S`/`-G`, `git describe --contains`) give leads, not verdicts. An affected branch that needs an adapted patch or a prerequisite is not an excluded branch. Review every Option 3 mail against its upstream message.
6. Before `git format-patch` for a non-trivial logic, lifecycle, or concurrency patch to a public list:
   - Use the `qa-trace` skill again with the error path, not the happy path, as the entry point.
   - Have a fresh agent or reviewer review the patch without the earlier context; if the design survives only with the backstory, it is not ready.
   - For each `(input × concurrent-op)` quadrant no test reaches, state in your report why and how you verified it by inspection.
   - If an earlier version went public, write the vN changelog as a real diff of the design.
   - Classify the bug with `threat-model.rst` itself; route a vulnerability per `references/process-rules.md` ("Security routing"). A bug found with AI assistance is treated as public.
7. Read each check in a subsystem CI reply (Patchwork, `bluez.test.bot`) and answer netdev's AI reviews on the list. A crash inside the test harness is not a kernel finding, but the tests after it never ran (`references/lkml-lessons.md`).
8. Before reporting, apply `references/finding-discipline.md`: each issue needs concrete evidence on at least one execution path, style points are capped and held to a higher bar than correctness, and you never assert authorship or comment on a disclosure trailer. Report in the Output format.

Never push to a branch named `master`, `main`, `linus`, or `next`.

## Checklist

### Style

Fix or justify every checkpatch CHECK, WARNING, and ERROR: tabs 8 columns wide; lines within 80 columns unless breaking them hurts readability (checkpatch warns past 100; netdev and wireless CI at 80); K&R braces; `/* … */` comments outside `tools/`; kernel-doc on exported symbols; no trailing whitespace, DOS line endings, or smart quotes. netdev orders local variables as a reverse xmas tree. For what checkpatch misses (function size, goto labels, allocation and string helpers, flexible arrays, `fallthrough;`, macros, Kconfig, SPDX), see `references/process-rules.md`.

### Correctness

- No mixed pointer/integer arithmetic without an explicit cast and reason.
- Keep `__user`, `__kernel`, `__iomem`, and `__rcu` on every pointer that needs them; act on sparse's warnings.
- Use endianness types (`__le32`, `__be64`) consistently, with no implicit `cpu_to_*` round-trips.
- No sleeping in atomic context against the `gfp_t` flags.
- Release every lock on every exit path; no double lock; document lock ordering.
- Balance `rcu_read_lock`/`rcu_read_unlock`; free an RCU-protected pointer only with `kfree_rcu` or after `synchronize_rcu`.
- No new `BUG_ON`: `WARN_ON_ONCE` plus an error return, and no `WARN*` that user space can trigger easily.
- When a fix checks one call's return value, check every other call of that helper in the file and every caller of a function whose return type changes; reviewers ask about the other call sites.

### Memory and API

- Pair each allocation with the matching free, check for `NULL`, use the tree's overflow-checked size helpers, and unwind through a cleanup pattern or `goto err_*` ladder with no silent leak path.
- Use `strscpy`/`scnprintf`, never `strcpy`/`sprintf`; cross the user boundary only with `copy_from_user`/`copy_to_user`, checking the return.
- Map DMA by lifetime: coherent memory (`dma_alloc_coherent`, `dma_pool`) for long-lived structures the CPU and device share, such as rings; streaming mappings (`dma_map_single`/`dma_map_sg` and the matching unmap) for one-shot transfers. Never DMA to or from stack, static, module-image, vmalloc, or kmap addresses; streaming buffers come from kmalloc or the page allocator.
- Give every `printk` a level (`pr_err`, `dev_err`); rate-limit repeated noise with `*_ratelimited`.

### Build and Modules

- `Kconfig` entries have `help` text, default off unless `kconfig-language.rst` allows otherwise, and a depends-on chain that matches the code; no `select` of unselectable symbols.
- `Makefile` uses `obj-$(CONFIG_FOO)`; build both built-in and as a module when `CONFIG_FOO=m` is meaningful.
- New files start with an SPDX line; new modules declare `MODULE_LICENSE` (modpost errors without it) and `MODULE_DESCRIPTION` (modpost warns).
- No new `EXPORT_SYMBOL` without justification; prefer `EXPORT_SYMBOL_GPL`.

### Concurrency

- A patch touching locking, IRQ context, RCU, atomics, or scheduler hooks needs a `qa-trace` pass before commit (`ship-commit` "Review Once").
- Each added cancel, disable, or barrier needs a producer the caller or core does not already exclude; otherwise drop it and its race claim. Two bitops on the same word are ordered by coherence and need no barrier between them.
- Delete a flag or guard that existing state already implies; prove it through every caller's locking.
- Check any locking claim, yours or a reviewer's, against the target tree's version; lock types change across releases.
- Mark accesses per `tools/memory-model/Documentation/access-marking.txt`: plain C when a lock excludes the access, for init or cleanup, for private data, or with no concurrent store (marking these hides bugs from KCSAN); `READ_ONCE`/`WRITE_ONCE` when an intentional race is load-bearing; `data_race()` when its value is diagnostic, re-validated, or heuristic. Comment each marking's reason, and document the design with `ASSERT_EXCLUSIVE_WRITER`/`ASSERT_EXCLUSIVE_ACCESS`. KCSAN's silence is not correctness, and changing markings only to quiet it fixes nothing.
- Order with commented `smp_*` barriers, never `volatile`.

### Error Paths and Cleanup

When a patch adds or changes `out_*:` labels, `goto err_*`, or `if (failed) cleanup(...)`, run every check below; an "undo" helper is not automatically the inverse of the step it undoes.

- Read the cleanup helper end to end and list every side effect (locks, counters, list mutations, conditional state, the return value's meaning); never infer them from its name: a `*_put_pages` helper may also restore reservations, drop a refcount, or free the object.
- Mirror the file's existing `out_`, `goto err_` and `unwind` patterns instead of inventing one.
- Enumerate the cross-product of every input that selects a path (e.g. `gbl_chg ∈ {0, >0}` × `map_chg ∈ {0, 1}` × `max_hpages ∈ {-1, finite}`); every cell needs a documented cleanup, and "shouldn't happen" is a bug.
- For each cell, walk the cleanup as if each concurrent operation on the same struct (`*_put_pages`, `*_unreserve_pages`, free to buddy, cgroup migration) fires between the failed step and the unwind; it must create no phantom state, such as a reserve count raised after a concurrent free drained the pool.
- Use separate locals per ownership domain when one pointer would span two charges (regular vs reserved, vmalloc vs kmalloc, DMA vs CPU).
- Exercise the new paths with slab and page-allocation fault injection (`Documentation/fault-injection/`) where the code allows.
- Keep severity attached to the bug: if v1 was wrong, v2 has the same severity until proven otherwise.
- Bundle fixes that share the change's charge, failure, or commit window (the same `out_uncharge_*` ladder); a fix in another function ships separately.

## Commit Message

Sources: `references/process-rules.md`. Field lessons: `references/lkml-lessons.md`.

Subject:

- `subsystem: imperative summary` of at most 70-75 characters after any bracketed tags, saying what changes and why; no period, no Conventional Commits prefix (`feat:`, `fix:`), no file name. It becomes the patch's globally unique identifier, so never reuse one. Follow the case the file's `git log --oneline` uses; netdev and wireless take a lowercase verb.
- The version tag counts public sends: after a public v1 and v2, the next public revision is v3, even if an internal v2 was never sent.
- Send a bug present in mainline as one patch to its fix tree (`[PATCH net]`, `[PATCH wireless]`), never one mail per tree: the maintainers resolve merge conflicts. A posting that applies only to a driver tree uses plain `[PATCH]` with `base-commit:` naming that tree.

Body:

- The specific bug and its fix, sized to the patch: what fails, under which condition, then what the change does; two short paragraphs for a small fix. No speculative consequences, code walkthroughs, or history the diff shows.
- Imperative mood; no "this patch", "I"/"we", or past tense for the change. Name the underlying invariant (e.g. "subpool used_hpages accounting"), not one symptom. Self-contained for a reviewer who never saw earlier versions; one problem per patch.
- Wrap at 75 columns; never wrap or split a tag. Cite commits as `12-hex ("oneline summary")`, never a bare SHA.
- How the bug was found and how the fix was tested, in one positive line; net and net-next need the full "Bug fixes" statement of `maintainer-netdev.rst`, including any kernel change or error injection the reproduction needed.
- When a hunk sits under a comment that seems to say the opposite, say in one sentence why it does not contradict it.
- Disclose tool help once, without listing what the tool did: the netdev discovery sentence for net and net-next; "AI assistance was used." as the last note below `---` for wireless and Bluetooth; a closing body line "AI assistance was used." elsewhere. No `Assisted-by:`.

Trailers, in this order with no blank lines between:

- `Fixes: <12-hex> ("oneline")` for bug fixes. Verify the SHA exists and is reachable from the base you actually target; non-ancestry is a lead, and no tree to check is `MISS`. Take the target from `git log -S` on the faulting line, not `git blame` alone: a commit that removes and re-adds the line only moved it, and a restore that runs after the faulting call does not protect it.
- `Reported-by:`, `Closes:`, `Link:` only with real attribution; prefer lore.kernel.org URLs for `Link:`.
- `Cc: stable@vger.kernel.org` only when a backport is intended and the exact patch has runtime evidence; never beside a "not tested" disclaimer. A regression released in the last 12 months needs the tag, so get that evidence or ask the author. Keep it bare with backport facts below `---`, or use the two-line prerequisite form when a clean cherry-pick without an earlier commit would ship a fix that does not fix. Never add `stable+noautosel` by default or flag its absence. Details, Greg Kroah-Hartman's trees included: `references/lkml-lessons.md` ("Stable line"). An unpublished vulnerability uses `stable@kernel.org`, which protects that one address, not the mail.
- `Reviewed-by:`, `Tested-by:`, `Acked-by:` only when real; never invent one.
- `Signed-off-by:` is mandatory (DCO 1.1, `git commit -s`) and certified by a human; an agent never adds it.

Trailers live in the commit object, so correcting one rewrites every later hash and invalidates a prepared series: report trailer problems, never rewrite them silently. An Option 3 backport keeps the upstream message and trailers verbatim, adds the upstream-commit line and a bracketed note, and leaves the sign-off to the human (`references/backport-review.md`).

Below `---`, keep only what a maintainer acts on: test status, runtime results, base or dependency facts, and `Changes in vN:` (never in the body), a brief third-person list of the previous-to-current delta with a lore link to each earlier posting. No defensive caveats.

Keep only the comments the code needs, one line where it fits; prefer one short comment per branch to one long comment above a multi-branch `if`.

Email: plain text through `git send-email`, a new top-level thread per revision, patches replying to the cover letter, trimmed interleaved replies.

## Output

```text
1. Understanding
Subsystem: [drivers/foo, mm/slub, fs/ext4, …]
Patch intent: [one sentence]
Series size: [N patches]; cover letter: [yes / no]

2. Toolchain
checkpatch.pl --strict:  [PASS | FAIL: N CHECK / M WARNING / K ERROR | SKIP: reason | MISS: reason]
make C=2 W=1 (sparse):   [PASS (f files) | FAIL: warnings | MISS: no built tree]
make CHECK=smatch C=2:   [PASS (f files) | FAIL: findings | MISS: no built tree]
  smatch coverage:       [cross-function DB built? if not, inter-procedural findings are out of scope; a run limitation, not a MISS]
coccicheck:              [PASS | FAIL: findings | MISS: ocaml unavailable]
htmldocs (if touched):   [PASS | FAIL: kernel-doc warnings | SKIP: no kernel-doc touched]
Not run: [every MISS with its reason]
Claims blocked by the above: [conclusions left unsupported]

3. Subject and Trailers
Subject:      [subsystem: imperative short description]
Sign-off:     [Signed-off-by present? yes/no; human-certified]
Fixes:        [hex: subject; present? yes/no/n-a; ancestor check PASS/MISS]
Cc stable:    [bare, runtime evidence: … / prerequisite form / no / n-a; backport note below --- if any]
Disclosure:   [netdev discovery sentence / last note below --- / body line / n-a]
Other tags:   [Reported-by, Reviewed-by, Tested-by, Acked-by; real ones only]
Trailer corrections needed: [report only; never rewrite]

4. Distribution Plan (local only, no network)
Patches:    outgoing/0001-…patch  outgoing/0002-…patch  …
Cover:      outgoing/0000-cover-letter.patch
Recipients (proposed by get_maintainer.pl):
  --to:  [maintainer1] [maintainer2]
  --cc:  [list1] [list2] linux-kernel@vger.kernel.org
Send command (not executed; awaiting explicit user authorization):
  git send-email --to=<…> --cc=<…> outgoing/*.patch

5. Blocking Issues (if any)
- [BLOCKER] checkpatch ERROR at <file>:<line> — <issue>
- [BLOCKER] sparse: __user pointer dereferenced without copy_from_user at <file>:<line>
- [MUST-FIX] smatch: lock 'foo' acquired in <fn>, not released on error path <line>
```
