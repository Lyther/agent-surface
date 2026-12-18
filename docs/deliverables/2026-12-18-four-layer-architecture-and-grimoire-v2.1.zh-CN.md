# agent-surface 四层架构演进与 Grimoire v2.1.0 技能治理交付说明

> 代码基线：`agent-surface` `main` `@ 5881dea` | 演进窗口：`2026-12-08` 至 `2026-12-18` | 证据截止：`2026-12-18`

## 1. 背景与演进脉络

在四层架构落地前，多宿主代理配置面临三类具体约束：

- 宿主交付形态分散：同一组工作流需要同时维护扁平命令目录、Kiro steering、Cline workflows、Goose recipes 与 `commands-as-workflows`，各宿主对显式调用的语义声明互不统一。
- 上下文预算与任务通过率拉扯：常驻提示词过长会挤占模型上下文，而粗暴消融或硬性截断又会损害表现。实测中，`ab05` 无配置基线通过率为 `25.0% (8/32)`，`ab08` 上下文消融把通过率从 `40.0%` 压回 `33.3%`，`ab15` 移除人为上限后通过率从 `33.33% (10/30)` 提升至 `43.33% (13/30)`。
- 本地 MCP 构建与钩子升级缺乏隔离：测试构建、依赖安装与发布目录混用容易在失败时留下 `node_modules` 与已发布 `dist/` 失配状态；`HOME` 目录变动后旧钩子也难以在不影响用户钩子的前提下完成替换。

`2026-12-08` 至 `2026-12-18` 期间，主干经由五次提交完成分层治理、显式技能目录统一与运行时加固：

| 提交 | 演进内容 |
| --- | --- |
| `1b950df` | 落地四层架构（`#156`）、`ops-clean` 性能专项、`ops-prune`、`src/` 重构，下线 `openhands`，产出 `ab05` 评测 |
| `543d0e2` | `lint-kernel` 升入 `Layer 2`，引入动态 Grimoire 提示语，依 `ab15` 移除人为上限，依 `ab12–14` 裁剪 `ctf-skills`、`anthropic-cybersecurity-skills`、`tech-leads-club` |
| `7ee272d` | 统一 `Layer 3` 原生显式技能目录，清理旧目标并引入 `exclude_targets`，将 `no-ai-slop` 与 `sanyuan-skills` 转为原生 `skill-pack`（含 `2b1b9e6` QA 修复） |
| `4ceab00` | 将一等专才技能迁入 `mcps/grimoire/skills/`，为可选包增加非阻塞前置依赖告警 |
| `5881dea` | 交付 `Synapse v0.5.0`、`Grimoire v2.1.0`、MCP 暂存构建与失败回滚、安装器与评测 QA 加固及文档整合 |

## 2. Layer 1–4 四层资产架构与跨宿主分发

`agent-surface` 按调用频率与上下文开销将资产拆为 `Layer 1–4`。常驻规则维持小体积，开发核心技能留在原生技能层，显式工作流编译进各宿主原生显式技能目录，长尾专才与外部知识包交给 `Grimoire v2.1.0` 按需索引。

```mermaid
flowchart TD
    SRC["宿主会话与编译分发入口 (agent-surface)"] -->|"常驻注入"| L1["Layer 1: rules/*.md (8 个文件, ~2,708 tok)"]
    SRC -->|"模型按需触发"| L2["Layer 2: skills/*/SKILL.md (8 公开 + 2 private)"]
    SRC -->|"用户显式触发"| L3["Layer 3: commands/ (13 条显式工作流)"]
    SRC -->|"MCP 按需检索"| L4["Layer 4: Grimoire v2.1.0 MCP (索引 13 个 source-pack)"]
    L1 -->|"规则同步"| T1["规则宿主注入 (Goose 与 DSH 不输出)"]
    L2 -->|"开发分类下发"| T2["开发技能目录与 6 个 Subagent (18 个宿主)"]
    L3 -->|"统一编译"| T3["23 个宿主原生显式技能目录 (disable-model-invocation)"]
    P1["27 个一等专才技能 (mcps/grimoire/skills/)"] -->|"schema v5 索引"| L4
    P2["12 个外部 submodule source-pack"] -->|"schema v5 索引"| L4
    L4 -->|"JSON 分页返回"| T4["按需检索输出 (grimoire_search / grimoire_get)"]
```

