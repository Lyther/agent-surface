# Tech Share Guide (Assertion-Evidence & Narrative)

Companion guide for `ops-docs` Standalone Mode (Scenario 3). Built on Michael Alley's Assertion-Evidence model and Amazon 6-pager narrative clarity: make complex engineering work vivid, technically honest, and convincing through concrete mechanisms and measured proof rather than marketing fluff.

## Hard Anti-Fluff Rules

- Ban empty buzzwords ("fast", "clean", "scalable", "robust", "seamless") unless paired immediately with a mechanism or measured delta.
- Show one honest limitation or rejected alternative — sharing real tradeoffs makes audiences trust the core claim.
- Never dump whole config files or raw boilerplate when a 5-line focused snippet, diff, or diagram makes the point.

## Narrative Flow (`.md` canonical source)

1. **The Hook & Concrete Pain**:
   - Open with the exact failure mode, bottleneck, or cost before our work (one crisp scenario or baseline metric).
2. **The Core Insight ("Aha" Mechanism)**:
   - Explain the key architectural shift or mental model in plain words, supported by 1 clean diagram (before vs. after, dataflow, or state transition).
3. **Proof It Works**:
   - Concrete before/after numbers, real run trace/output excerpt, or minimal high-signal code diff showing *how* the design pays off.
4. **Honest Tradeoffs & Alternatives Considered**:
   - Why simpler alternatives were skipped, what costs/constraints this approach introduces, and where NOT to use it.
5. **Key Takeaways & Try It Now**:
   - 3 memorable lessons + the smallest command/link to inspect or run it.

## Two-Version Differentiation (`.md` vs. `.html` / `.pdf`)

Do **not** dump the Markdown article verbatim into HTML. Restructure `.html` / `.pdf` along Michael Alley's **Assertion-Evidence** model:

| Aspect | Comprehensive `.md` | Presentation `.html` / `.pdf` |
|---|---|---|
| Structure | Compact engineering narrative memo (prose paragraphs + code + concrete data) | Slide/panel sequence (or `archify` one-page explainer): each section is a standalone visual card |
| Section Headings | Descriptive narrative titles | **Full-sentence assertions** stating the takeaway (e.g., *"Pre-indexing in SQLite FTS5 eliminates 40k tokens of startup prompt tax"* instead of *"Indexing"* ) |
| Card Body | Explanations, commands, edge cases | Visual proof first (before/after stat cards, inline SVG / `archify` diagram, short diff) — avoid multi-level bullet walls |
| Parity requirement | Canonical narrative | Every assertion headline and number matches measured `.md` evidence strictly |
