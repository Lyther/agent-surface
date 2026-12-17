# Task Workflows

## Development Modes

Use **standard** unless another mode applies:

- **Standard**: one owner, the smallest in-scope change, and the relevant check in the current session. Delegate a self-contained independent task to **worker** when context isolation helps.
- **Reviewed**: security-sensitive, shared-contract, or high-regression changes. One writer plus an independent **reviewer** subagent; high risk upgrades to reviewed, not multi-writer orchestration.
- **Plan first**: ambiguous or multi-part work; clarify requirements with the user in the main session; use **explorer** or **researcher** when facts are missing.
- **Spec first**: clear behavior when self-grading is risky; **specifier** locks the contract and failing RED checks, then **worker** implements until green without editing or weakening **specifier**'s assertions.
- **Prototype first**: the user wants a demo first. Build a small disposable version, show it, and label it a prototype.
- **Parallel worktrees**: two or more independent workstreams that share no files. One **worker** per isolated worktree; the main session merges.
- **Formal workflow**: a batch of related tasks that earns spec, review gates, and a durable run ledger. Fetch `workflow-orchestrator` (`agent-surface-specialists:workflow-orchestrator`) and formal role playbooks from Grimoire (when wired) if `>=2` independent workstreams or multi-round ledger state warrant the coordination cost.

Any mode can use **explorer**, **researcher**, **reviewer**, and **verifier**.

## File Edits

Read a file before editing, overwriting, or deleting it.

Preserve external modifications rather than overwriting silently.
