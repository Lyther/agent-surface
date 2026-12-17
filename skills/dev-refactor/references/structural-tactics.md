# High-Leverage Structural Refactoring Tactics

## 1. Data-Shape Refactoring Over Branch Shuffling ("Good Taste")

Before touching `if/else` blocks or splitting functions, inspect the data structures driving those branches:

- **Eliminate Special-Case Branches via Representation**:
  - *Smell*: Every caller checks `if list.is_empty()` or `if mode == "none"` or handles the first/last element via a separate 20-line branch.
  - *Move*: Once confirmed that absent (`None`/`null`/omitted) and empty have identical downstream meaning, normalize data at construction (empty slice instead of `Option<Vec<T>>`, sentinel/dummy head or indirect pointer update, identity element instead of nullable accumulator)—preserving observable ordering, duplicates, and aliasing—so the main path handles edge cases uniformly with zero special branches.
- **Collapse Boolean-Flag Soup & Parallel Collections**:
  - *Smell*: A struct holds `is_pending: bool`, `is_failed: bool`, `retry_token: Option<String>`, `error_msg: Option<String>`—forcing defensive checks against impossible combinations (`is_pending && is_failed`). Or two separate `HashMap<Id, Foo>` and `HashMap<Id, Bar>` mutated in lockstep.
  - *Move*: Replace internal state flags with a single sum type / tagged enum (`Pending { retry_token } | Failed { error_msg } | Active`) and merge lockstep maps into one `HashMap<Id, Entry>` so invalid states become uncompilable.

## 2. Deepening Modules vs. Shallow Function Chopping

Do **not** measure refactoring quality by "average lines per function":

- **When Extraction HURTS (Forbidden Shallow Split)**:
  - Chopping a 100-line sequential pipeline into `step1(a, b, c, d)`, `step2(b, c, d, e)`, `step3(c, e, f)` where each helper has only 1 caller, shares heavy mutable local state, and forces readers to jump across 4 signatures to trace one execution flow.
- **When Extraction HELPS (Deep Module Seam)**:
  - Extracting a cohesive concept with a **narrow signature** (1–3 inputs -> clear typed output, zero hidden state mutation) that hides non-trivial mechanics—especially when reusable across `>= 2` callers or independently testable as a pure calculation.
- **Aggressive Inlining (High Value)**:
  - Inline single-caller wrappers, pass-through service/repository delegation methods, over-abstracted `Options`/`Builder` classes that merely forward arguments untouched, and single-implementation internal interfaces/factories **that carry no policy, architectural boundary, or external I/O / clock / storage test-isolation role**.

## 3. True Duplication vs. Accidental Similarity (Rule of Same Change Reason)

When unifying code across functions or modules:

- **MERGE** when two blocks encode the **exact same domain invariant or protocol rule** (if business rule X changes tomorrow, both places *must* change identically—failing to merge causes shotgun-surgery bugs).
- **DO NOT MERGE** when two blocks merely look syntactically similar today (e.g., two 8-line loops over different domain entities with different future lifecycles) and merging them requires injecting `bool` mode switches or awkward callbacks (`do_work(item, is_billing_mode, skip_audit_hook)`). Separate clear code beats a tangled conditional abstraction.

## 4. Global Post-Feature Reboot Reconnaissance (Optional Read-Only Scout Brief)

When running `dev-refactor` after `dev-feature` or on an existing cross-directory subsystem, optionally dispatch a fast read-only **Structural Scout** to look *outside* the immediate file (preferring configured LSP symbol lookup, `ast-grep` structural patterns when available, and `rg` fallback):

> **Scout Brief**: Inspect `{target_module}`, its callers/callees, and sibling directories for four global smells:
>
> 1. **Semantic Clones**: Existing repo helpers, parsers, retry/error wrappers, or state machines in other modules that show `~70%+` structural overlap with `{target_module}` **and share the same domain invariant and reason to change (Section 3)**—do not propose coupling unrelated domains.
> 2. **Misplaced Ownership (Feature Envy / Shotgun Surgery)**: Functions in `{target_module}` repeatedly reaching into another module's fields/getters instead of living on that owner type, or domain constants/mappings duplicated across multiple files.
> 3. **Leftover Transitional Shims**: Deprecated internal adapters, unused config flags, single-variant wrappers, or dead branches left behind by recent feature slices.
> 4. **Dependency Cycles / Layer Leaks**: Upward imports from low-level utilities into high-level handlers or circular module dependencies.
> Return ranked `{location, smell_type, existing_repo_owner_to_unify_with, caller_count}` items.

## 5. Expand -> Migrate -> Contract & The Mikado Loop

For internal signature, struct-shape, or ownership changes spanning multiple files:

1. **Expand**: Add the clean internal function/type alongside the old one (or have the old function delegate directly to the new one). Run tests -> `GREEN`.
2. **Migrate**: Switch callers slice-by-slice to the new shape. Run tests after each slice -> `GREEN`.
3. **Contract (Mandatory Before Exit)**: Once static/LSP callers of the old symbol hit `0`, check applicable runtime consumers (reflection, registration, configuration, generated bindings, plugin discovery, package/`bin` entrypoints, and `argv`/filename/`__name__` dispatch). Whenever packaging, registration, executable dispatch, or startup guards are affected, invoke the supported consumer entrypoint and verify its observable response/protocol output, recording baseline and candidate results separately. Delete the obsolete internal path once its consumers are accounted for (escalating unresolved external compatibility or `FILESCOPE` constraints). Never finish a refactor leaving an unaccounted transitional shim alive.
4. **Mikado Rollback on Unexpected RED**: If migrating caller B breaks because C holds an incompatible lifetime/type assumption, revert B immediately (`GREEN`), refactor C first (`GREEN`), then redo B (`GREEN`).
