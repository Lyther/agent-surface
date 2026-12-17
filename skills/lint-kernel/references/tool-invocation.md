# Kernel tool invocation and result semantics

What each tool actually proves, how to invoke it non-interactively, and why its exit code
usually cannot be trusted. Consult this when building a check plan or reporting results.

## The reporting vocabulary

Four states, borrowed from KCIDB (`kcidb-io` v5.3) and KTAP rather than invented here:

| State | Meaning |
|---|---|
| `PASS` | The check executed and found nothing. |
| `FAIL` | The check executed and found a defect. |
| `SKIP` | The check does not apply to this patch (no DMA code, so no DMA check). |
| `MISS` | The check applies but could not run — tool absent, no built tree, no hardware. |

Rollup rule: a `MISS` outranks a `PASS`. A plan containing an unresolved `MISS` never renders
green, and `MISS` never aggregates into an "N/N passed" score. Report the reason inline.

`MISS` blocks the specific claim that check would have supported, not every claim in the review.
A missing sparse blocks "no new type errors"; it does not block "checkpatch is clean".

## Exit codes are not pass signals

The kernel tree says this about its own tooling, in `scripts/checker-valid.sh`:

> sparse happily exits with 0 on error so validate there is none on stderr

Treat a nonzero exit as *the tool broke*, not *a problem was found*, unless the tool is listed
below as having meaningful status. Parse stdout/stderr for findings.

| Tool | Exit on findings | Notes |
|---|---|---|
| `checkpatch.pl` | **1** — meaningful | `--ignore`d types genuinely do not affect status. Exit 2 = not in a kernel tree. |
| `sparse` | 0 always | Needs `CF=-Wsparse-error` to fail the build. |
| `coccinelle`/`spatch` | 0 | Nonzero means the tool crashed, not that it found something. |
| `git range-diff` | 0 always | `--exit-code` is accepted but has **no effect**. Parse the `=`/`!`/`<`/`>` markers. |
| `decode_stacktrace.sh` | 0 always | Silently passes unresolvable frames through. Diff input against output. |
| `faddr2line` | 0 always | Warns to stderr, still returns 0. |
| `kunit.py run` | 0/1 only | An all-skipped run exits **1**. Parse the JSON. |
| `b4 prep --check` | inverted | Exits 1 when checkpatch is *absent*; exits 0 with real errors present. Parse stdout. |
| `scripts/kernel-doc -none` | 0 without `-Werror` | Pass **`-Werror`** (or `KDOC_WERROR=1`) so warnings exit nonzero; runs in `<100ms` without Sphinx. |
| `pahole -C <struct> <obj.o>` | 0 always | Prints **nothing** and exits 0 if debuginfo (`BTF`/`DWARF`) is missing or struct name is absent — empty stdout is `MISS`, never "0 holes". |
| `scripts/bloat-o-meter` | 0 always | Informational symbol byte delta (`old.o` vs `new.o`); parse stdout to quantify optimization claims. |
| `scripts/checkstack.pl` | 0 always | Pipe `objdump -d` into it; parse stdout for frames `>= 1024` bytes. |

## Output filtering destroys exit status

`make htmldocs 2>&1 | grep -E 'warning|error'` reports grep's status, not make's. A build that
died returns whatever grep decided. Either capture first and filter after, or use
`set -o pipefail`, or read `${PIPESTATUS[0]}`. Never let a pipeline swallow the real result.

## Patch checking is not source checking

These are different checks and they do not substitute for one another.

- **Patch mode** (`checkpatch.pl` on a `.patch`/`.eml`, or `-g <rev>`) sees only changed lines and
  can validate commit metadata.
- **Source mode** (`checkpatch.pl -f <file>`) sees the whole file and reports pre-existing style
  you did not introduce. Do not "fix" unrelated findings into your patch.

Critical, and worth stating precisely because the two halves differ:

- **Format checks are local.** SHA length, the `("summary")` shape, and the `BAD_FIXES_TAG`
  family are evaluated by the script itself and work fine with no git tree.
- **Object lookup needs a tree.** Confirming the commit exists and that the quoted summary matches
  it requires git; `$chk_fixes_tag = 0 if ($file)` disables the commit checks on file input, and
  the git lookups return early with no tree.

Two distinct outcomes follow, and they must not be reported as one:

- **No lookup available** — file input, or no git tree. The commit checks are disabled, so nothing
  reports on the SHA at all and a clean run says nothing about it. This is `MISS`, not `PASS`.
- **Lookup attempted, object unresolved** — a tree was reachable but the commit was not found.
  checkpatch says so, e.g. `WARNING:UNKNOWN_COMMIT_ID: Unknown commit id '…', maybe rebased or
  not pulled?`. That is a real finding to investigate — an unfetched tree or rebased history —
  not silence.

