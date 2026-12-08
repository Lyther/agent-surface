# Backport review

For a fix that may land in stable trees. The goal is to decide which branches can carry the fix
and what each needs, not to produce a pass/fail verdict from history archaeology.

Upstream's own ceiling on any automated check, from `Documentation/process/backporting.rst`:

> Even a successful build or boot test is not necessarily enough to rule out a missing dependency
> somewhere.

## Six separate questions

Keep these distinct. Collapsing them is what produces confident wrong answers.

1. **Affected range**: which released versions contain the bug? Anchored by `Fixes:`, but the
   `Fixes:` tag is an author's claim, not ground truth.
2. **Target branches**: which supported trees intersect that range? Enumerate them from
   `https://www.kernel.org/releases.json` (`moniker`, `version`, `iseol`), not from memory, and
   refresh local stable mirrors before concluding a tree lacks a fix.
3. **Prerequisite investigation**: what does the patch depend on that an older tree may lack?
   APIs, helpers, struct members, config symbols, earlier commits.
4. **Application**: does it apply, and if not, what is the minimal adaptation?
5. **Build**: does the adapted patch compile on that branch, with a config that includes the code?
6. **Behavioral evidence**: does the bug reproduce before and stop after, on that branch? This is
   the only step that tests the fix rather than the plumbing.

Report each separately. "Applies cleanly" is not "works", and "builds" is not "correct".

## An older branch that needs work is not an excluded branch

An affected branch where the patch does not apply or lacks an API usually gets an **adapted patch
or a prerequisite backport** (Option 3 in `stable-kernel-rules.rst`), not exclusion. Excluding a
supported affected branch needs a stated reason. A mail that names specific series, as every Option 3
backport does, must also cover every newer supported tree, so a 5.10.y backport without 5.15.y is a
defect.

## Option 3 mail review

Check each prepared backport against `process-rules.md` and `lkml-lessons.md` ("Backports (Option 3)"
in both):

- `git show -s --format=%B <upstream-sha>` matches the mail's message except for the upstream-commit
  line and the bracketed note; no trailer dropped, reordered or reworded.
- `From:` is the upstream author; `git cherry-pick` keeps it and the author date.
- The bracketed note says what changed and why, and sits before the backporter's sign-off.
- One mail per stable series, the series named in the subject prefix, each with its own test record.
- The SHA after `commit` is the mainline commit, not a stable or maintainer-tree copy.

## History search gives leads, not answers

`git log -S` / `-G` and `git describe --contains` locate candidates to read. They do not establish
that an API was absent, and must never be wired into an automatic verdict.

- **`git describe --contains` exits 128** for any commit not under a tag (linux-next, maintainer
  trees, post-`-rc` mainline). That is `MISS`, never `PASS`.
- Its output looks like `v6.2-rc1~15^2~3`. Strip at the first `~` or `^`. The result is often an
  `-rc`, and stable branches fork at `-rc`s, so string comparison mis-ranks versions.
- **`-S` matches substrings.** `-S'kfree'` also matches `kfree_sensitive`. Use
  `-S'\bname\b' --pickaxe-regex`.
- **`-S` counts occurrences.** A commit that adds one use and removes another is invisible to it.
  `-G` matches changed lines, signature changes included, at the cost of noise.
- **Neither answers "when was this declared."** They are text queries, not declaration queries.
- **A path filter reports the `git mv` as the introduction**; `--follow` does not compose with the
  pickaxe.
- **Revert-then-reland** makes `--reverse | head -1` return the reverted original.
- `#ifdef`-dual definitions, `static inline` in headers, `__weak`, macros, and `asm-generic`
  fallbacks break the "one defining file" premise.

Enumerating "every identifier this diff adds" by regex does not work either: a few lines of C
yield keywords, parameter names, and string contents as false identifiers.

## What establishes availability

Apply to the target tree and build it; every production stable pipeline does that. Cheaper
approximations, each reported as a lead:

- `make cscope` / `make tags`, then query symbol membership in the target tree.
- `spatch` to express "flag uses of X" as a semantic patch.
- `scripts/check-uapi.sh` for UAPI/ABI compatibility.
- `scripts/checkkconfigsymbols.py` for config symbols absent in range. It runs `git reset --hard`;
  never point it at a tree holding uncommitted work.

## Judging other people's stable lines

Accept every form `stable-kernel-rules.rst` allows (`process-rules.md`, "Stable") and `# 6.1+` or
`# v6.1+`, which names the oldest series as `# 6.1.x` does and is more common (about 880 against 180
mainline commits in v6.18..v7.4-rc6). **An absent annotation is not a defect**: the stable
team derives the range from `Fixes:`. Raise it only with a specific reason to believe the derived
range is wrong, and say what that reason is. Honor `stable+noautosel` when present. For mails you
prepare, follow `lkml-lessons.md` ("Stable line").

## Checks worth running

- **`Fixes:` object exists**: `git cat-file -e <sha>^{commit}`. Without a tree, report `MISS`.
- **`Fixes:` is reachable from the review base**, which you establish and state: the tree this work
  targets, often a subsystem tree, so `origin/master` is not universal.

  ```bash
  # REVIEW_BASE is established explicitly. Do not infer it, and do not fall back.
  git merge-base --is-ancestor <sha> "$REVIEW_BASE"
  ```

  Never derive it from `@{upstream}` or `HEAD`: a tracking branch may be your own feature branch,
  and `HEAD` contains the work under review, so both can report "ancestor" for a commit missing from
  the target. Without an established base, report `MISS`. Non-ancestry is a **lead**, not a verdict:
  the commit may live in an unfetched tree, or history may be rebased or cherry-picked under another
  SHA. Say which you checked.
- **`Fixes:` format**: checkpatch checks length and shape without a tree, but cannot confirm the
  object exists or its summary without one (`tool-invocation.md`).
- The fix is present or queued in every newer supported branch, once the affected range is known.