| 层级 | 源码路径 | 资产规模与构成 | 分发与编译规则 |
| --- | --- | --- | --- |
| `Layer 1` | `rules/*.md` | 8 个纯 Markdown 文件（`code`、`core`、`git`、`hitl`、`repository`、`task`、`test`、`tool`），约 `11 KB` / `2,708` 估算 tokens，零 glob 规则 | 同步至全部支持规则的宿主；Goose 与 DSH 不输出规则 |
| `Layer 2` | `skills/*/SKILL.md` | 8 个公开 `development` 技能（`dev-feature`、`dev-fix`、`dev-refactor`、`dev-spec`、`lint-kernel`、`qa-review`、`qa-trace`、`verify-test`）+ 2 个 gitignored `--category private` 覆盖项（`ops-server`、`ops-swarm`） | 按分类同步；`general` 基线输出 `0` 项；`dev-plan` 退场，改由各宿主使用原生 plan 模式 |
| `Layer 3` | `commands/` | 13 条显式工作流：`1` 条 `general`（`ops-docs`）+ `12` 条 `development`（`arch-{contract,diagram,roadmap}`、`boot-{concept,new,report}`、`ops-{clean,deps,instruction-prune,nuke}`、`ship-{commit,release}`） | 统一编译至全部 23 个支持命令的宿主原生显式技能目录 |
| `Layer 4` | `mcps/grimoire/` 与 `external/` | `Grimoire v2.1.0`（`schema v5`）索引 13 个 `source-pack`：1 个一等专才包 `agent-surface-specialists`（27 项）+ 12 个外部子模块 | 经由 MCP 按需检索与分页读取，不进入常驻启动上下文 |

### Layer 3 显式技能目录统一

全部 23 个支持命令的宿主统一输出原生显式技能目录，并按各自规范关闭隐式触发：

- 通用宿主在技能 frontmatter 中写入 `disable-model-invocation: true`。
- Codex 额外生成 `agents/openai.yaml`，配置 `allow_implicit_invocation: false`。
- Kimi Code 配置 `type: flow` 与 `disableModelInvocation: true`。

原有扁平命令目录、Kiro steering、Cline workflows、Goose recipes 与 `commands-as-workflows` 随本次统一退出维护。

### Subagents 与外部子模块布局

子代理保留 6 个 `development` 角色（`explorer`、`researcher`、`reviewer`、`specifier`、`verifier`、`worker`），分发至 18 个宿主。角色过滤由逐项维护的 `targets:` 改为 `exclude_targets`，其中 `explorer` 与 `worker` 排除 `droid`，Droid 实际获得其余 4 个角色。

仓库共固定 16 个外部 git submodule，按消费形态分为三组：

| 子模块类型 | 数量 | 交付方式与范围 |
| --- | --- | --- |
| Grimoire 索引包 | 12 | 作为外部 `source-pack` 纳入 `Grimoire v2.1.0` 检索 |
| 原生 `skill-pack` | 3 | 直接交付 `archify`、`sanyuan-skills`、`no-ai-slop` |
| 独立 MCP | 1 | 作为独立 MCP 接入 `rea` |

## 3. Grimoire v2.1.0 技能治理与检索契约

### 只读工具契约与双层 FTS5 检索

`Grimoire v2.1.0` 仅暴露两个严格只读工具 `grimoire_search` 与 `grimoire_get`，统一返回纯 JSON、`structuredContent` 与 `SEARCH_GET_HINT`。动态生成的 `SERVER_INSTRUCTIONS` 首行限制在 `<= 250` 字符。

索引库采用 `schema v5` 双层 SQLite `FTS5` 设计：

- 主索引 `skills_fts`：对技能元数据与正文计算 `BM25` 分值，权重配置为 `20.0 / 8.0 / 0.25`。
- 辅索引 `skills_files_fts`：收录辅助文件路径及代码块之外的 H1–H3 标题，文本上限 `4,096` 字符，得分权重乘以 `0.5`。
- 精确裸名置顶：查询与技能裸名精确匹配时，对应结果直接置顶至第 1 位。

### 有界无损分页参数

为控制单次工具响应体积同时保证全文无损可读，`Grimoire v2.1.0` 在列表浏览、文件清单与正文拉取上执行明确上限：

