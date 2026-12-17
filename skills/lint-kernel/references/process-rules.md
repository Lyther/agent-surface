# Kernel process rules

The author-facing rules of `Documentation/process/` and `Documentation/maintainer/modifying-patches.rst`,
condensed and checked against a v7.4-cycle tree (December 2026). Each bullet cites `[document: section]`.
Read the target tree's copy before relying on a bullet: these documents change, and a subsystem's
`maintainer-*.rst` or MAINTAINERS `P:` profile overrides the general text. What maintainers and CI
taught us beyond these documents is in `lkml-lessons.md`.

## Changelog and patch shape

- Describe the problem and its user-visible impact (oops, hang, corruption, regression; a trimmed log
  helps), then the fix, in plain English and imperative mood. The changelog stands alone: summarize the
  discussion or report behind it, and put the URL in `Link:` or `Closes:`. Quantify optimizations and
  name their costs. [submitting-patches: Describe your changes]
- Refer to a commit by at least 12 hex characters and its summary: `1234567890ab ("subsys: summary")`.
  [submitting-patches: Describe your changes]
- One logical change per patch. A series builds and runs after every patch. Write "this patch depends on
  patch X" when it does. Never change code in the patch that moves it. [submitting-patches: Separate your changes; 5.Posting]
- A patch from analysis says what the bug is, how a running system reaches it, its effect, how it was
  found (tools included), the version it was found on (latest release or recent linux-next), why the
  fix is correct, and how it was build- and run-tested. [researcher-guidelines]
- Run `checkpatch.pl` and be able to justify each remaining violation; skip a suggestion that makes the
  code worse. [submitting-patches: Style-check your changes; 5.Posting]

## Subject, notes and base

- `[PATCH vN m/n] subsys: summary phrase`. The bracketed tags (`vN`, `RFC`, `RESEND`, a tree) are not
  part of the summary phrase, which is at most 70-75 characters, says what changes and why, names no
  file, and becomes the patch's globally unique identifier: never one phrase for a whole series.
  [submitting-patches: Subject Line]
- Body order: a `From:` line first when the sender is not the author, the changelog, trailers, `---`,
  notes that must not reach the commit (the version-to-version changelog among them), diffstat, diff.
  [submitting-patches: From Line, Explanation Body, Commentary]
- Name the base with `git format-patch --base`, on mainline or the tree in the MAINTAINERS `T:` entry.
  [submitting-patches: Providing base tree information]

## Tags

- `Fixes: <12+ hex> ("summary")` names the commit a bug fix repairs; never split it across lines.
  [submitting-patches: Using Reported-by:, …, Fixes:]
- `Closes:` points at the public report (list archive or public tracker) a fix resolves, `Link:` at
  useful background the commit lacks; never a private tracker or a dead URL. [submitting-patches: Describe your changes; 5.Posting]
- `Reported-by:` is for bug reports and is normally followed by `Closes:`; `Suggested-by:` credits the
  idea. [submitting-patches: Using Reported-by:, …]
- `Acked-by:` comes from people responsible for or involved with the code, usually a maintainer. Carry
  received `Reviewed-by:` and `Tested-by:` into later versions; after a substantial change drop them and
  say so below `---`. [submitting-patches: When to use Acked-by:, …; Using Reported-by:, …]
- Every tag except `Cc:`, `Reported-by:` and `Suggested-by:` needs the named person's explicit
  permission. Those three need only implicit permission: the person contributed under that name and
  address (lore or commit history) and, for the last two, reported or suggested in public.
  [submitting-patches: Tagging people requires permission]
- Each `Co-developed-by:` is followed directly by that person's `Signed-off-by:`; the submitter signs
  last. [submitting-patches: When to use Acked-by:, Cc:, and Co-developed-by:]

## Sign-off and tool use

- `Signed-off-by:` certifies DCO 1.1 under a known identity. The chain records the real route, the
  first entry being the primary author. [submitting-patches: Sign your work]
