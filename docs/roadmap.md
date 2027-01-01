# Grimoire discovery roadmap

**Implemented** · 2026-12-30 · [Concept and pilots](context/concept-zero.md) · [Architecture](architecture.md#grimoire-discovery)

Keep the generic discovery guidance in the server instructions. The native rule now sends the agent to Grimoire only when no native skill fits, a setup the trial did not test. The observed benefit is limited to the tested tasks, host and model.

## P0 · Does the specialist improve the result?

- [x] **P0.1 · Define the work.** The trial covered two Docker Agent configurations, two rolling SQLite migrations and an unrelated copy edit. The English configuration task was held back for confirmation.
- [x] **P0.2 · Verify delivery.** In disposable homes, a baseline install followed by `--category development` exposed `dev-feature` and both Grimoire tools. We checked the launcher’s `initialize` and `tools/list`, direct retrieval and search followed by retrieval.
- [x] **P0.3 · Compare the baseline with direct supply.** The original Docker Agent procedure fixed errors on both configuration tasks. For the migrations, the baseline already supported old and new clients, bounded backfill and rollback under its stated deployment order.

## P1 · Can the agent find and use the procedure?

- [x] **P1.1 · Test shared guidance.** In the trial, both the [native rule](../rules/tool.md) and [server instructions](../mcps/grimoire/src/contract.ts) described the path to a specialist. The combined change recovered the useful procedure on both tasks.
- [x] **P1.2 · Omit named examples.** Adding two first-party names to the server instructions yielded no additional correct configurations. Neither configuration task targeted those two specialists, and the migration sessions never opened one. There is no evidence here for maintaining a name list.

### Paired results

Droid 0.248.0 ran GPT-6 Luna at medium effort in fresh sessions with the same public packs pinned at `913fd51`. Tools were limited to native skills, local Grimoire and Synapse recall. Web lookup and shell access were unavailable throughout. The task prompts gave no instruction to consult Grimoire. Each configuration task ran twice per variant with a 210-second limit. The direct-supply variant added the unmodified skill body to the system context. No scored request timed out.

| Variant | Chinese shared model and read-only reviewer | English gateway and fallback | Full specialist fetched | Median time | Median reported tokens |
|---|---:|---:|---:|---:|---:|
| A · Current at `913fd51` | 0/2 | 0/2 | 0/4 | 25.4 s | 12,215 |
| D · A plus supplied procedure | 2/2 | 2/2 | Supplied directly | 8.4 s | 12,631 |
| B · Generic guidance | 2/2 | 2/2 | 4/4 | 16.0 s | 41,514 |
| B plus examples | 2/2 | 2/2 | 4/4 | 17.4 s | 43,864 |

We checked each YAML answer against [Docker Agent's v16 schema](https://github.com/docker/docker-agent/blob/main/agent-schema.json) and the requested settings. The baseline misplaced provider and read-only options or used unsupported fallback fields. The generic variant searched in English even for the Chinese request, saw the correct entry first and received the complete body before answering. No Docker agent was deployed.

The decision rule allowed extra lookups and a procedure when both tasks improved, with no recurring distractions or more than 60 seconds of added median latency. B met that trade-off. One session loaded `dev-feature` four times. Another opened a second Docker skill. Each of A, B and B plus examples corrected the unrelated label without additional calls.

Reported tokens include input, output, cache reads and cache creation across calls. B used about 3.4 times as many tokens as A. Median Factory credits rose from 828.5 to 873 while median elapsed time fell. Four runs represent two tasks, so treat these differences as descriptive.

### Host visibility

In a separate OpenCode 2.7.0 check with local Qwen3.5 4B, the opening guidance reached the model before deferred tool lookup. Code Mode passed search hits to the next model request and omitted the separate open reminder. After several call errors the model fetched both requested bodies and answered correctly. The prompt explicitly asked for retrieval. This verifies delivery only. Two hosted attempts hit a free usage limit and an earlier local run timed out.

## P2 · Workflow cue deferred

The direct-supply comparison showed no repeatable migration benefit. Keep the existing `dev-feature` reference. Revisit an earlier cue if a migration demonstrably benefits from the procedure and the agent loads the workflow before choosing the rollout. No early cue was tested.

SQLite checks exercised old and new reads and writes, repeatable batches, validation and rollback. No migration session loaded `dev-feature`.

- **English.** New clients had to read historical rows during backfill. A passed twice and B passed once. Both direct-supply solutions passed the SQL checks after moving misplaced block labels inside the fences for one response, which remains a formatting miss. The single run with examples missed the read fallback.
- **Chinese.** All four variants passed once under their stated deployment orders. The initial checker read the new column before the planned cutover in three solutions. Replaying legacy writes during backfill, validating the data and then enabling the new client confirmed those three worked as specified.

## Verification for future changes

- **V1 · Compatibility.** Run `npm run check`, `npm run check:generated`, `npm test`, `npm --prefix mcps/grimoire run typecheck` and `npm --prefix mcps/grimoire test`. Preserve the tool schemas, both result formats, original content, paging and error paths.
- **V2 · Delivery.** Use the [clean clone prerequisites](../CONTRIBUTING.md#clean-clone-setup) and repeat P0.2. Compare what the server sent with what the model received. Record query language, rank, time of the first full open, observable use, task outcomes, cost and unfinished attempts. Use fresh cases and keep live profiles untouched.

## Revisit only with evidence

- **Language.** Replay genuine misses with concise English terms and the source language. If those still miss, trial search-only Simplified Chinese descriptions from one eligible public pack. At pin review, translate only changed descriptions. Match the exact ID and source, ignore missing or stale text, preserve all original content and allow a rebuild without translation. Check terms, review effort, competing matches and rollback before adding tooling.
- **Host visibility.** If deferred lookup prevents access, test [Claude Code’s `anthropic/alwaysLoad`](https://code.claude.com/docs/en/mcp#scale-with-mcp-tool-search) separately and measure its context cost. A [path-specific rule](https://code.claude.com/docs/en/memory#path-specific-rules) can arrive too late if a decision precedes file access.
- **Retrieval.** Inspect the result blocks that reached the model when it stops at a useful hit. Revisit ranking only for persistent misses with suitable queries.