| 分页与读取项 | 参数与上限 | 约束行为 |
| --- | --- | --- |
| 浏览分页 | `BROWSE_MAX_BYTES=8192` | 列表浏览单次返回受限，超界按页续读 |
| 文件清单 | 内联 `2048 B` / `filesOffset` `8192 B` | 内联清单截断在 `2048 B`，完整列表通过 `filesOffset` 按 `8192 B` 续读 |
| 批量文件读取 | `FILE_GET_MAX_BYTES=262144`（`1–20` 路径） | 单次请求覆盖 `1–20` 个路径，总返回上限 `262144 B` |
| 单文件切片 | `offset` `8192 B` | 按 UTF-8 安全边界切片，避免多字节字符截断 |

### 一等专才治理与前置依赖检查

一等专才包 `agent-surface-specialists` 现集中存放在 `mcps/grimoire/skills/`，共计 27 个技能：

- 7 个技能从 `Layer 3` 迁入：`dev-converge`、`ops-pentest-report`、`ship-artifact`、`ship-cicd`、`ship-deploy`、`verify-readiness`、`workflow-orchestrator`。
- CI 门禁将单个专才技能 JSON 体积上限设为 `11,500 B`，当前全部技能均控制在 `<= 10,075 B`；`check.mjs` 禁止残留指向仅存在于 Grimoire 技能的 `/<grimoire-only>` 斜杠引用。

面向存在外部运行时依赖的可选包，`install` 阶段提供非阻塞 `optional: true` 前置检查，缺失时输出告警而不中断安装：

| 可选包 | 非阻塞前置依赖告警项 |
| --- | --- |
| `archify` | `node >=20.12`、`google-chrome` |
| `open-code-review` | `ocr` |
| `playwright-cli` | `node >=20.0`、`playwright-cli` |

## 4. Synapse v0.5.0、暂存构建回滚与工程加固

```mermaid
flowchart LR
    subgraph build ["MCP 暂存构建与发布回滚"]
        B1["测试隔离编译: dist-test/"] --> B2["暂存构建: .npm-stage + dist.next"]
        B2 -->|"原子切换"| B3["已发布产物: node_modules + dist/"]
        B2 -->|"发布失败回滚"| B4["恢复快照: node_modules.prev / dist.prev"]
    end

    subgraph synapse ["Synapse v0.5.0 运行时"]
        SY1["synapse-hook: 零依赖 constants.ts"] --> SY2["OR FTS 查询 + writeTx release()"]
        SY2 --> SY3["游标迁移: 严格 project → global 锁序"]
    end

    subgraph grimoire ["Grimoire v2.1.0 双层检索"]
        GR1["只读入口: grimoire_search / grimoire_get"] --> GR2["双层 FTS5: skills_fts + skills_files_fts"]
        GR2 --> GR3["有界无损分页: JSON + structuredContent"]
    end

    B3 --> SY1
    B3 --> GR1
```

### 暂存构建与原子切换回滚

本地 MCP 的测试编译与正式发布路径完全分离：

- 测试编译产物输出至独立目录 `dist-test/`，不覆盖线上运行产物。
- 正式构建先在 `.npm-stage` 安装依赖并在 `dist.next` 完成编译，通过后再原子切换至 `node_modules` 与 `dist/`。
- 切换异常时基于 `node_modules.prev` 与 `dist.prev` 回滚，且保证 `node_modules` 不会被回滚到早于已发布 `dist/` 的状态。
- 构建子进程环境显式剥离 `NODE_TLS_REJECT_UNAUTHORIZED`。

### Synapse v0.5.0 运行时改进

`Synapse v0.5.0` 覆盖启动延迟、输入解码、检索查询与并发锁序六处底层加固：

- 拆分零依赖 `constants.ts`，降低 `synapse-hook` 启动耗时。
- 标准输入改用按 `Buffer` 分块读取的 UTF-8 解码，避免多字节字符跨块截断。
- FTS 查询在去除填充词后以 `OR` 连接检索词。
- 事务路径在 `writeTx` 中显式执行 `release()`。
- `listLocks()` 与 `claimUnseen()` 保持只读语义。
- 全局到项目游标迁移严格遵守 `project → global` 锁序。

### 安装器与评测 QA 加固

安装与配置解析层完成两项行为修复：