- AI agents MUST NOT add `Signed-off-by:`. The human submitter reviews the AI-generated code, checks
  licensing (GPL-2.0-only compatible, SPDX identifiers), signs, and takes full responsibility. [coding-assistants]
- An AI assistant that finds and fixes bugs MUST: read the whole process documentation, not keyword
  hits; note the commit ID; for a non-trivial bug, attempt a reproducer and stop if the bug looks wrong;
  write the fix; verify it with the reproducer or a full re-analysis, with no new build warnings and a
  clean checkpatch; commit it with a detailed message and `Fixes:` but no sign-off; find recipients with
  `get_maintainer.pl`; say explicitly what could not be done (not built, not tested, no reproducer);
  classify it with `threat-model.rst` and leave the result to the reporter. It never sends anything.
  [coding-assistants: Procedure for finding and fixing bugs]
- When a meaningful amount of content came from a tool (`checkpatch.pl --fix`, Coccinelle, AI-written
  code or changelog, a translation; not spell-checking, completion, renames or formatters), be
  transparent in the cover letter and changelog, and note a tool that found the problem in the
  changelog. Tools, inputs, prompts, affected parts and testing are optional detail. No disclosure tag
  is defined. Be able to defend every line; expect scrutiny in proportion. Maintainers may treat such
  content specially or reject it outright. [generated-content]

## Sending and follow-up

- Plain text in ASCII or UTF-8, patch inline: no attachments, no format=flowed, no wrapping, no PGP
  signature. `git send-email` avoids client damage; test a new setup by mailing yourself a patch and
  applying it. [submitting-patches: No MIME, …; email-clients]
- Address the maintainers and lists from `get_maintainer.pl` (`linux-kernel@vger.kernel.org` by
  default; no unrelated lists), the reporter of the bug, and everyone who commented on an earlier
  version. A user-space interface change also goes to `linux-api@vger.kernel.org` and, as a man-pages
  patch or notice, to the man-pages maintainer. [submitting-patches: Select the recipients …, Respond
  to review comments; 5.Posting]
- Patches 2..n reply to the cover letter (no `--chain-reply-to`). Post a new version as a new thread
  that links earlier ones by lore URL, avoiding `In-Reply-To:` to them. [5.Posting; submitting-patches:
  Explicit In-Reply-To headers; maintainer-netdev]
- Answer every review comment with trimmed, interleaved replies; top-posting is strongly discouraged.
  The version changelog goes in the cover letter or below `---`. A comment that changes no code should
  almost certainly become a code comment or changelog text. [submitting-patches: Respond to review
  comments, Use trimmed interleaved replies …; 6.Followthrough]
