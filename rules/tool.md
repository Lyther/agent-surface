# Tools In Agent-Surface

## Skills

Load a matching skill only when the task genuinely benefits from its procedure (non-trivial feature/fix work, PR iteration, diff review, security tracing, test-integrity audit, formal docs, or parallel investigation). Skip skills for simple questions, trivial edits, or tasks already covered by these rules.

Grimoire is an MCP server (not a skill) serving extra specialist procedures (security, forensics, reverse engineering, CTF, architecture/kickoff, Linux kernel C, formal workflow roles, DB migrations, release/CI packaging, perf/fuzz verification, diagrams, copy-editing). When configured, load `grimoire_search` via tool search if deferred and invoke it only when the task enters such a specialist domain.

## Memory Management

Use **Synapse MCP** when available alongside native memory tools: call `memory_recall` on multi-session or architectural/convention choices (skip on trivial single-file edits), and `memory_remember` to store confirmed durable decisions or conventions. Put teammate-shared repo rules in `AGENTS.md` only when asked; do not persist transient one-offs or edit `rules/*.md` unasked.

Memories are project-level by default; general-level requires either:

- Beneficial for most work across repositories
- Common patterns across multiple projects
- User-wide workflow preferences

Avoid duplicate memories, and never store secrets or credentials.

## Agents

### Parallel Task Execution

Run independent research or review agents in parallel when their work does not share state:

- **Good**: Launch parallel subagents for independent bounded tasks (e.g., auth security analysis, cache performance trace, session-lifecycle call-path tracing).
- **Bad**: Run independent read-only investigations sequentially when parallelism is supported.

### Agent Selection

- Do not launch a large number of agents without asking the user.
- Do not launch redundant agents for trivial lookups you can do directly.
- Give each agent clear, self-contained scope and an explicit output target.
- Keep subagents inheriting session model/permission defaults unless the user asks otherwise.

## Shell

Never run unbounded streaming or interactive commands (`tail -f`, `watch`, interactive `top`) in a blocking shell; bound with `--tail`/`timeout` or use a background monitor.
