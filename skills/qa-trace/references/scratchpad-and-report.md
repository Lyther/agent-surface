# Subagent Dispatch Briefs, Per-Run State Ownership & Output Templates

## 1. Subagent Offloading Briefs (Protecting Lead Context)

Pass **only compact facts and the 4-slot Path State Vector** to subagents—omit your conversational history so subagents start cold and focused. All three roles run **strictly read-only** under session model/permission defaults (`rules/tool.md`) and never edit repository files.

### A. `Spur Probe` Brief (Lateral Anomaly / Unwind / Race Branch)

Dispatch whenever the Lead spots a suspicious side branch while tracing a primary trunk:

```markdown
ROLE: qa-trace Spur Probe (Max Depth: 4 hops — Strictly Read-Only, Session Model Defaults)

Trunk Origin: <file:line> inside <fn_name>
Inherited Path State Vector:
  - Execution/Lock Context: <e.g., softirq / rcu_read_lock + spin_lock(&ar->data_lock)>
  - Live Ownership & Refcounts: <e.g., skb owned, sta refcount +1, vif registered>
  - Input/Taint Bounds: <e.g., nla_len validated <= 256, user-controlled cmd_id>
  - Pending Spurs: <queued lateral branches already scheduled by Lead so this probe does not re-chase them>

Spur Question to Answer:
  <Single falsifiable question, e.g.: "If foo_hw_send() at line 412 returns -EBUSY and jumps to err_out, does it leak the already-elevated sta refcount?">

Instructions:
1. Follow ONLY this spur to its sink, guard, or 4-hop boundary using lossless symbol lookups (`nl -ba` / LSP / `smdb`). Do not modify repository files.
2. Return any reusable callee summary or verified guard directly in your structured response (or write your own per-agent shard `<state_dir>/spur-<id>.json` if `--state` was provided).
3. Return <= 15 lines:
   - VERDICT: `HIT_C2_CANDIDATE` | `SAFE_GUARDED` | `UNREACHABLE` | `BLIND_SPOT`
   - EXACT_CHAIN: `file:line -> file:line` with observed state delta
   - BLOCKING_GUARD_OR_BROKEN_INVARIANT: exact line evidence
```

### B. `Callee Summarizer` Brief (Opaque Heavy Function)

Dispatch when a trunk hits a large callee (250+ LOC) whose full source would pollute the Lead's window:

```markdown
ROLE: qa-trace Lossless Callee Summarizer (Strictly Read-Only, Session Model Defaults)
Target Symbol: <fn_name> at <file:line>
Caller Context: <held locks, execution context, argument constraints>

Extract ONLY ground-truth facts (cite exact `file:line` for each) and return them directly to the Lead (or write `<state_dir>/callee-<fn_name>.json` if `--state` was provided):
1. Execution Hazards: Can any reachable branch sleep, allocate `GFP_KERNEL`, fault user memory, or block on I/O?
2. Lock Delta: Locks acquired/released internally, or temporarily dropped and re-acquired!
3. Ownership / Pointer Delta: Does it free/consume arguments on success? On error? Can it reallocate/invalidate buffer pointers (`pskb_may_pull`, resize)?
4. Return Semantics: Exact conditions returning `0`, `< 0`, `NULL`, or `ERR_PTR`, and whether partial mutations persist on error.
```

### C. `Cold Falsifier` Brief (Mandatory Gate for Static `Critical`/`High` `C2` Candidates)

Dispatch to a fresh zero-history, **strictly read-only** subagent under session model/permission defaults (`rules/tool.md`; using a separate model family only when explicitly configured/requested). Include **zero persuasion or confidence labels**:

