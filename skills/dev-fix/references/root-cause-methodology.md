# Root-Cause Tracing, Hypothesis Falsification & Anti-Band-Aid Rules

## 1. Separate the Infection Chain (`Origin != Crash Site`)

Most defective fixes patch the **Failure Site** instead of the **Defect Origin**. Always map four distinct points:

1. **Defect Origin**: The code location whose logic, missing transition, or bad assumption *creates* or *admits* invalid state.
2. **First Infection**: The earliest variable, struct field, message, or DB row that violates an expected invariant.
3. **Propagation Path**: Intermediate functions, queues, caches, or serializers that forward the infected state untouched.
4. **Failure Site**: Where an assertion, dereference, parser, or user output finally blows up.

**Mandatory Origin Justification**: Whenever your proposed edit sits on the exact line/frame that crashed, pause and ask: *"Who passed this value, and was that caller allowed by contract to pass it?"* Only patch at the Failure Site if the value legitimately arrives from an external/untrusted boundary, every caller adheres to a documented contract that the callee failed to handle, or already-persisted legacy state requires explicit compatibility/recovery alongside fixing the controllable producer.

## 2. Scientific Falsification Techniques (`Tier M/L`, When Causal Uncertainty Exists)

Never guess and edit production code "to see if it helps":

- **Competing Hypotheses Table (when ambiguity exists)**: When the exact cause is not yet proven by direct trace, write down plausible competing causes (`H1`, `H2`, …). For each, state one observable prediction that differs from the others, then run a single read-only command, debugger/test expression, or log probe to falsify the wrong ones. Skip artificial filler hypotheses when direct reproduction and trace already prove one unambiguous cause.
- **Multi-Layer Boundary Instrumentation**: When data crosses layers (`CLI -> HTTP/RPC -> Orchestrator -> Worker -> DB/FS`), add temporary one-line diagnostic logging at each boundary showing raw shape/invariants entering and exiting. Run the repro once to pinpoint the exact layer where good state turns bad, then strip all temporary logs **before locking the Phase 2 RED baseline** (and re-confirm cleanup in Phase 4).
- **Working-vs-Broken Differential**: Find the closest working path or passing test in the same codebase. Diff the two execution flows line-by-line (initialization order, flags, locks, lifecycle hooks, schema versions, error propagation).
- **Regression History Check**: If behavior used to work, inspect `git log -S "<symbol>" -p` or recent commits touching the module before inventing complex theories.

## 3. Symptom Band-Aid Smell Test (Self-Reject Your Plan If Any Match)

| Symptom Band-Aid (FORBIDDEN) | Why It Fails in Reality | Causal Root-Cause Fix (REQUIRED) |
|---|---|---|
| Adding `if x == nil { return nil }` at the crash site without checking why `x` is `nil` | Converts a loud crash into silent data corruption or partial execution downstream | Fix the upstream lifecycle/constructor so `x` is initialized, or return an explicit typed error at the invalid transition |
| Wrapping failing call in `try/catch`, `.unwrap_or_default()`, or `|| true` | Hides real failures and breaks caller assumptions on post-conditions | Handle the specific recoverable failure mode explicitly or propagate rich error context |
| Hardcoding `if input == "<bug_report_literal>"` special branch | Classic patch overfitting; any sibling value in the same equivalence class still fails | Fix the general parsing, state-machine, or boundary condition governing the entire equivalence class |
| Adding `sleep(100ms)` or inflating timeouts to fix flaky/out-of-order failures | Masks deterministic ordering, readiness, or lock/channel synchronization bugs | Synchronize on explicit readiness signals, barriers, atomic state, or deterministic lock ordering |
| Silently clamping/mutating corrupt fields inside a downstream reader while leaving the broken writer intact | Leaves corrupt state generation alive for other readers and future writes | Fix the earliest controllable write/parse boundary, and add explicit migration or compatibility recovery when already-persisted legacy data or unmodifiable external inputs exist |
| Patching a downstream consumer solely because the broken producer is outside `FILESCOPE` | Pollutes architecture with permanent defensive debt | Escalate via `workflow-worker` (when wired) / `rules/hitl.md` with proof to include the true producer in `FILESCOPE` |

## 4. Read-Only Tracer Subagent Briefs (`Tier M/L`)

When tracing deep call graphs or wide codebases, dispatch cold read-only subagents so main context stays clean:

### Subagent A: Backward Causal Tracer (Read-Only)

- **Input**: Exact stack trace / failure output, repro command, offending `file:line`.
- **Task**: Trace the offending variable/state backward to all producers and lifecycle transitions. Do not propose surface guards. Return the candidate `Defect Origin(s)`, exact `file:line` chain, and upstream contract assumptions.

### Subagent B: Sibling & Blast-Radius Auditor (Read-Only)

- **Input**: Identified `Defect Origin` pattern and broken invariant description.
- **Task**: Search the entire repository (preferring configured LSP / symbol lookup, `ast-grep` full binary name for structural bug patterns when available, and `rg` text fallback) for sibling handlers, batch/async variants, CLI/RPC entrypoints, retry/resume hooks, and symmetric encode/decode paths sharing the same assumption. Return an exhaustive list of `{file:line, role, status: NEEDS_FIX | GUARDED_BY(file:line)}`.
