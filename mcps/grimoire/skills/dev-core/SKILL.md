---
name: dev-core
description: "Use after an initial RED spec to implement the smallest runnable architectural spine before expanding feature breadth."
---

## Objective

Turn an accepted architecture and an independently authored RED spec into one production-shaped vertical slice that proves the real entry point, central ownership, and required dependency or data path, without building the rest of the product around them. Use it for architecture-heavy work where an early implementation decision shapes later development; skip it for localized features, routine fixes, and mature code paths with established ownership and boundaries.

## Typical Flow

```text
arch-roadmap -> dev-spec -> dev-core -> dev-feature
```

Use an independent spec (`dev-spec`, ideally from a fresh context or separate model family) when available so assumptions are challenged early; diversity reduces correlated blind spots but never replaces requirement-derived expectations, independent oracles, or real execution. Report actual verification model/effort if relevant, rather than guessing.

## Inputs

Use when available:

- a roadmap or clear architecture evidence;
- an existing `dev-spec` / RED test set for the core slice (or write focused failing checks from the user outcome, contract, or oracle before implementing);
- the current maturity target and real entry point to exercise.

When architecture docs or a prior `dev-spec` do not exist yet and the user's request is clear enough to establish boundaries safely, write the minimal focused slice tests directly instead of refusing. The first core-slice checks must not pre-install a future feature suite that `dev-core` is not meant to satisfy yet.

## Rules

- Treat the accepted spec and its RED tests as immutable: implement against them and never weaken, broaden, delete, skip, or rewrite them. If the spec is materially wrong or contradicts the accepted architecture, stop and return the conflict to `dev-spec` or pause to ask the user.
- Keep the repository stack, dependencies, and local patterns unless the accepted architecture explicitly changes them.
- Use real production paths: no placeholder functions, TODO implementations, fake dependencies, or scaffolding that only compiles.
- Preserve unrelated dirty work.

## Procedure

1. Read only the governing evidence: architecture boundaries, the roadmap's first vertical slice, the RED spec, the real entry point, and the smallest set of affected files.
2. Search the repository, framework, standard library, and installed dependencies for the capability before building it.
3. Establish only the entry point, central domain owner, necessary side-effect boundary, and real dependency or data path the slice requires.
4. Make the selected journey run end to end, adding no extension point, provider layer, configuration axis, compatibility path, or background mechanism without a present requirement.
5. Make the focused RED test pass, run the cheapest relevant repository check, and exercise the real entry point with the real primary dependency when available.
6. Subtract once: remove any new layer, helper, state, or option the proven slice does not exercise or need.
7. Keep the core slice focused: avoid premature secondary features, speculative plugin layers, or unrequested hardening before the spine runs end to end. If staged sign-off was requested, pause and present the core-slice handoff; if the user asked to build end-to-end, continue seamlessly with `dev-feature`.

## Output

Return when pausing after the core slice (or include in the final summary):

```markdown
## Core Slice
- Runnable path:
- Authoritative boundaries:
- Deliberately absent:

## Proof
- Focused RED-to-green check:
- Real entry-point scenario:
- Model family / effort: known value or unknown

## Delivery
- Changed: full paths
- Status: COMPLETE | IMPLEMENTED BUT UNVERIFIED | BLOCKED
- Blockers: unresolved items and concrete unblock path only

## Next
`dev-feature` for the next accepted behavior slice.
```

Do not commit or publish unless the user separately requests that workflow, and start `dev-feature` only as step 7 allows.
