# Architecture

`agent-surface` is a single-process Node CLI (`src/cli.mjs`, Node `>= 20.12`) that compiles canonical Markdown sources into native files and config merges for the [supported hosts](targets.md). Two standalone TypeScript MCP packages under `mcps/` (Node `>= 22.17`, `node:sqlite`) provide local shared memory and on-demand skill retrieval.

## Compiler pipeline

Normal compilation and `check` make zero network calls, and `src/cli.mjs` rejects unknown flags so typos cannot alter a selection.

```text
sources (rules/, skills/, commands/, subagents/, ignores/)
  + pinned submodules (external/) + registries (src/registry/*.json)
                          |
           readers & Ajv Draft 2020-12 validation
                          |
          target adapters, root resolvers & renderers
                          |
       install planner (ownership, limits, notices, merges)
                          |
            file writes -> config/hook merges -> manifests
```

`src/compiler/targets.mjs` declares the target adapters; registries under `src/registry/` declare source kinds, optional services, and asset categories. `src/schemas/` holds the Draft 2020-12 JSON Schemas for registries and subagents.

## Target identity and scopes

One target key maps to one set of native configuration roots. Editions that share roots share one key (Kiro IDE and CLI V3, Kimi Code CLI and extension, Kilo CLI and extensions). Editions that read different roots split into separate keys: `trae`, `trae-cn`, and `trae-cli` stay separate, with `trae` declaring `successors` handovers until each successor claims its paths. Devin CLI has no separate adapter because its default imports already read rules, skills, and MCP servers emitted by other targets.

All targets support both `build` and `install`. Seven are home-only at project scope unless named explicitly or paired with `--dest` (`antigravity-cli`, `codex`, `cursor`, `trae`, `trae-cn`, `trae-cli`, `vscode`), three emit project ignores (`cline`, `cursor`, `kilo`), and `dsh` emits skills only. See [docs/targets.md](targets.md) for routes and host quirks.

## Install ownership and write safety

Each install writes `<installRoot>/.agent-surface/<target>-manifest.json` recording managed files, merged MCP server IDs, and Synapse hook entries. An install first builds each selected first-party MCP server whose launcher is missing or doesn't run a build of this checkout's current sources (`mcps/<id>/install.mjs`) and leaves out a server whose prerequisites cannot be found, then plans every target once. Before it writes to the install root, the planner loads every `<id>-manifest.json` in `<installRoot>/.agent-surface/` (including targets not in the current command) and stops if an existing file at a planned path has other content and no manifest claim (`UNOWNED_DESTINATION`), if a manifest cannot be parsed (`MANIFEST_UNREADABLE`), or if an output exceeds a host byte cap (`OUTPUT_LIMIT_EXCEEDED`).

Shared files (such as `.agents/skills/*` and root `AGENTS.md`) stay on disk until the last owning manifest drops them. Both `--dry-run` and live plans report `SHARED_OUTPUT_UPDATE` when a write changes a file claimed by an unselected target. Adapters with `movedRoutes` retire owned legacy paths only after writing the replacement. There is no multi-file rollback. Each file is written whole, so if an install stops partway through, running it again takes over the files that already hold the planned content and finishes.

`src/compiler/merge.mjs` and `src/compiler/synapse-hook.mjs` update only managed MCP and hook entries using `jsonc-parser`, `@decimalturn/toml-patch`, and `yaml`, preserving sibling keys and comments. Symbolic links below the install root are followed, and a linked settings file stays a link. No target writes host approval, sandbox, or YOLO settings (the sole MCP exception is Codex `[mcp_servers.synapse]`, which sets `default_tools_approval_mode = "approve"` so Synapse writes work when the user sets `approval_policy = "never"`). A server whose launch command finds Node through `PATH` (npx, or a Windows `.cmd` launcher) starts through `src/compiler/mcp-env-launch.mjs`, which puts the Node that ran the install first on the server's `PATH`; `install` copies it to `~/.local/share/agent-surface`.

Live writes to a scope root require `--allow-scope-root` (or `--dest`). `src/compiler/notices.mjs` prints non-blocking warnings when host env vars, missing Claude Code imports, or shared manual-skill roots affect an install, without writing notices into generated files.

## Verification and companion subsystems

`npm run check` validates schemas, target/doc parity, submodule `commit` pins, Grimoire `served_by` rules, rules/ignores, companion links, duplicate procedure names, and the 24,000-byte skill body cap. `npm run check:generated` checks every target’s rendered output and shared `.agents/skills` parity. `npm test` runs install, merge, ownership, prerequisite, and limits suites inside disposable homes.

First-party MCP packages [Synapse](../mcps/synapse/README.md) and [Grimoire](../mcps/grimoire/README.md) auto-merge in each target’s supported [MCP scopes](targets.md). OpenCode 2 loads Synapse through a managed server plugin on POSIX. The other hook integrations merge entries into host JSON files.

