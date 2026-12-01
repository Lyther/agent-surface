# SOP Guide (Input-Action-Output Contract)

Companion reference for `ops-docs` Standalone Mode (Scenario 2), and reusable for client verification SOPs alongside `ops-pentest-report`. Modeled on the Google SRE Runbook & PagerDuty $I \to A \to O \to V$ manifesto: treat an SOP like executable control code, not corporate bureaucracy. Omit ISO administrative boilerplate unless audit/regulatory sign-off explicitly requests it.

## Structure (`.md` canonical source)

1. **Contract Header (Control Panel)**:
   - **Goal / Outcome**: exact end state in one sentence.
   - **Trigger / When to run** & **When NOT to run** (nearest alternative).
   - **Blast Radius & Abort Conditions**: maximum scope touched, irreversible point, and exact stop triggers.
   - **Owner & Last Verified**: role/team + `YYYY-MM-DD` against `<env/build>`.
   - *(Optional, only when audit sign-off is required: add Document ID, Approver, Effective/Review dates.)*
2. **Inputs**:
   - Table: `Input | Required Format | Source / Secret Store | Example / Safe Placeholder` (never paste raw secrets).
   - Ready-to-export shell block (`export TARGET=...`) if CLI-driven.
3. **Pre-Flight Check (Read-Only)**:
   - Exact read-only commands + expected pass conditions so an operator fails at minute 1 instead of half-way through a mutation.
4. **Atomic Steps (`Input -> Action -> Output -> Verify`)**:
   Every step follows this compact shape and tags its side-effect class (`[READ-ONLY]`, `[MUTATES]`, or `[IRREVERSIBLE]`):

   ```markdown
   ### Step N `[MUTATES]` — <imperative action>
   - **Input**: `<vars / state>`
   - **Action**:
     ```sh
     <exact copy-pasteable command or UI path>
     ```
   - **Expected Output**: `<exact stdout / HTTP status / UI state>`
   - **Pass Condition (`Verify`)**: <binary True/False check> -> if False, stop and execute Rollback below.
   - **Inline Rollback**: `<exact undo command>` (for `[IRREVERSIBLE]` steps, place a `STOP & CONFIRM` precondition right before Action and state post-failure recovery).
   ```

5. **Outputs & End-State Verification**:
   - Table of concrete outputs produced (`Artifact / Resource | Location | Expected Verified Value`), plus a redacted excerpt of real dry-run or staging output when available (never write "verify it works").
6. **Escalation**:
   - Stop criteria, owner role, exact captured state to attach (`Step N stdout/stderr`, input IDs).

## Two-Version Differentiation (`.md` vs. `.html` / `.pdf`)

| Aspect | Comprehensive `.md` | Presentation `.html` / `.pdf` |
|---|---|---|
| Emphasis | Copy-pasteable terminal/automation source with full flags and inline rollback | Emergency operator checklist: top Blast Radius banner, Inputs summary box, color-coded `[READ-ONLY]`/`[MUTATES]`/`[IRREVERSIBLE]` step cards, Outputs sign-off table |
| Print safety | Linear Markdown blocks | Every step card wrapped with `break-inside: avoid` so a command and its rollback never split across PDF pages |
| Parity requirement | Canonical source | Identical flags, order of steps, pass thresholds, and rollback actions |