- 安装清单通过 `hook_entries` 跟踪托管钩子条目，在 `HOME` 目录迁移后可干净替换旧 Synapse 钩子，同时保留用户自定义钩子。
- 使用 `--no-mcps` 参数时跳过 `.env` 读取与无实际效果的 MCP 配置解析。

评测与遥测 QA 层完成四项修复：

- 适配 Codex `0.173.0` 的 `custom_tool_call` JS 包装器遥测格式。
- 启用合格样本池过滤，以 `held-out` 作为主分母。
- 修正容器环境下的 `HOME` 路径解析。
- 修正跨分块脱敏时的 `carry` 边界处理。

## 5. 评测证据

五组对照与裁剪实验提供了各阶段决策的实测依据：

| 实验 | 测试范围与条件 | 实测结果 | 对应决策 |
| --- | --- | --- | --- |
| `ab05` | 128 trials（Codex `0.173.0` + `gpt-6-luna`） | `none` `25.0% (8/32)` → `rules` `34.4% (11/32)` → `dev` `50.0% (16/32, McNemar p=0.0215)`、`dev-grimoire` `50.0% (16/32, p=0.0078, 0 regressions)` | 相对无配置基线，`dev-grimoire` 为 8 胜 0 负（通过率由 25% 升至 50%）；相对 `dev` 为 2 胜 2 负、总通过率持平 |
| `ab07` | `ops-clean` 性能专项 | 调和成功率 `0.1166 → 0.8528`，几何平均加速比 `7.06x → 13.62x`（`18/18` 正确） | 保留 `ops-clean` 性能优化工作流 |
| `ab08` | 上下文消融对照 | 通过率 `40.0% → 33.3%` | 避免激进消融有效规则与流程上下文 |
| `ab15` | 移除人为上限对照 | 通过率 `33.33% (10/30) → 43.33% (13/30)` | 移除人为截断上限，改用有界分页与体积门禁 |
| `ab12–14` | 外部技能包评估 | 按实测裁剪 3 个外部包 | 移除 `ctf-skills`、`anthropic-cybersecurity-skills`、`tech-leads-club` |

## 6. 宿主支持边界、退场清单与工程取舍

当前宿主范围划分清晰，已实现 `in_scope` 目标共 24 个（`buildOnly` 为 `0`），其中 7 个在项目级作用域下保持 home-only：

| 范围分类 | 数量 | 目标清单 |
| --- | --- | --- |
| `in_scope`（已实现） | 24（`buildOnly`: 0） | 全部已交付宿主（含 23 个命令宿主、18 个子代理宿主；项目级下 7 个为 home-only） |
| `planned` | 4 | `amp`、`auggie`、`crush`、`warp` |
| `out_of_scope` | 6 | `antigravity`、`gemini-cli`、`iflow-cli`、`roo-code`、`vscodium`、`xcode` |

本轮退场目标与旧机制涵盖三组内容：

- 旧宿主与插件目标：下线 `antigravity` IDE 目标（保留 `antigravity-cli`）、`codex-plugin` 与 `openhands`。
- 旧维护入口与状态文件：移除 `doctor` CLI 与 `legacy-owned.json`。
- 权限覆盖策略：移除强制审批与沙箱覆盖项，仅 Codex 侧 Synapse 保留 `default_tools_approval_mode = "approve"`。

这套架构伴随三处明确工程取舍，后续接入宿主或新增技能包时需在对应边界内权衡：

1. 显式命令统一放弃旧格式兼容。退场扁平命令目录、Kiro steering、Cline workflows、Goose recipes 与 `commands-as-workflows` 后，后续接入的新宿主必须支持显式调用技能元数据，否则无法沿用同一条编译路径。
2. 保留长尾技能完整度会增加一次检索往返。受 `ab08` 与 `ab15` 约束，体系用 `11,500 B` CI 门禁与 `8192 B` / `262144 B` 有界分页替代截断，换取正文无损；调用 `Layer 4` 专才技能时必须经过 `grimoire_search` 与 `grimoire_get` 两步拉取。
3. 可选包运行时缺失延后到调用期暴露。`archify`、`open-code-review` 与 `playwright-cli` 的前置依赖检查采用非阻塞告警，保证基础安装不被环境差异卡断，但未补齐 `google-chrome`、`ocr` 或 `playwright-cli` 时仍会在调用期失败。