- Wait at least a week before resending or pinging, longer in a merge window. After a couple of weeks
  an unchanged patch may go out again as `[PATCH vN RESEND]`; a changed one is a new version.
  [submitting-patches: Don't get discouraged - or impatient]
- After merge, answer bug reports and fix regressions quickly. [6.Followthrough]

## Stable

- Stable takes a fix already in mainline (or an equivalent), obviously correct and tested, at most 100
  lines with context, for a real bug that bothers people (oops, hang, data corruption, real security
  issue, hardware quirk, build error outside `CONFIG_BROKEN`) or a new device ID. No "theoretical
  race" without how it can be exploited; no trivial cleanups. [stable-kernel-rules: top]
- Option 1, strongly preferred: `Cc: stable@vger.kernel.org` in the sign-off area. For an unpublished
  vulnerability, `Cc: stable@kernel.org`, which delivers nowhere; every other recipient still gets the
  mail. Option 2: once merged, mail `stable@vger.kernel.org` the subject, commit ID, reason and
  versions. Option 3: send the adapted backport (below). An Option 2 or 3 mail that names specific
  series must also cover every newer supported tree (the fix applies there, is submitted, or is
  present). [stable-kernel-rules: Procedure …, Option 1-3]
- Annotations: `# 3.3.x` sets a floor and is unneeded when `Fixes:` lets the team derive it;
  `# 3.3.x: <sha>: <subject>` lines list prerequisites in cherry-pick order, except patches of the same
  series that carry the tag themselves; `# after -rc3` delays pick-up; `# see patch description, needs
  adjustments for <= 6.3` flags known problems. `Cc: <stable+noautosel@kernel.org> # <reason>` makes
  AUTOSEL and `Fixes:` scanners skip a change; the reason is mandatory. [stable-kernel-rules: Option 1]
- A regression that reached a mainline release in the last 12 months, or whose culprit was backported,
  gets `Cc: stable@vger.kernel.org`: `Fixes:` alone does not guarantee a backport. Its fix carries
  `Closes:` for every report (`Link:` if partial) and `Fixes:`. Consider reverting the culprit first.
  [handling-regressions]
- Security fixes follow `security-bugs.rst`, not only stable review. [stable-kernel-rules: top]

## Backports (Option 3)

- Changelog: the original subject; `[ Upstream commit <sha> ]` or the older `commit <sha> upstream.`
  (both accepted) on its own line above the text; the rest of the original changelog, trailers included;
  `[ <summary of the conflicts and their resolutions> ]`; the backporter's `Signed-off-by:`.
  [backporting: Submitting backports to stable; stable-kernel-rules: Option 3]
- Never change the author (`From:`). The bracketed note sits between the last upstream sign-off and the
  backporter's. Document and justify every deviation from upstream. [maintainer/modifying-patches; stable-kernel-rules: Option 3]
- Name the series in the subject (`--subject-prefix='PATCH 6.1.y'`), the sign-off area or below `---`.
  Submit and test each stable version separately. [backporting: Submitting backports to stable]
- Method: cherry-pick onto a base where the patch applies; name the commit behind each conflict; take a
  needed prerequisite rather than rewriting around it; use diff3; recheck goto labels and added
  return/break/continue on the target; review error paths with `git diff -W`; `git grep` for other
  instances; compare with the original; do a full build for linker errors; review the result like any
  patch; state your confidence; ask maintainers for acks. [backporting]

## netdev (`maintainer-netdev.rst`; net/ and drivers/net/)

- `[PATCH net]` for fixes, `[PATCH net-next]` otherwise, lower case, via `--subject-prefix`; no
  net-next content while it is closed; RFCs any time as `RFC net-next`. [Indicating target tree; git trees and patch flow]
- Fixes need `Fixes:` in either tree; stable tags follow `stable-kernel-rules.rst` (the old netdev ban
  is gone). [tl;dr; Stable tree]
- Every bug fix says in plain English, not tags, how the bug was found ("discovered by an AI code review
  agent", "discovered by manual code inspection", "triggered in CI testing") and, unless that implies it
  was triggered, how it was confirmed; whether reproducing it needed kernel changes (an added delay, a
  helper module) or error injection; reproduction steps of about 10 lines or a link; whether the fix was
  tested against the reproducer and selftests, with the hardware for a driver. Trailers such as
  `Reported-by: syzbot` can imply discovery. [Bug fixes]
- Avoid more than 15 patches per series or outstanding per tree. At least 24 hours between postings, not
  weeks; address all feedback; no new version while discussion continues. Each version is a new thread
  whose changelog links the previous one; resend the whole series. [Dividing work into patches; Limit patches outstanding …; Resending after review; Partial resends]
- `allyesconfig` and `allmodconfig` with `W=1` add no warnings; test on net or net-next, not stable or
  linux-next; never post just to run patchwork checks. [Testing; patchwork checks]
- Local variables in reverse xmas tree order. [Local variable ordering]
- AI reviews of posted patches (Sashiko) arrive after 24 hours; authors read them and reply on the list,
  debating or addressing each. Running an LLM review before posting is encouraged. No "ping" or "bump"
  mails, no private mail to maintainers. [Review timelines]
- Applied patches are immutable: fix them with follow-ups; a revert is a last resort with a technical
  changelog. [Handling misapplied patches]
- Possible security bugs: no direct mail to the netdev maintainers; use the lists or, failing that,
  `security@kernel.org` or the distros list. For netdev this replaces the maintainer routing of
  `security-bugs.rst`. [Security fixes]

## Security routing

- Classify with `threat-model.rst` itself, never a summary. A vulnerability breaks a protection the
  model covers, on a correctly configured system, in an actively maintained version. Weaknesses that
  need another violation first, hardening bypasses without an exploit path, actions of an
  already-privileged user, physical access without configured defenses, and misbehaving devices against
  unhardened drivers are regular bugs; pointer leaks are not vulnerabilities but get fixed. "Out of
  production use" covers attacks that need lab conditions without system noise, an unrealistic number
  of attempts or cost, or setups that exist only in simulators or emulators. A timing-dependent bug
  realistically reproducible on a production system falls outside it, yet reachability alone makes no
  bug a vulnerability. Without the document at hand, call the classification unverified. [threat-model]
- Vulnerability report: plain text with no Markdown, HTML or RST, attachments only where unavoidable,
  from a working address, to the subsystem maintainers with `security@kernel.org` in Cc (mandatory with
  two or fewer recipients); one report per affected part unless the same maintainers fix closely
  related parts in one commit. It has the four required items: affected range as a commit or exact
  version, description with traces, reproducer, triggering conditions. Unsure: report privately.
  Clearly trivial and publicly discoverable: report on the public lists. [security-bugs]
- A bug found with AI assistance must be treated as public: say a reproducer exists and share it only
  when maintainers ask. The report leads with the summary, stays short, claims only verifiable impact,
  and comes with a tested reproducer and a tested fix with `Fixes:`. If the fix cannot be tested because
  it needs rare hardware or a near-extinct protocol, the issue is likely not a security bug. The
  assistant starts the report with a temporary section listing recipients (maintainers and list for the
  patch; maintainers only for the report and reproducer) and an email-client reminder, which the reporter
  removes. [security-bugs: Responsible use of AI to find bugs]
- Embargoed hardware issues go encrypted to `hardware-security@kernel.org`. `cve@kernel.org` is not a
  reporting channel. [embargoed-hardware-issues; cve]

## Code rules checkpatch does not enforce

- Short functions that do one thing, at most 5-10 locals; goto labels named for their action
  (`err_free_buf`), split when some paths hold NULL. [coding-style: 6, 7]
- No new `BUG()`, `BUG_ON()` or `VM_BUG_ON()`: `WARN_ON_ONCE()` with recovery where possible, and no
  `WARN*()` for a condition user space triggers easily (`pr_warn_once()` instead). `panic()` only with
  care, mainly during boot. [coding-style: 22; deprecated]
- Allocate with `kmalloc_obj(*p, …)`, `kmalloc_objs(*p, n, …)` or `kzalloc_objs()` where the tree has
  them, otherwise `kmalloc_array()`, `kcalloc()` or `struct_size()`; no open-coded size arithmetic; no
  message on allocation failure. [coding-style: 14; deprecated]
- `strscpy()` family, never new `strcpy()`, `strncpy()` or `strlcpy()`; `kstrto*()` over
  `simple_strto*()`; no plain `%p`; no VLAs; flexible array members, not `[0]` or `[1]`; `fallthrough;`.
  [deprecated]
- Multi-statement macros in `do { } while (0)`, no hidden control flow, parenthesized expressions.
  Command-like functions return 0 or `-Exxx`; predicates return bool. [coding-style: 12, 16]
- Lock shared data and reference-count structures other threads can find; comment every memory barrier
  with its reason; avoid `volatile`, which is almost never correct. [coding-style: 11; 4.Coding;
  volatile-considered-harmful; submit-checklist]
- No new compiler warnings; build the relevant options at `=y`, `=m` and `=n`; include the headers you
  use. Exercise every code path with lockdep enabled, and inject at least slab and page-allocation
  failures (`Documentation/fault-injection/`). [4.Coding; submit-checklist]
- New Kconfig options have help text and default off unless they meet the exceptions in
  `kconfig-language.rst`. New user-visible interfaces get documentation
  (`Documentation/ABI/`, `kernel-parameters.rst`, `MODULE_PARM_DESC()`); never break user-space ABI.
  [submit-checklist; 4.Coding]
- New files start with an SPDX line; modules declare `MODULE_LICENSE()`. [license-rules]

## UAPI, ioctls and syscalls (`botching-up-ioctls.rst`, `adding-syscalls.rst`)

- Use only fixed-width types (`__u8`, `__u16`, `__u32`, `__u64`, `__s*`) in `include/uapi/`; align
  64-bit integers with `__aligned_u64` so 32-bit x86 and 64-bit x86_64 agree on struct offsets
  without needing a `compat_ioctl` translation layer. No pointers embedded in ioctl structs (use
  `__aligned_u64` cast via `u64_to_user_ptr()`). [botching-up-ioctls]
- Eliminate implicit compiler padding holes (verify with `pahole`); make all padding explicit
  (`__u8 pad[N]` or `__u32 reserved`) and **reject nonzero values with `-EINVAL` on entry**, and
  reject unknown flag bits (`if (flags & ~ KNOWN_FLAGS) return -EINVAL;`), or future kernels can
  never safely assign meaning to those bits. Zero the entire kernel struct (`memset`) before
  `copy_to_user` so stack padding bytes never leak. [botching-up-ioctls; adding-syscalls]
- User-space API changes CC `linux-api@vger.kernel.org` and document new interfaces under
  `Documentation/ABI/` or man-pages. Never break existing user-space ABI/behavior ("WE DO NOT BREAK
  USERSPACE"). [submitting-patches; adding-syscalls]

## Language, types and portability (`programming-language.rst`, `printk-formats.rst`)

- The kernel compiles as GNU C11 (`-std=gnu11`). Never use floating-point or SIMD types/instructions
  in kernel code without explicit architecture FPU guards (`kernel_fpu_begin()`/`end()` and Kconfig
  dependencies). [programming-language]
- Never divide or modulo `u64`/`s64` with `/` or `%` directly: 32-bit architectures fail linking
  with undefined `__udivdi3`. Use `<linux/math64.h>` (`div_u64`, `div64_u64`, `do_div`,
  `DIV_ROUND_UP_ULL`). Keep stack frames below `-Wframe-larger-than` limits (`< 1024` bytes).
  [coding-style; submit-checklist]
- Match exact `printk` format specifiers: `%zu`/`%zd` for `size_t`/`ssize_t`, `%pap`/`%pad` for
  `phys_addr_t`/`dma_addr_t`, `%pe` for symbolic `ERR_PTR` names, never raw unhashed `%px` in
  normal logs. [core-api/printk-formats]

## Other major subsystem trees (`maintainer-tip.rst`; `mm` workflow)

- **tip tree (`arch/x86`, `kernel/sched`, `kernel/locking`, `kernel/irq`, `kernel/time`)**:
  Subject prefix uses specific area (`x86/mm:`, `locking/mutex:`, `sched/fair:`) followed by a
  **Capitalized** imperative sentence (`locking/rwsem: Prevent ...` — unlike netdev/wireless
  lowercase!). Changelogs follow strict problem -> root cause -> solution narrative; no `typedef`s;
  explicit hardware/CPU state context required. [maintainer-tip]
- **mm tree (Andrew Morton)**: target `mm-hotfixes-unstable` for urgent regressions/bug fixes with
  concrete user-visible impact (oops, hang, leak, regression) and `mm-unstable` (`mm-new`) for
  cleanups, refactorings, and non-urgent work. Quantify memory/performance effects with real data.
