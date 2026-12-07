# LKML lessons

What maintainers, the stable team and subsystem CI taught this author beyond `Documentation/process/`, from
wireless, Bluetooth, netdev and stable postings in October-December 2026. Each lesson names the event
behind it. The target tree's documents (`process-rules.md`) come first, and a maintainer's explicit
request wins for that maintainer's tree.

## Stable line

- No stable line by default. A `Fixes:` without `Cc: stable` is the normal way not to nominate a fix: in
  v6.18..v7.4-rc6, about 61% of mainline commits with a `Fixes:` had no stable line, about 39% had
  `Cc: stable`, and under 1% used `stable+noautosel`. AUTOSEL may still pick such a fix; that is the
  stable team's call.
- `Cc: stable` needs runtime evidence for the exact patch: a QEMU, hwsim or KUnit run that fails on the
  base and passes with the patch, with the mail saying when a test hook was used. With compile-only
  evidence, leave the line out and let `Fixes:` stand alone. Never pair `Cc: stable` with a "not tested"
  disclaimer; say what testing was done (author decision, 2026-12-07). A recent regression still wants
  the tag (`process-rules.md`, "Stable"): get the evidence.
- A check that matters only when an MDIO or other bus read fails, found by review and never triggered,
  came back as hardening: the PHY maintainer answered "Does this bother anybody?" and "Please repost for
  net-next" (2026-11-19). Send such a check to the -next tree without `Fixes:` or `Cc: stable`. Do not
  stretch it to other PHY-subsystem bugs: the author routed an SFP work and hwmon-teardown pair to net
  as bug fixes with verified `Fixes:` (2026-12-07).
- Greg Kroah-Hartman's patch bot asks for a resend when a mail that reaches him, as To or Cc, has a
  `Fixes:` naming a commit in a released kernel and no stable line. He maintains the USB, TTY,
  driver-core, staging and char-misc trees, so decide explicitly on mail to him.
- `stable+noautosel` is only for a specific opt-out the author or a maintainer asked for: never a
  default, never a hardening marker, and its absence is never a finding. The reason is mandatory and is
  never a dependency or a conflict. Maintainers add it when applying: in October 2026 netdev replaced
  submitters' `Cc: stable` with `# LLM report + LLM fix, untested`. Whether Greg's bot accepts the line
  is unverified.
- Keep the line bare, though annotations are legal. Put backport facts below `---` as one checked
  sentence naming what older trees lack (the symbol or commit and the first release with it) and what
  the backport changes: "Before 6.16 the quirk test reads test_bit(HCI_QUIRK_…, &hdev->quirks); with that
  context line the patch applies to 6.12.y and older." Check it with `git apply --check` on the stable
  branches first: the reasons first proposed for that very note did not hold (2026-11-20). Name a
  prerequisite only when the fix needs it to build or work, not merely to apply.
- Exception: when the fix needs an earlier commit to be correct yet applies and builds without it, a
  note below `---` cannot stop stable automation. Use the prerequisite form,
  `Cc: stable@vger.kernel.org # 7.3.x: <12-hex>: <subject>` followed by `Cc: stable@vger.kernel.org # 7.3.x`,
  and send older-tree backports after the merge. A cfg80211 fix called `wdev_running()`, which older
  trees spell `netif_running()`, so a clean cherry-pick there would ship a fix that does not fix (author
  review, 2026-11-22). In a series, tag every patch a tagged patch depends on, or hold the tag.
- Notes below `---` never reach the commit. When a branch inside the `Fixes:` range must not take the
  patch as is, say there which one and why.

## Backports (Option 3)

- The stable team declined a 6.1.y backport (2026-12-07) whose changelog and sign-off chain differed from
  upstream: it kept the author and date but dropped the committer's sign-off, the `Link:` and the
  upstream `Cc: stable`. Start from `git show -s --format=%B <upstream-sha>` and keep it verbatim: the
  subject, then the upstream-commit line (`commit <40-hex> upstream.` or `[ Upstream commit <40-hex> ]`),
  then the body and every trailer in order (`Fixes:`,
  `Cc: stable` with its comment, `Link:`, the whole sign-off chain). Append `[ <backporter>: <what changed
  and why> ]`; the backporter's sign-off follows, added by the human. Diff the mail's message against
  upstream before handing it over: only those added lines may differ.

## Changelog and notes

- Maintainers send over-long changelogs back. Describe the specific bug and the fix: two short
  paragraphs for a small fix, with no speculative consequences, code walkthroughs, or history the diff
  shows.
