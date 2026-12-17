---
name: ops-instruction-prune
phase: improve
description: "Audit unstructured agent-facing text (skills, commands, references, architecture/spec docs; optional project-local AGENTS.md/rules), move enforceable claims into code/lints/tests, and gate cuts with blinded ablation."
---

## Objective

Treat unstructured agent-facing text as a liability by default: audit in-scope prose, replace as much of it as possible with executable code, types, lints, hooks, and tests, and prove empirically via blinded ablation what text actually earns its context window.

## Input

- `Target` (default `.`): repository root to audit.
- `Scope` (default `skills, commands, references, docs`): unstructured non-rule agent-facing text (`skills/`, `commands/`, `references/`, architecture/spec markdown docs).
- `IncludeRepoRules` (default `false`): set `true` when auditing an external application repository to include project-local `AGENTS.md`, `CLAUDE.md`, and `.cursor/rules/`. Global always-on user rules (`rules/*.md`, user-global `AGENTS.md`) remain protected and untouched unless explicitly overridden.
- `Mode` (default `inspect`):
  - `inspect`: Step 1 inventory and classification only (read-only).
  - `prune`: Steps 1–2 only (move enforceable rules into checks/code and prune dead prose cleanly across all audited files so Step 3 ablation can run externally).
  - `apply`: full Steps 1–4 including blinded ablation before adopting uncertain cuts or keeping surviving text.

## 1. Inventory

List every in-scope doc, skill, command, and reference file, its byte size (and approx `bytes / 4` tokens), and classify each non-trivial claim into:

- **Restates code or types** — delete. Canonical truth belongs in code, types, schemas, linters, and CLI help.
- **Mechanically enforceable** — convert into a linter, compiler check, typed API, hook, or test first, then delete the prose.
- **Irreducible judgment call** — candidate to keep ONLY if concise, non-obvious, and genuinely uncheckable by tooling. Invert the burden of proof: verbose templates, repeated rules, workflow ceremony, and textbook software-engineering advice fail by default and rely on Step 3 ablation to prove any cut was load-bearing.

## 2. Prune and Enforce (`prune` / `apply`)

1. Move mechanically enforceable claims into CI/lints/checks/tests first.
2. Delete all dead, duplicated, and restated prose across every audited file, shrinking surviving instructions to only what automated checks and baseline rules cannot catch. Keep required frontmatter/trigger contracts intact.
3. Run the repository's validation checks and tests before advancing.

## 3. Blinded Ablation Eval (`apply`)

Before keeping any remaining instructions/skills or shipping uncertain cuts:

1. Pick 1–2+ representative real tasks that actually exercise the text under test, with an objective rubric and stress tests.
2. Pre-register a prune rule before running (e.g., drop the larger text set unless its median/pass rate beats or clears a threshold over the smaller set without regressing key checks).
3. Run `>=3` fresh isolated replicates per condition on clean commits differing ONLY in the text under test:
   - `A`: full current non-rule instructions/skills (with baseline rules identical)
   - `B`: pruned non-rule instructions/skills (with baseline rules identical)
   - Optional `C`: minimal baseline (`0` skills/extra docs)
4. Audit transcripts for leaks (verify which files were actually opened vs merely sitting idle in the prompt).
5. Grade blinded diffs and built artifacts (strip branch names, SHAs, and notes) using automated verifiers or a separate judge model.

## 4. Report and Finalize

Report the scorecard, which docs/skills were never opened, and where extra text hurt or helped. Delete everything that fails the pre-registered prune rule. Turn any recurring failure modes into tests or lints, not new prose. Do not commit or push unless requested (`rules/git.md`).
