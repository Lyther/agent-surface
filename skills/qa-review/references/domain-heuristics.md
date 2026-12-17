# Structural Defect Heuristics & False-Positive Traps

Use structural tracing (`source -> guards -> state mutation -> sink`) rather than surface keyword matching.

## 1. Cross-File Logic, State & Patch Completeness

- **Missed Sibling Call Sites**: When a diff fixes a check, serialization rule, or lock in path A, search sibling handlers, batch endpoints, background workers, CLI entrypoints, and retry paths for the same unpatched pattern.
- **Partial-Failure & Rollback Asymmetry**: Trace multi-step mutations (DB write + external RPC/queue/cache, file temp-write + rename, resource acquire + early `err` return). Verify failure halfway through does not corrupt invariants, leak descriptors/locks, or leave zombie records.
- **State Machine & Error Semantics**: Check exhaustive enum/state transitions, idempotency under duplicate delivery/retry, off-by-one/empty-collection boundaries, integer/slice truncation, and swallowed errors that silently return zero/default values (`rules/code.md`).
- **Linux Kernel Trees**: When reviewing kernel patches/subsystems, load `lint-kernel` for `checkpatch`, `sparse` (`__iomem`/`__user`/`__rcu`/endianness), locking context (sleeping in atomic/spinlock, RCU grace periods), UAPI backward compatibility, and `Fixes:`/DCO rules.

## 2. Security & Trust Boundaries

Trace only inputs that cross a real **trust boundary** (unauthenticated/cross-tenant HTTP/gRPC, webhooks, file/archive uploads, untrusted DB/LLM/third-party payloads, IPC from lower-privilege processes):

- **AuthZ & Tenant Isolation (BOLA/IDOR)**: Confirm every read/write/delete query binds the target resource ID to the authenticated principal/tenant server-side—never rely on UI hiding or authentication-only middleware.
- **Injection & Deserialization Sinks**: Parameterized queries/allow-lists at SQL, shell/exec, template, path traversal (`realpath`/root confinement after symlink resolution), LDAP/NoSQL, and deserialization sinks; context-aware output encoding; SSRF URL parser + private/link-local/cloud-metadata IP block on *resolved* addresses (prevent DNS rebinding/redirect bypass).
- **AuthN, Crypto & Secrets**: No hardcoded secrets/tokens/PII in code, fixtures, or error/log payloads; verified JWT algorithm/signature/expiry/audience; CSPRNG for security tokens; `bcrypt`/`scrypt`/`argon2id` for passwords; AEAD (`AES-GCM`/`ChaCha20-Poly1305`) with unique nonces where encryption is security-critical.
- **CI, Containers & Supply Chain**: Reject GitHub Actions `pull_request_target` + untrusted PR checkout/execution; pin third-party Actions to full commit SHAs and base images to digests where required by repo policy; non-root minimal containers with `.dockerignore`.
- *(Escalate deep multi-hop exploit chain discovery to `qa-trace` when beyond review scope.)*

## 3. Concurrency, Performance & Persistence

- **Concurrency & Lifetimes**: Check-then-act (TOCTOU) across `await` points, channel sends, or dropped locks; lock acquisition order inversions; holding mutexes across network/disk I/O; blocking syscalls on async runtime threads; leaked background tasks/goroutines lacking cancellation or bounded queues.
- **Data Access & Scaling**: N+1 queries inside loops over unbounded sets; missing `LIMIT`/pagination or unbounded in-memory buffering of streams; missing timeouts or jittered backoff on external network calls; lockfile integrity and clean `npm audit`, `pip-audit`, or `cargo audit` results.
- **Database Migrations**: Non-blocking, backward-compatible expand/contract migrations (online index builds, nullable/defaulted columns before code rollout, reversible down/recovery plan—load `ops-db-migrate` from Grimoire when migrations are touched).

## 4. Common False-Positive Traps (`DO NOT REPORT` as Defects)

1. **Non-Security Hashing**: `MD5`, `SHA-1`, `CRC32`, or `xxHash` used for cache keys, content-addressing non-adversarial blobs, sharding, or legacy protocol checksums where cryptographic collision/preimage resistance is not the security control.
2. **Compile-Time / Strongly-Typed Query Formatting**: Dynamic SQL/command builders where interpolated segments come strictly from hardcoded table/column constants, integer types, or exhaustive internal enums with user values still parameterized.
3. **Redundant Internal Null/Bounds Checks**: Private/package-internal functions omitting defensive checks that are already enforced by the module's constructor, type system, or sole internal callers.
4. **Bounded Small-N Loops**: Nested loops over fixed tiny collections (e.g., `<= 20` headers, CLI flags, or config keys) mislabeled as "quadratic scaling bottlenecks".
5. **Intentional Test Panics/Unwraps**: Test code using `.unwrap()`, `expect()`, or fatal assertions without production recovery boilerplate—crashing fast with a clear line number *is* good test code.
6. **Pre-Existing Untouched Debt Outside Diff Blast Radius**: In PR/Diff reviews (as opposed to module/whole-repo audits), do not block a clean patch for unrelated legacy smells in untouched functions unless the patch actively worsens or relies on broken behavior there.
