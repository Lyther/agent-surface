# Concept Zero · Grimoire discovery

**ADOPTED** · 2026-12-30 · Scope limited to on-demand skill discovery in agent-surface.

**PARTLY REPLACED** · 2027-01-01 · The [native rule](../../rules/tool.md) now puts native skills first, exempts simple assignments and names Grimoire only for work no native skill fits. The opening line of the server instructions still follows the decision below. The trials did not test this combination.

## Decision

Use the native workflow and Grimoire together. Before relying on memory for product-specific syntax or specialist procedures, open a known specialist directly or search for one and check its description. Give the agent this choice in both the native rules and the opening line of the server instructions.

The [paired trials](../roadmap.md#paired-results) showed a benefit on Docker Agent configuration. The generic guidance worked as well as a variant with named examples on those requests. Keep the existing migration workflow and search index. Reconsider a workflow cue or translated descriptions only when a missed step can be traced to timing or language.

## Problem and evidence

A **hit** is a search result. An **open** means the host delivered the requested procedure in full. An agent can open a known ID directly. **Use** requires an observable step in the work, such as a compatibility check before a schema change. Judge success by the task result and the cost of getting there.

| ID | Evidence | What it establishes |
|---|---|---|
| E1 | **FACT** · [AB05](https://github.com/Lyther/agent-surface/blob/5881dea62b7dde58a739592c28b1c40aa0040f91/docs/evals/ab05-codex-luna.md#L29-L64) and [delivery summary](../deliverables/2026-12-18-four-layer-architecture-and-grimoire-v2.1.zh-CN.md) | Codex called Grimoire in 8 of 32 enabled trials. Both development arms passed 16 of 32, with two wins and two losses when adding Grimoire. Both arms loaded `dev-feature` in 11 of 32 trials. The incremental task benefit remains uncertain. |
| E2 | **FACT** · [Historical Droid trial](https://github.com/Lyther/agent-surface/blob/88c7567bc8272f34aae0bfed1bb12388ffafed78/docs/roadmap.md#L315) and [MCP initialization](https://modelcontextprotocol.io/specification/2025-11-25/schema#initializeresult) | Five completed comparisons saw no Grimoire use even though a direct query found the right entry first. Clients may omit server instructions. Verify visibility on each tested host. |
| E3 | **FACT** · [Agent Skills specification](https://agentskills.io/specification#progressive-disclosure), [Skill-Use](https://arxiv.org/abs/2608.04828) and [Vercel's Next.js experiment](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals) | Descriptions help selection once visible. Whether an agent opens and follows a skill is a separate question. Vercel saw 56% of cases miss activation in one setup. Transfer to Grimoire needs a host trial. |
| E4 | **FACT** · [Public registry](../../src/registry/optional-services.json), [indexer](../../mcps/grimoire/src/indexer.ts) and local rebuild at `d81b813` | The public index contained 16 first-party and 529 external entries. Descriptions account for 102,608 characters versus 3,536,222 in external bodies. Of 529 descriptions, 371 contain Han characters. The other 158 total 42,582 characters. Script detection alone cannot establish language or quality. |
| E5 | **FACT** · [Pin update](https://github.com/Lyther/agent-surface/compare/1b950df112912f470d7947d6f2c72830898e52ae...543d0e2562fced686e1cc0bead7a0e53ad6fab22) replayed through the parser at `d81b813` and each revision's selection rules | Among the 12 external packs served at both revisions and still served at `d81b813`, 280 IDs persisted. Two descriptions changed (1,434 characters). Ten more bodies changed with the same description. One update gives no forecast for a new pack. |
| E6 | **OBSERVATION** · [OpenCode pilot and replay](#discovery-pilot) | Most sessions that searched in the development subset made no request to open a result. The pilot cannot establish which guidance improves outcomes. |

**INFERENCE** · First separate the value of the procedure from the agent's ability to find it. A native workflow cue depends on the agent loading that workflow in time. Translation can help only after a search.

## Discovery pilot

An exploratory OpenCode 1.18.32 run with `big-pickle` compared four rule variants on four specialist tasks and a copy edit, once per combination. All 16 specialist sessions reached the 70-second limit. The variant with a name list also included product examples. Only that variant requested the intended specialist, in two sessions. The logs captured calls and stopped at the first edit or timeout, so neither successful delivery nor task quality can be inferred. No variant called Grimoire on the copy edit.

Across the schema, CI and Docker tasks, five of twelve sessions issued seven English searches in total. Four of those five sessions made no `grimoire_get` request. A separate replay through the stdio server at `032699f` (11 development packs, 72 entries) ranked the intended specialist first six times and second once. The replay cannot recover what the original model saw. Check what happens between a hit and an open before changing ranking.

## Users, goals and limits

| ID | Requirement | Evidence or proof |
|---|---|---|
| G1 | Developers should get the specialist's useful step while the relevant decision is still open. | E1–E3. In a rolling column rename, verify old and new clients can coexist and rollback remains possible. |
| G2 | An English or Chinese request should lead to a fitting original skill, including unfamiliar external tools. | Compare the retrieved procedure and the work it informs. Include requests with no relevant skill. |
| G3 | If translations prove necessary, a maintainer should only need to review changed descriptions. | E4–E5. Record changed descriptions, actual review effort, rejected outputs and cost. |
| C1 | **USER_DECISION** · Keep discovery guidance positive. Limit any translation to descriptions. | Keep native workflows and specialists complementary. Never translate entire skills or change pinned sources. |
| C2 | **PROPOSAL** · Protect users and upstream authors. Only eligible public skill descriptions may enter a translation batch. | Review source terms and notices before shipping. Keep private overlays, user prompts, lists, bodies and supporting files outside this path. |
| N1 | No automatic execution of search hits, always-on catalog, new evaluation platform, routing service or general localization framework. | The host chooses how to act. Existing MCP tools and ordinary paired trials suffice. |

## Description experiment

**FACT** · A disposable index used all 545 public entries. A separate author drafted paired queries without seeing the catalog. We chose suitable targets for 12 development and design tasks before scoring. Four office tasks had no corresponding document skills in this installation and were excluded from the positive set. A blind translation pass saw only 31 selected English descriptions from nine packs. A second pass used local [OPUS-MT](https://huggingface.co/Helsinki-NLP/opus-mt-en-zh) with [quantized ONNX weights](https://huggingface.co/Xenova/opus-mt-en-zh), `>>cmn_Hans<<` and greedy decoding. One long enumeration needed splitting.

Each variant added only Han text to the existing search tags in a scratch build. The real stdio server returned the following counts of tasks with an intended skill in the **first five / default eight** results. We opened matching entries and compared 15 retrieval responses across builds, including a supporting file. They were identical.

| Query supplied to Grimoire | Original | Local machine translation | Independent model translation |
|---|---:|---:|---:|
| Short Chinese or mixed keywords | 3 / 3 | 9 / 10 | 9 / 10 |
| Full Chinese request | 2 / 2 | 5 / 6 | 7 / 7 |
| Short English keywords | 11 / 11 | 11 / 11 | 11 / 11 |

<details>
<summary>Cross-check the keyword cases and their ranks</summary>

Ranks are original → local translation → independent model. A dash means outside the returned page. Either listed target counts. These examples are diagnostic and must stay out of the acceptance sample.

| Chinese keywords | English keywords | Accepted skill names | Chinese rank | English rank in all three |
|---|---|---|---|---|
| Docker 多阶段构建 镜像体积 | Docker multi-stage build | docker-build-strategies | – → 6 → 1 | 1 |
| PostgreSQL 慢查询 索引 | Postgres slow query indexing | supabase-postgres-best-practices | – → 1 → 1 | 1 |
| React 渲染性能 页面卡顿 | React render performance | vercel-react-best-practices | – → 1 → 1 | 1 |
| 品牌视觉一致性 颜色 字体 | brand visual consistency | impeccable or frontend-design | – → 1 → 1 | 2 |
| 网页视觉层次 内容重点 | web page visual hierarchy | frontend-design or impeccable | – → 3 → 3 | 1 |
| 浏览器 端到端测试 | browser end-to-end testing | webapp-testing or playwright-cli | – → 2 → 2 | 1 |
| 订单流程 时序图 | order flow sequence diagram | diagram-design | – → 3 → 1 | 1 |
| MCP 连接器 开发 | build MCP connector | mcp-builder | 4 → 4 → 6 | 1 |
| 页面加载性能 浏览器分析 | browser trace page load performance | web-perf | – → – → – | 1 |
| Docker Compose 多容器 本地开发 | Docker Compose local development | docker-compose-patterns | 3 → 1 → 1 | 1 |
| 编程助手 可复用工作流程 | reusable coding agent instructions | skill-creator | – → – → – | – |
| React Native 列表 滚动卡顿 | React Native list performance | vercel-react-native-skills | 1 → 1 → 1 | 1 |

</details>

**Limits** · We supplied the queries. No harness chose them autonomously. The translated subset included the intended targets and few competing translations. The sample measures retrieval only. Translating more packs may change rankings. For example, `MCP 连接器 开发` moved from fourth to sixth with the independent translations. Repeating Latin terms in the translated index also moved `build MCP connector` from first to second in a separate run. Keep technical names in their original fields.

## Alternatives and operating cost

Try short English technical terms first, preserving product names. On a miss, try the source language where it differs. The pilot leaves little room for translation on those English queries. It says nothing about what an agent will type for a Chinese request.

If a language gap persists, compare one eligible public pack with and without Simplified Chinese descriptions in a disposable index. An existing model or a conventional translator can prepare a batch at pin review. The local model rendered Lighthouse as 灯塔 and distorted framework names. Review terminology, effort and actual cost before adopting either approach. Pin updates can proceed without translations.

## Quality scenarios

The [architecture](../architecture.md#grimoire-discovery) defines what hosts can expose. The [roadmap](../roadmap.md) records the trial outcomes and open questions.

- **Q1 · Timely use** — Supplying the procedure directly improves a task. In a fresh session the agent independently finds and uses the relevant step before the decision. Verify the resulting work and compare time, tokens and unrelated calls.
- **Q2 · Discovery** — On unseen English and Chinese requests, check the actual queries and the original entries delivered. A known ID can bypass search. A task with no suitable specialist should finish without unrelated work.
- **Q3 · Maintenance, if needed** — A pin update requires review only for new or changed descriptions. Missing or stale translations leave the original content available. Rebuilding without a translator must remain possible.

**OPEN_QUESTION** · After visible guidance and a short query in the appropriate language, do agents still miss useful procedures for language reasons? Only observed misses justify the extra maintenance in Q3.
