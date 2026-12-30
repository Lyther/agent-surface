# Concept Zero · Grimoire discovery

**PROPOSED** · 2026-12-30 · Scope limited to on-demand skill discovery in agent-surface.

## Decision

Help a coding agent find and apply specialist guidance **before it commits to an approach**. Put one short instruction where the host already loads rules and name a known specialist at the workflow step that needs it. For unfamiliar work, search with concise technical terms, check the description and open a fitting result. This first release works with the current catalog.

**PROPOSAL** · Start with English descriptions and Simplified Chinese searches. Let maintainers batch the changed descriptions through an existing model or translator at pack review. Pins can advance even if translation is postponed. Keep original instructions and files intact. Ship the additional search text only if it helps on requests outside the pilot. No translation service runs at install or query time.

## Problem and evidence

A **trigger** is an agent choosing to consult Grimoire. A **hit** is a candidate returned by search. An **open** retrieves the procedure. **Use** means a relevant step is visible in the work. Success is a better task result at a tolerable cost. A direct open can succeed without a search.

| ID | Evidence | What it establishes |
|---|---|---|
| E1 | **FACT** · [AB05](https://github.com/Lyther/agent-surface/blob/5881dea62b7dde58a739592c28b1c40aa0040f91/docs/evals/ab05-codex-luna.md#L29-L43) and [delivery summary](../deliverables/2026-12-18-four-layer-architecture-and-grimoire-v2.1.zh-CN.md) | Codex called Grimoire in 8 of 32 enabled trials. Both development arms passed 16 of 32, with two wins and two losses when adding Grimoire. The incremental task benefit remains uncertain. |
| E2 | **FACT** · [Historical Droid trial](https://github.com/Lyther/agent-surface/blob/88c7567bc8272f34aae0bfed1bb12388ffafed78/docs/roadmap.md#L315) and [MCP initialization](https://modelcontextprotocol.io/specification/2025-11-25/schema#initializeresult) | Five completed comparisons saw no Grimoire use even though a direct query found the right entry first. Clients may omit server instructions. Verify visibility on each tested host. |
| E3 | **FACT** · [Agent Skills specification](https://agentskills.io/specification#progressive-disclosure), [Skill-Use](https://arxiv.org/abs/2608.04828) and [Vercel's Next.js experiment](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals) | Descriptions help selection once visible. Whether an agent opens and follows a skill is a separate question. Vercel saw 56% of cases miss activation in one setup. Transfer to Grimoire needs a host trial. |
| E4 | **FACT** · [Public registry](../../src/registry/optional-services.json), [indexer](../../mcps/grimoire/src/indexer.ts) and local rebuild at `d81b813` | The public index contained 16 first-party and 529 external skills. Descriptions account for 102,608 characters versus 3,536,222 in external bodies. Of 529 descriptions, 371 contain Han characters. The other 158 total 42,582 characters. Script detection estimates scope, it cannot certify language or quality. |
| E5 | **FACT** · [Pin update](https://github.com/Lyther/agent-surface/compare/1b950df112912f470d7947d6f2c72830898e52ae...543d0e2562fced686e1cc0bead7a0e53ad6fab22) replayed through today's parser and each revision's selection rules | Among the 12 external packs served at both revisions and still served today, 280 IDs persisted. Two descriptions changed (1,434 characters). Ten more bodies changed with the same description. One update gives no forecast for a new pack. |

**INFERENCE** · A translated description only helps after a search. A visible workflow cue can help even when the host hides MCP instructions. A short English query is the lowest-maintenance comparison for multilingual retrieval.

## Users, goals and limits

| ID | Requirement | Evidence or proof |
|---|---|---|
| G1 | Developers should get the specialist's useful step while the relevant decision is still open. | E1–E3. In a rolling column rename, verify old and new clients can coexist and rollback remains possible. |
| G2 | An English or Chinese request should lead to a fitting original skill, including unfamiliar external tools. | Compare the retrieved procedure and the work it informs. Include requests with no relevant skill. |
| G3 | A maintainer should handle an upstream update by reviewing a short diff. | E4–E5. Record changed descriptions, actual review effort, rejected outputs and cost. |
| C1 | **USER_DECISION** · Keep discovery guidance positive and translate descriptions only. | Keep native workflows and specialists complementary. Never translate entire skills or change pinned sources. |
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

**Adopt** the existing workflow, [two Grimoire tools](../../mcps/grimoire/README.md) and local search. This is the simplest deployable option. It may already suffice when the agent naturally writes concise English keywords. **Adapt** the indexer only where observed Chinese searches still miss useful skills. Maintain the translated data alongside the pins. **Defer** prompt hooks and semantic search until a measured failure at the corresponding stage justifies their runtime cost.

| Maintainer option checked 2026-12-30 | Evidence and decision |
|---|---|
| Existing low-cost model | Prefer a model already available to the maintainer. As a price reference, [GPT-6 Luna](https://developers.openai.com/api/docs/pricing) lists $0.10 input and $0.50 output per million short-context tokens. A hypothetical 100k tokens each way costs $0.06. The pilot did not test that API. |
| Conventional hosted translation | [Google NMT](https://cloud.google.com/products/translate/pricing) lists a 500k-character monthly credit, then $20 per million source characters for one target. At that rate 42,582 characters cost about $0.85 before credit. [Billing](https://docs.cloud.google.com/translate/docs/setup) and [chunking](https://docs.cloud.google.com/translate/quotas) still apply. Use only with approved public inputs and an existing account. |
| Offline CPU translation | The [Apache-2.0 model card](https://huggingface.co/Helsinki-NLP/opus-mt-en-zh) describes a [2020 checkpoint](https://huggingface.co/Helsinki-NLP/opus-mt-en-zh/raw/main/README.md). Local inference worked, but it rendered Lighthouse as 灯塔 and distorted framework names. Keep this option outside the product and review terminology. |

## First release and handoff

The [architecture](../architecture.md#grimoire-discovery-proposal) and [roadmap](../roadmap.md) carry three quality scenarios forward.

- **Q1 · Timely use** — In fresh host sessions, compare the same tasks with and without the cue. Check the first useful open, resulting work, unrelated opens and time. More calls alone cannot justify shipping.
- **Q2 · Discovery** — Repeat the comparison with unseen bilingual requests on the actual pack set. Inspect any lost useful results and verify original descriptions, procedures and files. A misleading automatic selection or altered instructions are unacceptable.
- **Q3 · Maintenance** — Rehearse a pin update, a missing translation and a rebuild without a translator. Stale text must disappear, private data must remain local and the original skill must stay available.

**OPEN_QUESTION** · Do real agents still miss useful entries after the first release because of query language? The maintainer can answer from paired host runs. If they do, trial one approved pack. If they do not, keep the first release alone. Manual refresh at pin review is the proposed default. English searches for Chinese-only content would need a separate trial. The [current CI workflow](../../.github/workflows/ci.yml) runs on pushes and pull requests and requires no schedule change.
