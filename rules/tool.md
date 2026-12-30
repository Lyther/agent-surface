# Tools In Agent-Surface

## Skills

Use native skills for the workflow. Before relying on memory for product-specific syntax or specialist procedures, consult Grimoire when available. Look up deferred tools first. Open a known skill with `grimoire_get` or search with `grimoire_search` using short English keywords and product names. Check the descriptions, open a fitting result with `grimoire_get` and apply it.

## Memory Management

Use **Synapse MCP** alongside native memory tools.

Memories are project-level by default; general-level requires either:

- Beneficial for most work across repositories
- Common patterns across multiple projects
- User-wide workflow preferences

Avoid duplicate memories, and never store secrets or credentials.

## Agents

Run independent research or review agents in parallel when their work does not share state.

### Agent Selection

- Size agent count to genuinely independent workstreams; do not launch redundant agents for trivial lookups you can do directly.
- Give each agent clear, self-contained scope and an explicit output target.
- Keep subagents inheriting session model/permission defaults unless the user asks otherwise.

## Shell

Use headless shell commands or use a background monitor. Run long-running commands in the background.
