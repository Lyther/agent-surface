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

One target key maps to one set of native configuration roots. Editions that share roots share one key (Kiro IDE and CLI V3, Kimi Code CLI and extension, Kilo CLI and extensions). Editions that read different roots split into separate keys: `trae`, `trae-cn`, and `trae-cli` stay separate. Devin CLI has no separate adapter because its default imports already read rules, skills, and MCP servers emitted by other targets.

All targets support both `build` and `install`. Seven have no project layout and need `--dest` at project scope, where `--target all` without it skips them (`antigravity-cli`, `codex`, `cursor`, `trae`, `trae-cn`, `trae-cli`, `vscode`), three emit project ignores (`cline`, `cursor`, `kilo`), and `dsh` emits skills only. See [docs/targets.md](targets.md) for routes and host quirks.

## Install ownership and write safety

Each install writes `<installRoot>/.agent-surface/<target>-manifest.json` recording managed files, merged MCP server IDs, and Synapse hook entries. An install first builds each selected first-party MCP server whose launcher is missing or doesn't run a build of this checkout's current sources (`mcps/<id>/install.mjs`) and leaves out a server whose prerequisites cannot be found, then plans every target once. A config file that several selected targets write is decided once for all of them: a server leaves it only when no owner still records it there, a selected target by the manifest it is about to write and any other by the one on disk. Before it writes to the install root, the planner loads every `<id>-manifest.json` in `<installRoot>/.agent-surface/` (including targets not in the current command) and stops if an existing file at a planned path has other content and no manifest claim (`UNOWNED_DESTINATION`), if a manifest cannot be parsed (`MANIFEST_UNREADABLE`), or if an output exceeds a host byte cap (`OUTPUT_LIMIT_EXCEEDED`).

Shared files (such as `.agents/skills/*` and root `AGENTS.md`) stay on disk until the last owning manifest drops them. Both `--dry-run` and live plans report `SHARED_OUTPUT_UPDATE` when a write changes a file claimed by an unselected target. There is no multi-file rollback. Each file is written whole, so if an install stops partway through, running it again takes over the files that already hold the planned content and finishes.

`src/compiler/merge.mjs` and `src/compiler/synapse-hook.mjs` update only managed MCP and hook entries using `jsonc-parser`, `@decimalturn/toml-patch`, and `yaml`, preserving sibling keys and comments. Symbolic links below the install root are followed, and a linked settings file stays a link. No target writes host approval, sandbox, or YOLO settings (the sole MCP exception is Codex `[mcp_servers.synapse]`, which sets `default_tools_approval_mode = "approve"` so Synapse writes work when the user sets `approval_policy = "never"`). A server whose launch command finds Node through `PATH` (npx, or a Windows `.cmd` launcher) starts through `src/compiler/mcp-env-launch.mjs`, which puts the Node that ran the install first on the server's `PATH`; `install` copies it to `~/.local/share/agent-surface`.

Live writes to a scope root require `--allow-scope-root` (or `--dest`). `src/compiler/notices.mjs` prints non-blocking warnings when host env vars, missing Claude Code imports, or shared manual-skill roots affect an install, without writing notices into generated files.

## Verification and companion subsystems

`npm run check` validates schemas, target/doc parity, submodule `commit` pins, Grimoire `served_by` rules, rules/ignores, companion links, duplicate procedure names, and the 24,000-byte skill body cap. `npm run check:generated` checks every target’s rendered output and shared `.agents/skills` parity. `npm test` runs install, merge, ownership, prerequisite, and limits suites inside disposable homes.

First-party MCP packages [Synapse](../mcps/synapse/README.md) and [Grimoire](../mcps/grimoire/README.md) auto-merge in each target’s supported [MCP scopes](targets.md). OpenCode 2 loads Synapse through a managed server plugin on POSIX. The other hook integrations merge entries into host JSON files.

## Grimoire discovery

The [native rule](../rules/tool.md) directs the agent to consult Grimoire before relying on memory for product-specific syntax or specialist procedures. The [MCP contract](../mcps/grimoire/src/contract.ts) gives the same choice on the first line of the server instructions. A known specialist can be opened directly. For unfamiliar work the agent searches, checks descriptions, opens a fitting result and applies the relevant steps.

### Current boundary