## Human notes

F01 — 安装器重复执行大量规划工作
Agree.
F02 — Evals 已经成为第二个独立产品
Our future experiments won't rely on Evals. If we need to run A/B experiments, we can run a simple one. If we need an evaluation platform, we still have the BenchEval.
F03 — Formal Workflow 已经发展成独立编排框架
We remove the workflow series entirely for now (and that line "formal workflow" in rules). Please note that we are going to use other orchestration methods.
F04 — 上一个任务完成后，部分基础设施已经没有实际使用者
Agree. They are already legacy code.
F05 — 安装器承担了过多的依赖管理职责
If we are going to install externals, why do we need all that complex version detection, authorization, etc.? The only thing that we need to do is run the installation procedure of the original externals, or do our extraction/post-processes. We only keep the minimal necessary capability of the installer. Pre-requirements lack? Direct error. That's it.
F06 — Synapse 存在三种交叠的信息传递机制
The reason why we have a PostToolUse hook: Real-time communication is required. I think that we have some misunderstandings. It's not a message publish. When a tool call finishes (or at some other lower-frequency hooks), the CURRENT agent fetches Synapse once for the latest updates. The final goal? When an agent A sends a message or stores a memory with Synapse, other agents can know (or know after a short period of time). Do not consider that publisher-subscriber bloat; there are extremely simple and low-cost implementation methods.
For this one, feel free to do some research and surveys and investigate in academia, engineering, existing projects, community discussions, or even whatever places.
If the passive receive can be implemented, we can retire that active receive (aka memory_wait).
F07 — Commands 和 Skills 存在重复实现及循环依赖
Holy... My fault. We definitely should fix this.
F08 — Host Adapter 存在没有实际消费者的扩展能力
Agree. We don't need dead code.
F09 — 部分生成结果检查不能有效证明功能存在
F10 — 测试与 CI 存在重复执行
Interesting. I always suspect that our tests have some issues. We should not use a random magic hard-coded number.
The removal of tests is also a reduction of complexity — we also need to maintain those tests.
F11 — 指令治理存在多个重复责任主体
The current rules already have a proper length, and I think the contents are concise, useful, and have proved to be better than our previous version. But further refinement is still welcome. And I'd suggest keeping reviewer (subagent) and qa-review (skill) separated. A subagent can be used when we say "subagents are allowed" or "ops-swarm granted" in the prompts. The reviewer is a subject who proceeds with the work, while qa-review is a workflow (a subset of the work).
In fact, I have another thought about the reviewer. You know, one of my agents really loves to be over-defensive and raise some "not real" findings. A true one that we need to fix is that:
(1) Can actually bother someone in REAL-WORLD cases (not those constructed with strict edges).
(2) Is reachable and has an actual impact.
(3) Real blockers that reveal defects in our feature design/implementation. Not a validator of another validator, "more evidence", seal the world, tiny fixes of another patch, or a production-level concern for a simple project — they are all not major or blockers; cap minor.
The most important one: If we are stuck in a fix-review loop, usually, the defects are in our design/implement, not a single piece of code. That's why I put "if you notice any improper design/implementation, please inform me" in the rules. Pity, basically no agents actually do it.
One last concern about qa-review is the "suggested fix". Putting the review and the patch design to the same agent isn't a good idea. Not sure; also worth investigating.
For qa-audit and qa-review: Yes, merge them.
Bootstrap and Lint: Here's one thing that I'm different from a vibe coder: I actually review code. Sometimes, I'll also do some format adjustments, and before I save, my habit is to run the linter once. I'm not sure whether you mean this. If so, please align Bootstrap with the linters, or vice versa — it depends on which one is the best practice for a good code structure/format.
Formal workflow roles: Not sure. Those sub-agents are useful in other conditions. But I'm really curious about why we have the verifier and the reviewer at the same time. I planned a rework of those sub-agents about two months ago. The result is that I proved I'm a lazy dog. Anyway, if the verifier and the reviewer are basically the same, merge them into the reviewer. While you are working, I'll investigate subagents in the meantime.
建议保留的复杂度
Pending Manifest: I'm not sure about this one... The installation isn't a long task, right? Can we just start from the beginning instead of dealing with those complex race conditions, TOCTOU, and edge cases?
用户配置保留: How do we deal with this part currently? I remember that the reason why we have this feature is that we want to implement the "uninstallation". Do you think it is worth keeping?
写入路径安全检查: More context, please. Sounds like some over-defensive concerns that solve no actual problem.
文件执行权限协调: More context, please.
Grimoire 多语言索引: Wait, we have such a cool feature? In fact, I'm thinking about how to improve the (1) usage potential, (2) capability, and (3) maybe others. No work is required for now. I'll do the investigation first.
Private Overlay: Maybe we need to update the leaderboard. If you also think so, I can collect data, and we can work on it.
