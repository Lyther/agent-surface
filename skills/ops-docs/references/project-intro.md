# Project Introduction Guide

Companion guide for `ops-docs` Standalone Mode (Scenario 1). Built around BLUF (Bottom Line Up Front), the C4 Model (Context -> Container), and trimmed `arc42` essentials: help any unfamiliar technical or product reader understand what the project is, why it exists, how it works, what is verified today, and how to run it without drowning in a directory tree dump.

## Structure (`.md` canonical source)

1. **Identity & 30-Second Value (BLUF)**:
   - Compact header metadata: title, version/commit + date/cutoff, target users/audience, maturity/status (`prototype`, `MVP`, `core`, `usable`, `production`).
   - Answer in 3 sentences: **What is it?** **What problem does it solve?** **Why choose it over status quo?**
2. **System Context & Mental Model (C4 Level 1–2)**:
   - Who calls it, what external systems/dependencies it touches, and its primary deployable/runtime blocks (Mermaid or SVG diagram + 1-line role per block). Never paste raw file listings as "architecture."
3. **Core Capabilities & Key Interfaces**:
   - Group features by user outcome, paired with the concrete public entrypoints (CLI commands, API endpoints, MCP tools, config files, SDK functions) and at most 1 minimal real example each.
4. **How One Request / Workflow Runs**:
   - Concrete end-to-end runtime trace across components, including error/fallback behavior.
5. **Verified State, Limitations & Non-Goals**:
   - What actually ran and passed (tests, benchmarks, supported platforms) vs. explicit non-goals, known gaps, and unverified areas.
6. **Quickstart & External References**:
   - Copy-pasteable minimal prerequisites + install/run command with expected observable output, plus external `https://` links (zero repo-relative paths).

## Two-Version Differentiation (`.md` vs. `.html` / `.pdf`)

| Aspect | Comprehensive `.md` | Presentation `.html` / `.pdf` |
|---|---|---|
| Emphasis | Complete architecture, interfaces, config flags, caveats, setup steps | Hero summary card, C4/`archify` visual architecture, capability grid, status/limitations callout |
| Narrative density | Full technical prose & tables | Scannable blocks, metric/capability badges, tight visual hierarchy |
| Parity requirement | Canonical source of truth | Capabilities, maturity claims, versions, and caveats match `.md` strictly |