In both cases treat SHA *existence* as unestablished. Only the second gives you a diagnostic to
act on.

## Incremental builds silently skip the analyzer

`make C=1` runs the checker only on files that are **actually recompiled**. On an already-built
tree, that is often nothing at all, and the run reports success having checked zero files.

- Use `C=2` to check every source regardless of rebuild state, or
- `touch` the files under review, or
- build into a clean `O=` output directory.

Always report how many files the analyzer actually processed. "sparse: PASS" over zero files is
`MISS`, not `PASS`.

## Per-tool invocation

**checkpatch.pl** — pure Perl, runs standalone, no kernel tree needed for syntax checks; however, validating `Fixes:` commit IDs and titles (`BAD_FIXES_TAG`) requires running where Git can resolve the referenced commit (`--no-tree` outside a kernel Git checkout skips title verification and reports `UNKNOWN_COMMIT_ID`).

```bash
scripts/checkpatch.pl --no-tree --terse --no-summary --show-types --color=never <patch>
```

Never `--fix-inplace` in an automated path; upstream's own warning is "DO NOT USE this flag
unless you are absolutely sure and you have a backup in place". Note that `checkpatch --fix`
is disclosure-triggering under `generated-content.rst`.

**get_maintainer.pl** — native `--json` was added in Linux `v7.2` (fails with `Unknown option: json` on `<=v7.1` and older LTS/stable trees). Use `--json` only on trees that support it; fall back to standard text output (`--no-rolestats` / default flags) on older trees.

```bash
# Deriving recipients (v7.2+ with JSON; drop --json on <=v7.1 / LTS trees):
scripts/get_maintainer.pl --json --status --subsystem <patch>
# Portable text fallback across all kernel versions:
PERL_HASH_SEED=0 PERL_PERTURB_KEYS=0 scripts/get_maintainer.pl --no-rolestats <patch>

# Auditing what MAINTAINERS itself declares, with no history input:
scripts/get_maintainer.pl --no-tree --mpath <MAINTAINERS> --nogit --no-git-fallback \
                          --status --subsystem -f <file>
```

These two invocations answer different questions and are not interchangeable. Git fallback is
**on** by default (`$email_git_fallback = 1`): when no `F:` pattern matches, the script derives
reviewers from history. Those people are often the right audience, so `--no-git-fallback` is for
deliberate MAINTAINERS-only inspection — using it to derive a send list silently shrinks the
audience, sometimes to nothing but LKML. Suppress history input only when you want that, and say
that you did.

A `.get_maintainer.conf` in the tree root is prepended to `@ARGV`, so explicit flags passed
afterwards win over it. Read it anyway before trusting output whose flags you did not fully
specify. Never `--interactive`; it reads stdin.

`--self-test[:sections|patterns|links|scm]` audits MAINTAINERS hygiene and emits parseable
`<file>:<line>: warning: <kind>` lines. It says nothing about whether an address is still alive.

**sparse / smatch** — need a configured, built tree. Invoke with `C=2` so the files under review
are actually processed.

Smatch's cross-function database is **optional**. Smatch runs and reports real findings without
it; building it only widens what it can see across call boundaries. Do not report `MISS` merely
because the database is absent, and do not treat an hours-long database build as a prerequisite.
Report the run normally and note the cross-function limitation separately — for example
"smatch: PASS (12 files), cross-function DB not built, so inter-procedural findings are out of
scope". Checks that genuinely require the database (such as sleeping-in-atomic) are the ones to
mark `MISS`; `CONFIG_DEBUG_ATOMIC_SLEEP=y` is the recommended alternative for that specific case.

**coccinelle** — needs OCaml. `spatch --dir` works without a kernel build. It has no
changed-files mode; loop per file with `M=`.

**KUnit** — the most CI-friendly runtime tool. `kunit.py run --json` emits KernelCI Test-API
format, and `--arch um` is a plain userspace binary that runs in ordinary containers with no KVM.

**KTAP results** — `ok N # SKIP` is a **skipped** test, not a passed one. Counting `ok` lines
inflates the pass rate; parse the directive. Per the KTAP spec, skipped tests do not affect the
parent result.

**lore / public-inbox** — lore.kernel.org is behind an anti-scraper that gates per endpoint and
per user-agent; plain `curl` and `python-requests` get 403 on some paths. For anything that must
be reproducible, clone the archive repositories or use `lei q -f jsonl` rather than scraping.

**b4** — `--offline-mode -n --no-stdin` compose into a deterministic harness. `prep --show-info
<key>` is the structured interface. `send -o <dir>` writes `.eml` files without sending.

