# qa-trace Scratchpad, Falsification Brief & Report Format

## 1. Anti-Decay Audit Scratchpad

Maintain this state across multi-hop exploration (in working notes, or at the user's `--state` path without secrets). Checkpoint after each entry point, sink cluster, or budget boundary.

```yaml
audit_scratchpad:
  target: "<repo@commit>"
  run_mode: "auto|inspect|safe|tests|dynamic"
  invariants:
    - id: INV-1
      rule: "<invariant statement>"
      surfaces: ["<entrypoint>", "<sink>"]
  ground_truth_facts:      # Lossless: LSP/SCIP, AST/Semgrep, smdb, git, live trace
    - id: GT-1
      tool: "<clangd|scip|treesitter|git|ftrace|pytest>"
      ref: "<file:line or command>"
      fact: "<exact observed symbol edge, lock set, or fix commit>"
  lossy_summaries_and_pruned:  # Never treated as proof of absence
    - scope: "<function/module>"
      summary_or_reason: "<why pruned or summarized>"
  visited_edges: ["<fnA:line -> fnB:line [state]>"]
  candidates:
    - id: F-1
      lens: "<1..6>"
      status: "hypothesis|C2_static|C3_proved|falsified|downgraded"
      summary: "<one line>"
  blind_spots:
    - id: BS-1
      kind: "unresolved_dispatch|missing_build|skipped_branch|unrunnable_target"
      location: "<file:line>"
      impact: "<what remains unverified>"
```

## 2. Independent Falsification Brief

Before reporting any **Critical** or **High** static `C2` candidate that lacks a deterministic runtime/test/sanitizer proof (`C3`), hand it to a fresh `verifier` subagent (and escalate to a cross-family reviewer via `ops-swarm` on contested/high-impact claims). Pass **facts and hypotheses only** — omit confidence assertions or persuasion so the falsifier inspects cold:

```markdown
Falsify Candidate Finding: <F-N>
Claimed Bug Class & Lens: <e.g., TOCTOU / Lens 3 Lifecycle>
Entry -> Sink Path (exact file:line):
  1. <file:line> ...
  2. <file:line> ...
Assumed Broken Invariant: <INV-X>
Assumed Attacker Preconditions: <auth level, concurrency, input shape>

Your task: try to DISPROVE this candidate or prove it unreachable/safe.
Check specifically:
1. Upstream validation, framework coercion, auth middleware, or canonicalization missed above.
2. Whether dispatch/branching actually connects step 1 -> N in real code.
3. Whether preconditions are realistic under production config/deployment.
4. Whether a local non-destructive test/harness can confirm or refute reachability.
Return Verdict: CONFIRMED_C3 | SURVIVES_C2 | DOWNGRADE_C1 (reason) | REFUTED (exact blocking guard file:line).
```

## 3. Full Report Template (for `--report` or formal audits)

```markdown
# qa-trace Audit Report
- Target: `<repo>` (`<commit>`, dirty: `<yes/no>`)
- Mode: `<hybrid|...>` | Run mode: `<auto|...>`
- Deterministic Substrate: `<tools run / unavailable>`
- Scope Caveat: `<exact traced boundaries; "No confirmed findings in traced scope" is never a global verdict>`

## Findings
### [Severity | Confidence | Priority] <ID>: <Title>
- **Lens**: <1-6>
- **Location**: `<path:line>`
- **Causal Chain / Broken Invariant**: <source -> propagation/state transition -> sink or invariant break, citing ground-truth refs>
- **Defense Gap & Assumptions**: <why guards fail or implicit belief breaks>
- **Preconditions**: <required privilege, state, timing>
- **Proof / Falsification**: <reproduction command + observed test/sanitizer/trace output for C3+, OR fresh falsifier verdict for C2>
- **Remediation & Regression Check**: <minimal invariant fix + test discriminating pre-fix failure>

## Blind Spots & Failed Probes
- `<BS-N>`: <unresolved dispatch, pruned scope, or skipped execution + effect on coverage>
```

Redact every credential, token, secret, tenant identifier, private URL, and raw customer payload before writing reports or `--state` files.
