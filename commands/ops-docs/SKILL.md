---
name: ops-docs
phase: improve
description: "Use when aligning repository docs (moves, merges, rewrites) or authoring standalone deliverables — Project Introduction, SOP, Tech Share, Comparison/Reproduction Report, or custom documents (comprehensive Markdown + presentation HTML/PDF by default). Security engagement reports use ops-pentest-report."
---

## Objective

Make documentation true, usable, and shaped to the reader's job. Choose the mode from the request:

- **Repository Mode**: maintain canonical repository docs (align claims, merge duplicates, reorganize files, fix links).
- **Standalone Mode**: deliver self-contained external artifacts tailored to their genre rather than forced into one template.

A request to write, create, hand off, or produce a document authorizes drafting it directly; return only an outline or plan when asked or for an ambiguous repo-wide restructure.

## Core Rules

1. **Ground every fact**: verify claims, commands, APIs, schemas, counts, and test/benchmark metrics against live source, manifests, logs, or experiment artifacts before writing; never invent numbers, baselines, owners, or readiness.
2. **Boundary & linking**: inside a repository, keep one canonical home per fact and link to it. In standalone deliverables, forbid repo-relative links (`./`, `../`, `file://`) and private shorthand (external `https://` links allowed), and record source revision + evidence cutoff.
3. **Two-version default (Standalone Mode)**: unless the user asks for Markdown-only or HTML-only, deliver BOTH:
   - **Comprehensive Markdown (`<slug>.md`)** — complete self-contained source with full architecture/methods, commands, tables, and reproducibility appendices.
   - **Presentation HTML + rendered PDF (`<slug>.html` + `<slug>.pdf`)** — visually restructured deliverable per [references/presentation-html-pdf.md](references/presentation-html-pdf.md) (offline-safe, zero CDN/external assets, print-ready CSS `@page` + headless Chrome `--print-to-pdf`).
4. **Strict fact parity**: `.html` / `.pdf` may reorganize hierarchy, condense raw appendices, and add visual cards or diagrams (`archify` or inline SVG), but every number, verdict, rating, and limitation must match `.md` without drift.
5. **Lean scope**: omit unrequested enterprise paperwork (`SRS`, `PRD`, `BRD`, ISO boilerplate) and empty sections; state blocking unknowns with impact and owner explicitly.

## Repository Mode

1. **Reconstruct reality**: inspect repo layout, manifests, real entrypoints, existing docs, tests, and recent commits; deep-read only what changes or needs verification.
2. **Diagnose**: rank contradictions, competing sources of truth, dead/misplaced files, poor hierarchy, and buried conclusions. Use Diátaxis (tutorial, how-to, reference, explanation) as a compass for reader needs, not a folder straitjacket.
3. **Apply & align**: execute the smallest clean structural fix (move, merge, rename, rewrite, delete), relocating live facts before deleting stale files and updating inbound links while keeping unrelated user edits intact.
4. **Verify**: check commands, links, single-owner facts, and remaining gaps; leave no orphan docs or unresolved placeholders.

## Standalone Mode

Resolve the scenario, audience, output stem/path, source baseline, and evidence cutoff before drafting. Ask one focused question only if missing input changes scope, disclosure, or thesis; otherwise draft the complete deliverable and mark open gaps.

| Scenario | Guide | Core Shape |
|---|---|---|
| Project Introduction | [references/project-intro.md](references/project-intro.md) | 30s value + C4 overview + verified capabilities, boundaries, quickstart |
| SOP / Runbook | [references/sop.md](references/sop.md) | Blast radius + Inputs (`export`) + atomic `I -> A -> O -> V` + inline rollback + Outputs |
| Tech Share | [references/tech-share.md](references/tech-share.md) | Pain point -> core insight -> proof -> honest tradeoffs (Assertion-Evidence in HTML) |
| Comparison / Reproduction Report | [references/comparison-repro.md](references/comparison-repro.md) | Verdict first + fair SOTA & env disclosure + repro fidelity + variance/validity |
| Pentest / Security Report | `ops-pentest-report` (Grimoire) | Hand off to `ops-pentest-report` for CVSS v4.0, ATT&CK, TLP, `F-NNN`/`EVD-NNN` |
| Custom / Ad-hoc | No fixed template | Apply user's stated shape + Core Rules + [references/presentation-html-pdf.md](references/presentation-html-pdf.md) |

Author and verify `<slug>.md` first as if the repo and chat history were unavailable, then produce `<slug>.html` and `<slug>.pdf` (report PDF `blocked` with missing prerequisite if neither headless Chrome nor `playwright-cli` is available).

## Output & Related

- **Repository Mode**: report changed/moved files, verified claims, link/command checks, and remaining gaps.
- **Standalone Mode**: deliver the finished `.md`, `.html`, and `.pdf` artifacts at the requested or repo-local stem (e.g., `docs/deliverables/YYYY-MM-DD-<slug>.{md,html,pdf}`); never substitute an outline for deliverables.
- Related: `ops-pentest-report` (Grimoire `agent-surface-specialists:ops-pentest-report`, security engagement reports), `/boot-report` (internal repo health/status brief), `archify` (standalone diagrams & one-page explainers), `/arch-roadmap` / `/arch-contract` / `/arch-diagram` / `/boot-concept` (architecture design), `/ops-clean` / `/ops-instruction-prune`.