- Write one terse, positive testing line; it also carries what could not be done, which
  `coding-assistants.rst` requires: "Not reproduced; compile-tested only." Never list every check that
  did not run. "Compile-tested only." is a 938-commit mainline idiom; "no hardware reproduction" had
  none. Count a convention (`git log --grep=<phrase> --oneline | wc -l`) before asserting it. "Verified
  by source inspection" says nothing.
- Disclose tool help once, where the subsystem wants it, without an account of what the tool did (give
  that when a maintainer asks):
  - net, net-next: the discovery and testing sentence `maintainer-netdev.rst` requires carries it, e.g.
    "Found by an AI code review agent; not triggered. Compile-tested with W=1."; no separate line.
  - Wireless and Bluetooth, whose maintainers keep tool mentions out of the changelog: "AI assistance was
    used." as the last note below `---`, after any test note (since 2026-11-19).
  - Elsewhere: end the body with "AI assistance was used."
  - No `Assisted-by:`. Mainline docs dropped it in 1e035297ffda ("docs: remove Assisted-by references");
    later commits still carry it, so this is our convention, not an upstream ban.
- When a hunk sits under a comment that reads as the opposite policy, say in one body sentence why it
  does not contradict it. The PHY maintainer asked "You did read the comment didn't you?" of a fix whose
  only word on that hunk was its AI discovery line (2026-11-20).
- When a fix checks one call's return value, check every call of that helper in the file and every
  caller of a changed function: "did you check the other call sites?" is the PHY maintainer's standing
  question. Describe each changed call by what its value does: a readback whose value is discarded is
  checked for its error, not "before its output is used".
- Never advertise a known, unfixed sibling bug in the permanent body; scope exclusions go in the cover
  letter. No pointers to future RFCs.
- Below `---`, keep what a maintainer acts on: test status, runtime results, base or dependency facts.
  When the fix splits or reorders a function that an in-flight series also edits, say where that
  series' hunks must land to keep the fix's invariant (2026-11-21). No defensive caveats.
- Version numbers count public postings only. `Changes in vN:` gives the previous-to-current delta in the
  third person, with lore links, and omits designs never sent; no "your", no guess at how a maintainer
  numbered or read the patches. A style-only change gets one line, "minor style cleanup in f()".

## Recipients and CI

- Drop addresses that bounced or sit on dead domains: `@codeaurora.org` returns 550 "user not found",
  and `get_maintainer.pl`'s git fallback still lists such addresses (2026-11-18).
- Cc the author of an in-flight series that changes the same lines, found on Patchwork and lore, so the
  maintainer can order the merges (2026-11-20).
- Run `get_maintainer.pl` per patch and split a posting whose patches have disjoint maintainer sets: a
  mac80211 plus mt76 series is unappliable by either maintainer.
- Compare recipient runs under `PERL_HASH_SEED=0 PERL_PERTURB_KEYS=0`; unseeded runs break history ties
  at random. `K:` patterns match all text before the diff, so a reword can change recipients.
- Patchwork's NIPA checks for netdev and wireless run checkpatch at 80 columns and `get_maintainer.pl`
  over the notes below `---`. Run checkpatch with `--max-line-length=80` first, and never name a compiler
  in the notes: "Clang" pulled in the CLANG/LLVM `K:` entry and its maintainers. "No new W=1 or sparse
  warnings" says the same.
- Run checkpatch and `get_maintainer.pl` on a copy of the mail outside the repo: given a tracked path,
  both read it as a source file, so maintainers drop out and context lines turn into whitespace errors.
- A crash inside a CI harness, such as a sanitizer report from BlueZ `src/shared/` in `bluez.test.bot`,
  is not a kernel finding, but every later test never ran against the patch. Check whether unrelated
  series fail the same way, then rerun the suite locally on a harness revision without the breakage
  before calling those tests passed.

## Sending and follow-up

- Send only with `git send-email`. A webmail connector wrapped hunk headers and `Fixes:` lines and
  dropped the `From:` name, so three postings reached the list unappliable. After a send, run
  `git apply --check` on lore's copy.
- `git send-email` copies the sender's own sign-off address to Cc unless `--suppress-cc=self` is given.
- SMTP `250` proves only the send. Lore delivery, maintainer acknowledgement and stable acceptance are
  separate states.
- Before replying on a thread, read every review already there and write only what is new.
- Results bind the patch ID and the base. A retarget (net to net-next) or a rebase voids
  "compile-tested" until the build reruns; a message-only reword keeps `git patch-id --stable`, so its
  results carry over.
- A `Fixes:` target in a tree that rebases, such as mt76, can change SHA: check
  `git merge-base --is-ancestor` against a freshly fetched tip before sending.
