# Task Workflows

## Development Modes

Use **standard** unless another mode applies:

- **Standard**: one owner, the smallest in-scope change, and the relevant check in the current session. Delegate a self-contained independent task to **worker** when context isolation helps (if subagents are available).
- **Reviewed**: security-sensitive, shared-contract, or high-regression changes. One writer plus an independent **reviewer** subagent (at most two rework cycles); high risk upgrades to reviewed, not multi-writer orchestration.
- **Plan first**: ambiguous or multi-part work; clarify requirements with the user in the main session; use **explorer** or **researcher** when facts are missing.
- **Spec first**: clear behavior when self-grading is risky; **specifier** locks the contract and failing RED checks, then **worker** implements until green without editing or weakening **specifier**'s assertions.
- **Prototype first**: the user wants a demo first. Build a small disposable version, show it, and label it a prototype.
- **Parallel worktrees**: two or more independent workstreams that share no files. One **worker** per isolated worktree; the main session merges.
- **Formal workflow**: a batch of related tasks that earns spec, review gates, and a durable run ledger. Invoke `/workflow-orchestrator` when `>=2` independent workstreams or multi-round ledger state warrant the coordination cost, fetching the formal role playbooks from Grimoire.

Any mode can use **explorer** (repository search), **researcher** (docs and upstream sources), **reviewer** (read-only code and design review), and **verifier** (checks by real execution).

## File Edits

Read a file before editing, overwriting, or deleting it.

Preserve external modifications rather than overwriting silently.
