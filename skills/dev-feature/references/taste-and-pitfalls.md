# Good Taste Rules & Feature-Development Pitfalls

## 1. The Asymmetric Taste Law (Avoiding Both Copy-Paste Slop and Speculative Bloat)

Feature implementations drift in two opposite directions: **local append-only duplication** (copy-pasting near the target to avoid understanding shared code) and **speculative abstraction bloat** (inventing interfaces, factories, and config knobs without current need). Enforce both halves with semantic judgment:

| Dimension | Anti-Slop Rule (No Lazy Duplication) | Anti-Bloat Rule (No Speculative Indirection) |
|---|---|---|
| **Code Reuse & Scope** | Search the whole repo before writing helpers. Treat `~70%+` structural overlap as an informal cue to inspect an existing primitive; **generalize only when consumers share an invariant, architectural ownership, and expected reason to change** (ask to widen an assigned scope if needed), and verify existing callers' observable contracts (ordering, edge cases, scaling). | Never couple unrelated domains merely because implementations look similar, and do not build a "generic framework" for hypothetical future features. |
| **Data Structures vs. Branches** | Reshape structs/enums so existing and new cases share one uniform data flow without `if is_v2` special-case warts. | Every internal field on a struct or variant on an enum must have a live producer and consumer in this change; delete dead internal fields and "reserved" variants *(exempt externally serialized DTOs, wire/IPC/API payloads, persisted DB/config schemas, reflection targets, and FFI structs whose consumers live outside the local call graph)*. |
| **Polymorphism & Test Seams** | Reuse existing repo traits/interfaces when plugging into an established extension point. | **Concrete-First Justification**: Default to concrete types and functions. Introduce a new `trait`/`interface`, builder, or strategy layer only when justified today by `>= 2` live implementations, an established architectural boundary, meaningful I/O / clock / storage isolation, complex construction, or deterministic testing. |
| **Validation & Error Handling** | Parse untrusted inputs into typed domain values once at the ingress boundary (`Parse, don't validate`); propagate rich typed errors (`rules/code.md`). | Do not re-validate already-typed internal invariants at every private helper call, and never wrap code in defensive `try/catch` fallbacks that hide bugs. |

---

## 2. Pre-Edit Precedence & HITL Tripwires (When Stopping Early Is Mandatory)

Apply this precedence order before designing changes: **current accepted user requirements & verified repository contracts > established repository conventions > generic skill defaults**. Surface stale docs or instructions explicitly rather than silently following them over live code or current requirements.

Override completion momentum and pause immediately (`rules/hitl.md`) *before* editing production files if any of these hold:

1. **Broken Premise / Ownership Inversion**: Implementing the spec as written requires storing/mutating state in a layer that violates the repo's dependency direction or single-source-of-truth invariant.
2. **Incompatible Contract Mutation**: Satisfying the prompt forces a breaking change to an external API/ABI/UAPI, wire format, CLI flag, or persisted DB schema with no migration or versioning specified.
3. **Second-Workaround Smell**: Fitting the feature into an existing module requires >= 2 hacks around rigid invariants (a strong signal the underlying interface needs redesign first).
4. **Contradictory Specifications**: Acceptance criteria conflict with explicit repo contract docs (`/arch-contract`, when defined), a security invariant, or an existing locked behavior test.

When triggering HITL, output 5–10 lines max: **Exact Conflict (`file:line`) -> Option A (clean architectural path & blast radius) -> Option B (narrow workaround & debt cost) -> Recommended choice**.

---

## 3. High-Frequency Feature Pitfalls Checklist

Verify every applicable trap before moving to Phase 4:

1. **Deliverable Entrypoint & Caller Preservation**:
   - Confirm the new logic is reachable through its **supported deliverable entrypoint** (documented public package/library export, SDK method, router table, RPC registry, CLI subcommand dispatch, or background scheduler)—not merely dead scaffolding imported by a private test.
   - Do **not** rewire unaffected existing CLI/app callers unless the accepted requirement depends on it; whenever an existing caller is touched, verify its backward compatibility (output formatting, key/row ordering, exit codes, large-input behavior).
2. **Sad-Path, Resource & Concurrency Completeness**:
   - Explicit timeouts and cancellation propagation on every network, subprocess, or lock wait; clean rollback/temp-file cleanup on partial write failure; deterministic behavior on `0` / empty / duplicate / large-batch inputs (e.g., avoid stack-blowing spread calls on large arrays); no blocking syscalls on async runtime threads.
3. **Security-by-Default on New Attack Surface**:
   - Every new route/RPC/query enforces server-side authentication AND principal/tenant authorization (no greenfield IDOR/BOLA); parameterized queries/commands; path confinement after symlink resolution; zero secrets, tokens, or raw PII in logs or error responses.
4. **Cross-Layer & Persistence Alignment**:
   - Backend <-> Frontend wire contracts match exact field casing, nullability, enum strings, and error status codes (verify against real serialized payloads, not diverging mocks on both sides).
   - Schema changes follow non-blocking expand/contract rules (`ops-db-migrate` in Grimoire `pack: "agent-surface-specialists"`, when wired) and preserve backward read compatibility where rolling deploys or existing data exist.
5. **Lockfile & Environment Grounding**:
   - All called third-party functions/types exist in the *exact version pinned in the repo lockfile*; no hardcoded localhost ports, `/tmp` collisions, or unguarded OS-specific path assumptions; config defaults documented where repo conventions expect them.
