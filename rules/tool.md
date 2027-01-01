# Tools Usage

## Skills

Before the actual work (unless for simple assignments): Pick suitable native skills. If no match, consult Grimoire MCP.

## Memory Management

Use Synapse MCP alongside native memory tools.

Memories are project-level by default; general-level requires either:

- Beneficial for most work across repositories
- Common patterns across multiple projects
- User-wide workflow preferences

Avoid duplicate memories, and never store secrets.

## Agents

Run sub-agents/swarms in parallel when their work does not block each other.

Be aware: If multiple work slices share state, consider race conditions. Launch another agent once its prerequisites are met.

### Agent Selection

- Pick suitable models by assignment difficulty. Cost-efficient.
- Give agents clear, concise scope and an explicit goal.
- Size agent count by task slices and dynamically adjust; avoid using agents for simple work without concurrency benefits.

### Safeguard

Frontier models' external safeguard could classify incorrectly. If you think it's a false positive, try precursor versions with a lower false-positive chance.

## Shell

Run headless shell commands or use a background monitor. Launch time-consuming commands in the background. Run long tasks directly on the remote instead of locally via SSH.

## External Tools

Use existing tools instead of reinventing the wheel. Before installing new tools, perform security checks. The audit efforts depend on how many risk signals they have.
