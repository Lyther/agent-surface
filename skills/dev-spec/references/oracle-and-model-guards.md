# Cheat-Resistant Oracles, Hollow Seams & Cross-Model Guards

## 1. Independent Oracle Toolkit (Stopping Circular & Easy-to-Game Specs)

Never derive expected test outputs by running existing code and pasting whatever it prints. Combine concrete examples, independent references, and properties so plausible incorrect implementations cannot slip through:

1. **Algebraic / Property / Metamorphic Oracles** *(e.g., `Hypothesis` in Python, `fast-check` in JS/TS when warranted by broad domains)*:
   - **Round-Trip / Inverse**: `parse(format(x)) == x`, `decrypt(encrypt(m)) == m`, `deserialize(serialize(v)) == v`. *Caveat*: a permissive parser can make a non-canonical formatter (e.g., `-0.1` instead of `-0.10`) pass every round trip—always pair round trips with concrete expected-value assertions whenever canonical formatting, lossy conversion, or external wire syntax matters.
   - **Idempotency & Commutativity**: `apply(apply(s, op), op) == apply(s, op)`; order-independent aggregation yields identical state across input permutations.
   - **Conservation & Monotonicity**: Accounting balances sum to zero; quota/cursor/version counters move monotonically; filtered subset size `<=` input size with predicate holding for all survivors.
   - **Differential Reference Oracle**: Compare complex optimized output against a concise brute-force mathematical definition over varied inputs inside the test.
2. **Mechanism-Targeted Concrete Examples**:
   - Include distinct reachable inputs where they exercise different failure mechanisms (e.g., boundary values, structural shapes, formatting precision) so neither `return const` nor a single-literal `if` passes—without padding singleton defects with duplicate filler examples.
3. **Contracted Negative & Uncertain-Completion Oracles**:
   - On rejected inputs (invalid, unauthorized, malformed), assert **both** the specific typed error/status code **and** unchanged protected state where atomic rejection is promised.
   - Where completion is genuinely uncertain (e.g., network/DB timeouts that may occur after commit and before acknowledgement, or allocated DB sequences / contracted audit counters), assert the permitted state transitions, idempotent retry, and reconciliation behavior rather than assuming an impossible universal rollback snapshot.

## 2. Guardrails Against Common Spec Pathologies

Apply all four structural discipline rules regardless of which model runs `dev-spec`:

| Pathology | Forbidden Spec Anti-Pattern | Required Maintainer Pattern |
|---|---|---|
| **Incidental Detail & Invented Policy** | Locking unrequested English error prose, private helper names, unstable iteration order, or silently inventing product rules for unspecified edge cases. | Assert documented status codes, typed error variants / machine codes, canonical outputs, and observable effects; clarify unspecified policy via `rules/hitl.md`. |
| **Helper / Mock Drift** | Importing a newly invented internal helper or mocking the DB/parser when the requirement governs a CLI flag, HTTP endpoint, or real query. | Invoke the highest practical real entrypoint (`rules/test.md`) so unwired routes/flags fail `RED` immediately. |
| **Tautological / Weak Assertions** | `assert!(res.is_ok())`, `expect(out).toBeDefined()`, `assert len(items) > 0`, or mocking a return value and asserting the mock returned it. | Assert exact domain values, field invariants, permissions (`0700`, not "non-zero"), and side-effect receipts. |
| **Implementation Leakage in Mode 1** | Writing real parsing/business branches inside production files "to see how the API feels" during spec authoring. | Restrict production edits strictly to zero-logic **Hollow Seams** (if needed); verify via `git diff` and untracked files before sealing. |

## 3. Hollow Seam Rules (Net-New Imported or Typed Symbols)

When testing a brand-new public function, method, class, or type—whether in a statically compiled language (Rust, Go, C/C++, Java, strict TypeScript) or a dynamic language with module-level imports (JS ESM, Python)—tests fail at compile or collection/import time before `P2P` checks can run if the symbol does not exist, violating the rule that `F2P` must fail at runtime behavior rather than lookup.

- **When Permitted**: Only for runtime deliverables when no existing public CLI/HTTP/RPC dispatch entrypoint can express the `F2P` test without referencing a new symbol. *(For compile-time-only, type-only, or schema-only deliverables—such as TypeScript declaration checks via `tsc --noEmit` / `@ts-expect-error` / `tsd`—an expected contract-specific diagnostic establishes `RED` directly without adding any Hollow Seam.)*
- **What Is Allowed**:
  - Public struct/enum/trait/interface type definitions required by the contract signature.
  - Public function/method signature returning an immediate unconditional marker:
    - Rust: `unimplemented!("dev-spec RED seam")`
    - Go: `panic("dev-spec RED seam")`
    - TS/JS: `throw new Error("dev-spec RED seam")`
    - Python: `raise NotImplementedError("dev-spec RED seam")`
- **What Is Strictly Forbidden**: Any `if`/`match`/`for` logic, default literal returns (`return Ok(())`, `return 0`, `return nil`), or partial algorithm code—because a default return can accidentally make negative or zero-case tests pass prematurely.