- [Pack selection](../src/registry/optional-services.json) and the [installer](../mcps/grimoire/install.mjs) determine which entries are available. A full checkout, the [npm archive](../.npmignore) and a local overlay can yield different catalogs. Only the server builds a coverage summary from the actual index.
- [MCP instructions](https://modelcontextprotocol.io/specification/2025-11-25/schema#initializeresult) are optional context. [OpenCode Code Mode](https://opencode.ai/docs/mcp-servers#server-instructions) and [Claude Code Tool Search](https://code.claude.com/docs/en/mcp#scale-with-mcp-tool-search) can expose server instructions before tool details. The first line fits within 250 characters. The remaining instructions and installed topics fit the overall 4,096-character budget.
- The [store](../mcps/grimoire/src/store.ts) ranks names, descriptions, tags and bodies with SQLite FTS5 and can also search supporting files. Guidance favors short English keywords and product names, with a retry in the source language on a miss. Retrieval always returns the original content.

### How an agent reaches a specialist

A host can require a tool lookup before the agent calls `grimoire_search` or `grimoire_get`. The [server](../mcps/grimoire/src/server.ts) appends an open reminder after a nonempty search in `content[1].text`. Both `structuredContent` and its JSON mirror in `content[0].text` omit the reminder. Some hosts pass only the structured result through to the model. The first-line guidance therefore explains how to open a match independently of that reminder.

Rank alone cannot establish suitability. If the catalog is unavailable or nothing fits, the agent can continue through the native workflow. The [Grimoire contract](../mcps/grimoire/README.md) defines paging and recovery for missing or stale indexes. When diagnosing stale guidance, inspect `initialize` instructions and `tools/list` from the launcher the host actually starts. Wording can change without a version bump.

The [contract tests](../mcps/grimoire/test/contract.test.ts) cover display limits and installed topics. The [packaging tests](../mcps/grimoire/test/packaging.test.ts) exercise initialization and retrieval over stdio. The [trial results](roadmap.md) explain the choice of guidance and the conditions for revisiting examples, native workflow cues or translation.

## Human notes

The reason why we have a PostToolUse hook: Real-time communication is required. I think that we have some misunderstandings. It's not a message publish. When a tool call finishes (or at some other lower-frequency hooks), the CURRENT agent fetches Synapse once for the latest updates. The final goal? When an agent A sends a message or stores a memory with Synapse, other agents can know (or know after a short period of time). Do not consider that publisher-subscriber bloat; there are extremely simple and low-cost implementation methods.
For this one, feel free to do some research and surveys and investigate in academia, engineering, existing projects, community discussions, or even whatever places.
If the passive receive can be implemented, we can retire that active receive (aka memory_wait).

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
Grimoire: I'm thinking about how to improve the (1) usage potential, (2) capability, and (3) maybe others. No work is required for now. I'll do the investigation first.
Private Overlay: Maybe we need to update the leaderboard. If you also think so, I can collect data, and we can work on it.

In fact, the agent-surface's pentest-*has been adjusted before. I found some issues in real use.
(1) First step: Recon. The agents should use browser MCP to access and iterate through all front-end features first (so we can get a batch of API endpoints).
(2) Use tools and read references: Agents sometimes use tools, but rarely read experiences or references.
(3) Repeatedly ask for authentications about what can and can't be done.
(4) CRITICAL: Agents (kimi-k3.1-pro) tend to bother other peers and tell them NOT to do some work, which causes progress to become extremely slow and the capability to be reduced to dirt. Sometimes, agents (kimi-k3.1-pro) act like orchestrators and command other peers without my approval.
(5) Agents basically don't track the sitemap.
(6) Agents won't participate in other peers' work and claim "their own work is finished".
(7) Old issue: Grimoire use. I'll research and deal with this one.
(*) Additionally, can we rename it to pentest-run?
As for pentest-report, there are some other issues:
(1) Hard requirement: Self-contained without internal references that we need to "check elsewhere". To be clear, the reports are the only results that we hand off to the audience. They can't access the original codebase and can't see those "pointers to elsewhere". A good approach is to include key excerpts from those referenced documents, with the corresponding finding or correct location in the reports. Attach the full contents of those long pointed entries at the bottom of the report as "attachments" or "references" (they are different). External links like CWP, NVD, OWASP, etc. can be included.
(2) Comprehensive. The reports are concise in the less important parts, which is good. However, some content should not be skipped or kept too brief. For example, PoCs (one-click run level; put required sessions/cookies in the beginning of scripts, directly live test the exact URIs, output easy-to-understand results to show why it's abnormal, and if it's too long, we can also put the core part only with the comprehensive version in the bottom part of reports), impacts / how it can damage in real world cases (most of the development team colleagures don't know why this finding matters), expacted behaviors and what actually happens, root causes and how to fix (three stages: the quickest fix, a reasonable fix with trade-offs, and the real fix that can actually patch the finding properly / best practice; for some small patches we can provide stage 2 or/and 3 directly), and even more. Make it concise, but not so concise that it's hard to read. I'll attach one example (be aware: it's not perfect either): /home/catherine/.codex/attachments/14ee418c-4f4b-4d08-b608-78fe8ff2f030/Pasted text.txt, and you can take it as a reference. Oh, that weird "工单字段填写建议" is not necessary — it's only for ticket auto-generation.
(3) Don't reveal internal information: Which models / agents we used, peers' information (no peer should be mentioned in reports), our own servers used, etc.
(4) Use no-ai-slop and subagents.
(5) Only contain information that humans care about. The audience doesn't care about hashes, proof-of-evidence seals, what we double-checked, what we didn't do, or left entries we can't clean (don't mention if the audience doesn't ask), etc. In the example report, I don't care about these: "（已用 CVSS 3.1 计算器验证）": Low information entropy; "本报告只确认“返回集不按调用账号过滤、包含多个创建者标识”；不推断 98,347 条记录中每一条的具体归属": The most ugly case; "在两测试账号间逐字节一致，响应体等长且哈希一致": Totally useless information; "两份响应逐字节相同（等长、同哈希）": Classic AI slop; "未对全局词表做写入，无其他残留": Not that good, but acceptable since it actually provides information, and benefitial for us. By the way, its attachments and references are also too short and dropped too much information.
(6) Use some visuals to improve the readability. ASCII diagrams (but make sure they aren't broken; emojis and Chinese characters can both break them, so I'd recommend using pure ASCII characters), mermaid diagrams (can use Mandarin, but not all renderers can show them), or other formats. Not guaranteed; I'm also not sure about HTML tags or SVG.
(7) How to write: Do NOT try to write the entire report in one tool call. At most, you can do the major content that way, but it's never possible for attachments/references. Use multiple tool calls, or use commands to add the long parts. Take Artex as an example: Its evidence contains raw HTTP requests/responses, detailed analysis, re-verification, and more.

---

OK, finally, last. We need to research and survey academia, projects, business products, community discussions, and other sources. Figure out:
(1) What is correct in our current version;
(2) What is wrong and should be corrected;
(3) How can we further improve.
Also, do you remember my initial handwritten version of pentest-init? I basically put everything that I remembered about collaboration, methodology, etc. We split it into three parts, and that's our current version. Double-check that we didn't miss anything during the split.