**git format-patch / send-email threading** — `git send-email` adds threading headers by default
and, without `--chain-reply-to`, makes every patch reply to the first mail, the cover letter; `b4`
threads the same way. `git format-patch` writes such headers only with `--thread` or `format.thread`,
and send-email leaves it to the user to ensure no `In-Reply-To:` already exists, so leave format-patch
unthreaded for a send-email run. Never `--chain-reply-to` or `--thread=deep`, and never set
`In-Reply-To:` to an earlier version's Message-ID.

### Counting Analyzer Files (`C=2` Verification & 3-State Result Classification)

Kbuild prints `  CHECK   path/to/file.c` for every compilation unit handed to `CHECK` (`sparse` or
`smatch`). Capture output to a file first (preserving `make`'s exit status without tripping
`set -euo pipefail` when `grep` finds zero matches) and distinguish **tool/build invocation failure**,
**zero files checked (`MISS`)**, and **analyzer diagnostic findings (`FAIL`)**:

```bash
log="$(mktemp "${TMPDIR:-/tmp}/checker.XXXXXX.log")"
rc=0
make C=2 W=1 drivers/net/wireless/foo/ > "$log" 2>&1 || rc=$?
checked=$(grep -c '^[[:space:]]*CHECK[[:space:]]' "$log" || true)
# Sparse emits 'warning:' / 'error:'; Smatch emits 'warn:' / 'error:':
diags=$(grep -Ec '(^|[[:space:]])(warn|warning|error):' "$log" || true)
```

Classify cleanly across all four outcomes:
- `checked == 0` -> `MISS (0 files checked — CONFIG disabled, wrong subdir, or warm C=1)` (even if `rc == 0`; if `rc != 0`, report the build/invocation failure alongside `MISS`).
- `diags > 0` -> `FAIL (diags diagnostics across checked files)`.
- `rc != 0` and `diags == 0` -> `MISS` / invocation failure (`make` or analyzer exited non-zero; inspect `$log`, never fold into `PASS` or ambiguous findings).
- `rc == 0`, `checked >= 1`, and `diags == 0` -> `PASS (checked files)`.

### Additional Per-Tool Invocations

**scripts/kernel-doc** — fast per-file comment & export validator without full Sphinx build:

```bash
scripts/kernel-doc -Werror -none path/to/file.c include/linux/foo.h
```

Use full `SPHINXDIRS=<subsys> make htmldocs` when `.rst` files or Sphinx cross-references change.

**pahole (`dwarves`)** — struct layout, cacheline alignment, and UAPI padding-hole verification
(requires `CONFIG_DEBUG_INFO_BTF=y` or `CONFIG_DEBUG_INFO_DWARF*` in `.config`):

```bash
pahole -C my_uapi_struct path/to/file.o
```

Verify output contains `/* size: X, cachelines: Y, members: Z */` and inspect for `/* XXX N bytes hole */`
or trailing `/* padding: N */` on any struct crossing `copy_to_user`, netlink, ioctl, or DMA.

**virtme-ng (`vng`)** — fast local QEMU/KVM runtime verification directly over the built working tree
(turns compile-only fixes into runtime-evidenced fixes eligible for `Cc: stable` when hardware-independent
or testable via `mac80211_hwsim`, loopback/netns, fault injection, or KUnit/kselftest):

```bash
# Run a bounded command inside the freshly built kernel and exit immediately; panic=-1 reboots/exits on oops instead of hanging forever:
timeout 120s vng -r ./vmlinux --append "panic=-1" --exec "dmesg -n 7 && /path/to/repro_or_kselftest"
```

Always wrap `vng` in `timeout` with `panic=-1` in non-interactive runs so a kernel deadlock or panic
does not wedge the harness. Verify `uname -r` / build timestamp inside guest output matches the tree.

**Local `LLVM=1` & 32-bit Cross-Build Probes** — running `make LLVM=1 W=1 <subdir>/` locally catches
distinct uninitialized-path warnings and format mismatches (`%zu` vs `%lu`) at compile time. Note that
subdirectory builds (`make <subdir>/`) prove **compilation coverage only**—they do not run the final
`vmlinux` link or module `MODPOST`, so proving absence of 32-bit `__udivdi3` undefined-symbol link
errors or `MODPOST` export failures requires linking `vmlinux` or building modules (`make` / `make modules`,
e.g. for `i386`/`arm`). Per `lkml-lessons.md`, report clean results in mail notes neutrally
(`"No new W=1 or sparse warnings"`), **never** writing the word `"Clang"` or `"LLVM"` below `---`
where Patchwork/NIPA runs `get_maintainer.pl`.
