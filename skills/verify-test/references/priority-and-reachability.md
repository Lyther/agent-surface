# Reachability Filtering & The P0–P4 Failure-Mode Checklist

Testing fails in two opposite ways: leaving live production seams unexercised while writing dozens of paranoid tests for states that cannot occur in the real program. Start from the **requested behavior or reported failure and its real entrypoint**, filter by **reachability**, and use the **P0–P4 categories** to identify overlooked high-impact failure modes (ordered by causal relevance and impact for the change, not a rigid universal sequence).

## 1. The Ingress Reachability Filter (Killing Ghost Tests)

Before flagging a missing null check, integer bound, enum branch, or lock test inside an internal function as `UNPROTECTED`:

1. **Trace Backward to Trusted Construction**: Can external input, persisted data, or a live public caller actually construct this state?
   - If a value is already parsed into a validated domain type/newtype at the ingress boundary, **test the parser at the ingress boundary once**—do NOT demand redundant defensive tests on ten downstream internal helpers consuming that typed value.
   - If language/compiler invariants prevent the state (e.g., Rust exclusive `&mut` ownership with no `unsafe`/IPC sharing, exhaustive enum matching, non-nullable database constraint enforced by schema + tested migration), classify it **`UNREACHABLE_BY_CONSTRUCTION`** (`NOISE`).
2. **Distinguish External Untrusted Seams from Internal Helpers**:
   - *Untrusted Seams (High test priority)*: HTTP/gRPC/WebSocket payloads, CLI args/env vars, file/archive uploads, DB rows read after version upgrades, LLM/webhook outputs, IPC from lower-privilege processes.
   - *Internal Seams (Test via behavioral callers, not isolated defensive bloat)*: Private helpers, intra-module data structures with module-enforced invariants.

---

## 2. The `P0–P4` Reachable Failure-Mode Categories

### P0 — Real Boot, Wiring & Wire-Contract Parity

*Why check P0*: A frequent source of "all unit tests green, immediate failure on real invocation."

- **Entrypoint Registration**: Does booting the real CLI binary, HTTP router, or RPC server actually dispatch the route/subcommand/middleware?
- **Serialization & Fixture Parity**: Are tests feeding real wire bytes/JSON/Protobuf parsed by the production deserializer, or hand-constructed in-memory structs that hide `camelCase`/`snake_case`, missing default fields, or `null` mismatches? Verify test fixtures match the live producer's actual output schema.
- **Runtime & Config Context**: Does async code run inside the real async runtime (catching blocking syscalls / nested runtime panics) and load real default config/migration files?

### P1 — Partial-Failure Rollback, Error Paths & Trust Boundaries

*Why check P1*: Severe production failures frequently hide inside error-handling branches and authorization checks that happy-path suites never trigger.

- **Mid-Flight Failure & Uncertain Completion**: Derive rollback and recovery assertions from the accepted contract. In a multi-step local operation (`write A -> call B -> update C`) where atomic rollback is promised, inject a real failure at step B (closed socket, constraint error, read-only dir, cancelled context) and assert step A is rolled back with no zombie lock, temp file, or half-written state. For uncertain external completion (e.g., network timeout after an external commit whose acknowledgement was lost), do **not** demand deletion of durable recovery state—verify permitted intermediate states, retained recovery/reconciliation records, and prevention of duplicate business effects.
- **AuthZ & Tenant Isolation**: On multi-user/multi-tenant endpoints, verify principal A is denied read/write/delete access to principal B's resource ID (`BOLA/IDOR`) with zero side-effect mutation.

### P2 — State-Machine Lifecycles & Idempotency

- **Illegal Transitions**: Verify terminal or uninitialized states (`Pending`, `Cancelled`, `Closed`, `Expired`) deterministically reject out-of-order operations rather than silently mutating fields.
- **Retry & Duplicate Delivery**: Execute retried commands, webhook replays, or resumed checkpoints twice; derive assertions from the accepted contract to verify idempotent business outcome (no double-applied side effects) while permitting contracted audit logs, timestamps, or retry counters (consistent with RFC 9110 §9.2.2).
- **Resource Teardown**: Verify file descriptors, child processes, background tasks, and transactions close cleanly on both normal exit and early error return.

### P3 — Yield-Point Atomicity & Ordering Races (Only on Shared Mutable State)

*Skip P3 entirely when state is immutable, thread-local, or statically isolated.* When mutable state genuinely crosses threads, processes, DB transactions, or `await` suspension points:

- **Target the Two High-Frequency Patterns**:
  1. *Atomicity Violation (TOCTOU)*: State checked before an `await` point, channel send, or lock drop is mutated by a concurrent actor before the subsequent write.
  2. *Order Violation*: Consumer task starts reading before producer task finishes initialization, masked in fast local runs only by lucky scheduling.
- **Deterministic Verification (No `sleep` Gambling)**: Use explicit synchronization barriers/latches/channels in tests to force the exact interleaving at the suspension boundary, run DB concurrent transactions against real isolation levels, and enable toolchain detectors (`go test -race`, `RUSTFLAGS="-Zsanitizer=thread"` / Loom, Python/C++ TSan).

### P4 — Ingress Equivalence Boundaries (Often the Primary Target on Parsers/Formatters)

- Test representative equivalence partitions at the outer ingress boundary: `0` / empty, `1`, exact max capacity, `max + 1` rejection, malformed encoding/delimiters, canonical formatting edge cases, and clock/epoch boundary rollovers (via injected deterministic clock values).
