# Grimoire discovery roadmap

**PROPOSED** · 2026-12-30 · [Concept and pilot](context/concept-zero.md) · [Architecture and file ownership](architecture.md#grimoire-discovery-proposal)

The first release can stand alone. Test whether an agent uses a useful procedure while it can still change the work. Test description translation separately so we can tell which change helped. All steps below are future work. The disposable retrieval experiment provides a starting point only.

## P1 · Reach a specialist during a real task

**Goal** — Prove G1 and Q1 through a fresh host session. Follow [the agent path](architecture.md#how-an-agent-reaches-a-specialist). Keep the index, scoring, hooks and host adapters unchanged.

- [ ] **P1.1 · Capture the baseline before editing guidance.** After design review, use `dev-spec` to record cases and observable outcomes. Start with a rolling column rename, an unfamiliar external procedure and an unrelated copy edit. Include English and Chinese requests. Pick new tasks outside the [pilot](context/concept-zero.md#description-experiment). Name acceptable procedures and the task checks in advance. Record them in the change review or an existing evaluation harness.
  - Run the unchanged build in a disposable home with a real MCP-capable host, initially OpenCode 2 if available. Use the same host, model, tools, installed packs and starting files for each pair. Confirm the new process sees the expected rules and tools. Smoke-test direct and searched retrieval separately from the unprompted tasks.
  - Record the host and model versions, actual query, returned rank, opened ID, timing relative to the decision, evidence of use, outcome, extra calls and elapsed time. Keep private prompts out of shared results. When the host never sees the tool, diagnose delivery before changing ranking.
- [ ] **P1.2 · Make one workflow decision concrete.** After P1.1, replace the selection sentence in `rules/tool.md`. Move the migration cue in `skills/dev-feature/SKILL.md` to the data design step. Correct `commands/ops-clean.md` to identify `/ops-deps` as an explicit command. Align `mcps/grimoire/src/contract.ts` with direct retrieval and concise keyword search. Allow Chinese terms and retain English product names. Preserve conditional coverage and both response formats.
  - Use `mcps/grimoire/test/contract.test.ts` for actual tool names, installed-pack behavior and the existing display budgets. Inspect generated rules and skill content in the chosen host. Check that the migration ID resolves, unfamiliar terms lead to a relevant original procedure, and a missing pack makes no false promise. Avoid snapshotting the exact English phrasing.
- [ ] **P1.3 · Compare the work.** After P1.2, repeat P1.1 in fresh sessions without a request to use Grimoire. Check that old and new clients can coexist during the migration, the unfamiliar task meets its own acceptance test and the copy edit avoids unrelated procedures. Repeat disputed results before attributing a change to the cue. Update `mcps/grimoire/README.md` only for behavior supported by the result.

**Exit** — Keep the cue if it recovers a missed useful step and the paired work holds up without recurring distractions. Rework or drop it if only call volume rises. Report inconclusive pairs as such. This establishes behavior on the tested host and model only. The maintainer reviews the result before distribution. No live profile change is part of this plan.

## P2 · Find external skills from Chinese requests

**Goal** — Prove G2, G3, Q2 and Q3 with [the proposed refresh path](architecture.md#how-an-external-description-changes). Start only when P1 shows a language mismatch after a real search. A missing call goes back to P1.

- [ ] **P2.1 · Test the cheapest alternative first.** Replay the observed misses with concise English keywords on the original index. Compare that with Chinese queries and a scratch index enriched from one eligible pack's descriptions. Include other skills in the pack so they compete for rank. Use unseen queries, existing English cases and requests outside the pack's scope. Check which original entries the agent opens and applies.
  - Before keeping any translations, the maintainer checks the selected upstream terms and notices, reviews terminology and approves any external processing. Use an existing permitted model or offline translation tool. Record actual changed characters, expense and review effort. Stop here if the cue and query choice already solve the observed misses.
- [ ] **P2.2 · Prepare the minimum refresh.** If P2.1 adds useful coverage, add `mcps/grimoire/refresh-descriptions.mjs` and one `mcps/grimoire/translations/<pack>.zh-CN.json`. Reuse `src/served-packs.ts` and `src/indexer.ts` within Grimoire. Run `node mcps/grimoire/refresh-descriptions.mjs <pack>` after compiling Grimoire. Prepare the selected pack’s local JSON diff and let the maintainer’s translator fill the changed rows. Keep provider code, accounts and scheduling out of the repository.
  - Replay a pin change. A second unchanged pass must produce no diff. Body-only edits must preserve translations. A changed description must lose its old text before translation. Removed entries must drop out. Check the prepared input for private, excluded and non-skill entries.
- [ ] **P2.3 · Join at index time and verify delivery.** With P2.2 data, change only `mcps/grimoire/src/indexer.ts` on the runtime build path. In `mcps/grimoire/test/indexer.test.ts` cover a Chinese match, preserved tags, a stale row, a missing or invalid file and original retrieval. Keep existing failures for missing required packs. Adjust `.npmignore` for the packaged subset and document the refresh and rollback in `mcps/grimoire/README.md`.
  - With no translator installed, build the index in a disposable home. Exercise stdio search, browse, direct open and a companion file. Compare the original and enriched indexes on the same pack set. Check the first five and the default page, investigate lost matches, and repeat the real tasks from P2.1. Remove the translation, rebuild and verify the original behavior. Inspect `npm pack --dry-run --json` for unintended pack data.

**Exit** — Ship only the reviewed pack if real Chinese requests recover useful procedures, English and existing Chinese tasks remain sound, and refresh stays proportional to changed descriptions. If this fails, keep P1 and share the misses. Broader pack and language coverage remains unproven.

## Checks for each implementation change

- [ ] **V1 · Repository checks.** Before each phase, review the [file boundaries](architecture.md#files-and-ownership), then check each candidate with `npm run check`, `npm run check:generated`, `npm test` and `npm --prefix mcps/grimoire test`. Use the existing retrieval suite. Keep measured pilot counts out of CI assertions.
- [ ] **V2 · Real delivery.** After V1, use a temporary checkout with initialized submodules, a clean home and the [documented prerequisites](../CONTRIBUTING.md#clean-clone-setup). Run the normal baseline install for the test host, then install `--category development`. Start a fresh session there and run the applicable phase demo. Record passed, failed and unrun checks separately. Keep the operator's profiles untouched.

## Revisit only with evidence

- If the agent misses a known specialist despite seeing the rule, try a cue at the relevant CI, PR or performance step. For vocabulary gaps in owned skills, try existing metadata tags. Avoid a maintained external alias list.
- If a host hides the guidance entirely, isolate that host's context behavior before trying an opt-in prompt hint. If retrieval still misses good entries across languages, compare another search method on those cases. Neither experiment belongs in the initial release.
