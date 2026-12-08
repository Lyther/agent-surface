# Tools In Agent-Surface

## Skills

Always pick the suitable skills that fit your current task. Use Grimoire MCP for more skills.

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

- Do not launch a large number of agents without asking the user.
- Do not launch redundant agents for trivial lookups you can do directly.
- Give each agent clear, self-contained scope and an explicit output target.
- Keep subagents inheriting session model/permission defaults unless the user asks otherwise.

## Shell

Use headless shell commands or use a background monitor. Run long-running commands in the background.