```markdown
ROLE: Independent Adversarial Falsifier (Strictly Read-Only)
Claimed Defect Class: <e.g., Sleeping-in-Atomic / UAF on Error Unwind / Cancel-Safety State Loss>
Proposed Trace (`file:line` chain):
  1. <entry file:line> — ...
  2. <hop file:line> — ...
  N. <sink file:line> — ...
Claimed Broken Invariant: <statement>
Required Preconditions: <privilege, config, interleaving, input>

Mission: Try to DISPROVE this finding from the real codebase.
1. Check upstream callers, middleware, capability checks (`CAP_*`, AuthZ), type/schema invariants, or Kconfig/build guards that make step 1 -> N unreachable.
2. Verify dispatch actually connects step K to K+1 (not a dead struct ops slot or mismatched state).
3. Trace post-sink handling: does idempotency, lock serialization, or reference elevation neutralize the hazard?
4. If locally testable in safe mode, run a non-destructive read-only query or existing unit/KUnit check to settle disputed reachability.

Return: `SURVIVES_C2` | `PROVED_C3 (test/sanitizer evidence)` | `DOWNGRADE_C1 (weak assumption)` | `REFUTED (exact guard at file:line)`.
```

---

## 2. Per-Run State Ownership & Synapse Boundary

Keep transient traversal state out of Synapse (`mcps/synapse/src/contract.ts` stores durable memories with short `<=64`-char tags, not mutable keyed run namespaces):

| Information | Owner |
|---|---|
| Temporary traversal state (`visited_edges`, `callee_summaries`, `spur_hits`) | Lead Tracer working state or disposable per-agent shard files (`<state_dir>/spur-<id>.json`, `<state_dir>/callee-<fn>.json`) merged by Lead—never concurrent writes to a single shared file |
| Intermediate subagent observations | Structured subagent return |
| Unresolved hypotheses and blind spots | Current trace receipt or audit report |
| Confirmed reusable project/subsystem invariants | Synapse MCP (`memory_remember` / `memory_recall`, concise `<=64`-char tags) |

---

## 3. Output Formats

### Posture 1: Targeted Trace Receipt (For `dev-fix`, `qa-review`, or Focused Queries)

```markdown
## qa-trace Receipt — {ORIGIN_PINNED | GUARDED_SAFE | INCONCLUSIVE_BLIND_SPOT}
Target: `{entry_or_sink}` (`{commit}`) · Substrate: `{clangd/smdb/LSP/trace tools used}`

### Causal Chain & Path State
1. `{file}:{line}` (`{fn}`) — `[State: {locks / ownership / input}]` -> {observation}
2. `{file}:{line}` (`{fn}`) — `[State delta]` -> {invariant breach or blocking guard}

### Broken Invariant / Root Cause (or Proven Guard)
- **Verdict**: `{C3 runtime-verified | C2 falsification-survived | Refuted by guard at file:line}`
- **Spurs Checked & Pruned**: `{count} lateral branches verified ({brief summary})`
- **Blind Spots**: `{none | unresolved dynamic hops}`
```

### Posture 2: Subsystem Audit Report (For `Hunt` Mode or `--report`)

```markdown
# qa-trace Subsystem Audit Report
- **Target & Commit**: `{path}` @ `{commit}` (dirty: `{yes/no}`)
- **Deterministic Substrate**: `{exact indexers, static checkers, and runtime/sanitizer tools executed}`
- **Scope Boundary**: `{traced entrypoints/subsystems; "No confirmed findings in traced scope" is never a global safety guarantee}`

## Confirmed & Surviving Findings
### [{Severity} | {C2/C3}] {F-ID}: {Concise Defect Title}
- **Lens & Location**: `{Lens}` · `{file}:{line}`
- **Causal Trace**: `{entry file:line}` -> ... -> `{sink file:line}` (with lock/lifetime/taint state transitions)
- **Broken Invariant & Preconditions**: `{exact invariant violated; required privilege/config/timing}`
- **Verification / Falsification**: `{reproducible local test/KUnit/sanitizer output for C3, or Cold Falsifier survival notes for C2}`
- **Minimal Invariant Fix**: `{causal origin fix + discriminating regression test idea}`

## Blind Spots & Refuted Leads
- **Blind Spots**: `{BS-ID}: {unresolved ops->fn, missing build config, or budget-pruned path}`
- **Refuted High-Signal Leads**: `{count} candidates disproved ({key upstream guards confirmed})`
```
