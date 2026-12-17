# Deterministic Tooling & Deep Failure-Mode Playbook

Always run deterministic structural/static queries before spending LLM context on manual multi-file reading.

## 1. Deterministic Substrate Matrix (Zero-LLM Graph & Type Math)

### Linux Kernel, C/C++ & Systems Codebases

- **Macro-Accurate Call & Member Graph (`clangd` + `compile_commands.json`)**:
  Generate via `scripts/clang-tools/gen_compile_commands.py` or `bear` / `cmake -DCMAKE_EXPORT_COMPILE_COMMANDS=ON`. Query symbol definitions, struct field writes, and exact callers via LSP (`clangd`) or `cscope`/`gtags`—do not `grep` generic field names like `->flags` or `->ops`.
- **Smatch Cross-Function DB (`smdb.py`)**:
  When Smatch DB is built (`build_kernel_data.sh`), query `smdb.py functions <struct_name> <member>` to resolve exact function-pointer implementations assigned across drivers, `smdb.py return_states <fn>` for error/lock/null postconditions, and `smdb.py call_tree` / `where_allocated` to cut indirect-call guesswork.
- **Context, Pointer-Space & Struct-Layout Checkers (`sparse` & `pahole`)**:
  - Run `make C=2 CF="-D__CHECK_ENDIAN__" path/to/obj.o` (`sparse`) to catch `__rcu`, `__user`, `__iomem` address-space mixups, endianness bugs, and static lock-context imbalances.
  - Run `pahole -C <struct_name> vmlinux/obj.o` when structs cross `copy_to_user`, netlink, ioctl, or DMA boundaries to spot uninitialized padding holes leaking kernel stack/heap bytes.
- **Coccinelle Semantic CFG Sweeps (`spatch`)**:
  Once a paired lifecycle or stale-pointer pattern is suspected (e.g., `get` without `put` on `goto`, `pskb_may_pull` without refreshing header pointers, `kfree` of `ERR_PTR`), run a 10–20 line `.cocci` rule across the whole subsystem to find every structural variant deterministically.
- **Kernel Dynamic Oracles**:
  QEMU / KUnit / local VM with `CONFIG_PROVE_LOCKING` (Lockdep), `CONFIG_KASAN`, `CONFIG_KCSAN`, `CONFIG_UBSAN`, `CONFIG_DEBUG_ATOMIC_SLEEP` (`might_sleep()` traps!), plus `ftrace` (`function_graph`) or `bpftrace` to record real indirect dispatch and lock hierarchies. Pair patch formatting rules with native `lint-kernel`.

### Rust, Go, Python, TS/JS & Polyglot Repos

- **LSP / SCIP & Tree-sitter**:
  Use `rust-analyzer`, `gopls`, `pyright`, `tsserver`, or `scip-*` for exact call hierarchies and trait/interface implementations; use `Tree-sitter` when dependencies cannot build locally to extract routes, middleware, RPC handlers, and dangerous sinks into a compact table first.
- **Dataflow & Variant Engines**:
  Use `Semgrep` (`--dataflow-traces`) for fast cross-function pattern sweeps, and `Joern` (CPG) or `CodeQL` when hunting full-program variants of a confirmed taint or lifecycle flaw.
- **Language-Specific Deep Verifiers**:
  - *Rust*: `cargo miri test` (UB, pointer aliasing, stacked borrows in `unsafe` blocks), `loom` (exhaustive permutation checking of atomics/mutexes/channels), and `cargo-careful` / ASan/TSan.
  - *Go / C++ / Python*: `go test -race`, ThreadSanitizer / AddressSanitizer, `pprof` / goroutine leak dumps, and coverage-diff traces across test runs to expose hidden DI/event-bus bindings.

---

## 2. Git Forensics & Variant Hunting ("开盒")

Past bugs cluster around complex state machines and copied driver/handler templates. Run early in `Hunt` posture:

```bash
# 1. Recent fix archetypes (locks, UAF, races, unwind leaks, bounds, fail-open)
git log -n 50 --oneline -E --grep='Fixes:|race|UAF|use-after-free|sleep|atomic|leak|overflow|refcount|RCU|TOCTOU|bypass' -- "${target:-.}"

# 2. High-churn defect hotspots over recent history
git log -n 300 --name-only --pretty=format: -E --grep='Fixes:|fix|bug|race' -- "${target:-.}" | sed '/^$/d' | sort | uniq -c | sort -rn | head -n 20

# 3. Temporal coupling (find sibling files normally patched together, then inspect the one that was forgotten!)
git log -n 25 --stat -- "<hotspot_file_or_dir>"
```

**Reverse-Variant Rule**: For every non-trivial `Fixes:` commit found in `driver_A` / `handler_A`, extract the broken invariant (e.g., missing `cancel_work_sync` in error path, unchecked netlink attribute length, missing tenant filter) and fan out subagents or a `spatch`/`Semgrep` query across sibling modules `B, C, D` cloned from the same pattern.

---

## 3. Deep Failure-Mode Interrogation Checklists

### Lens 1: Execution Context, Locking & Memory Ordering

- **Context Compatibility Across Deep Call Chains**: Track whether the caller holds a `spinlock`, `rwlock`, `rcu_read_lock()`, `local_bh_disable()`, or IRQ context. Verify *no* transitive callee (including rare error/logging/retry branches!) invokes sleeping allocations (`GFP_KERNEL`), `mutex_lock`, `synchronize_rcu`, `flush_work`, blocking sockets/disk I/O, or user-page faults (`copy_from_user` without `pagefault_disable` fallback).
- **RCU & Lock Lifetimes**: Does an `__rcu`-protected pointer leak into a local variable or struct field accessed after `rcu_read_unlock()` without elevating a refcount (`kref_get_unless_zero` / `rcu_dereference_protected`)? Is teardown using the matching grace-period domain (`kfree_rcu` / `synchronize_rcu` vs. `SRCU`)?
- **Lock Hierarchy & Atomicity**: Compare lock acquisition order `(L1 -> L2)` across normal paths, timer/workqueue callbacks, and teardown paths (watch for AB-BA deadlocks between `mutex` and `cancel_work_sync` when the work item itself acquires the same `mutex`!).

### Lens 2: Object Lifecycle, Error Unwind & Async Cancel-Safety

- **Publish-Before-Init**: Locate the exact line an object becomes reachable to other threads/CPUs/interrupts/network (`register_*`, `list_add*`, global map insert, spawning worker). Verify *every* lock, refcount, callback table, and invariant field is initialized **before** publication—and unpublished **before** teardown begins.
- **Error-Path Unwind Audit (`goto err_*` / `?` / `catch`)**:
  - Walk every error jump label bottom-up against normal initialization top-down: are resources released in **strict reverse order**?
  - Check for uninitialized `ret` (jumping to cleanup with `ret == 0`), passing `ERR_PTR` into `free()` functions expecting `NULL`-or-valid pointer, or forgetting to unregister an already-queued timer/work/IRQ on step `K+1` failure.
- **Async `.await` Cancel-Safety (Rust / Async Runtimes)**:
  - Inspect every `.await` inside loops, `select!` branches, or timeout-wrapped futures. If state was mutated, a lock/permit consumed, or a queue item popped *before* `.await` and only finalized *after* `.await`, verify a Drop guard restores consistency if the future is dropped mid-flight.

### Lens 3: Pointer Invalidation, Double-Fetch & Arithmetic Seams

- **Reallocation & Aliasing Invalidation**: After any operation that may reallocate, linearize, or pull paged buffers (`pskb_may_pull`, `skb_cow`, `krealloc`, `Vec`/`HashMap` growth in `unsafe` code), check whether earlier local header/element pointers are still dereferenced.
- **Double-Fetch Across Trust/Hardware Seams**: When reading from `__user` memory, shared mmap rings, virtio/DMA descriptors, or firmware buffers, verify length/type/index fields are copied into private stack/heap memory **once** before validation and dispatch—never re-read from shared memory after validation.
- **Arithmetic & Granularity**: Audit `len + offset` wrap before allocation, signed-to-unsigned casts, off-by-one NUL/slice bounds, uninitialized struct holes copied across privilege boundaries, and base-page vs. compound-folio order calculations.

### Lens 4: Dataflow, 2nd-Order Persistence & Fail-Open Policy

- Trace untrusted values persisted into DBs, caches, queues, filenames, logs, or **LLM/MCP tool contexts** to their *second-order consumers*. Keep validation, canonicalization (path/Unicode/URL normalization *before* allowlist check), output encoding, and principal/tenant authorization distinct.
- Check every `catch`, timeout, RPC failure, and circuit-breaker fallback: ensure authorization, signature verification, quota enforcement, and security filters **Fail-Closed**, never silently returning `allow / empty-error`.

### Lens 5: Boundary Desyncs, Distributed Leases & Spec-vs-Code

- **Gateway / Parser Differentials**: Compare reverse proxy / WAF / framing parser vs. downstream handler on path normalization, duplicate headers, chunked/streaming framing, and schema version defaults.
- **Distributed State & Replay**: Verify retried or delayed workers cannot overwrite newer state after lease expiry (require monotonic version / CAS / fencing tokens); check idempotency under duplicate delivery.
- **Spec-vs-Code**: Write 3–5 non-negotiable protocol/RFC/architecture invariants (`/arch-contract`, when defined) and test branch conditions directly against illegal state transitions (`Closed -> Active`, replay of consumed nonce, downgraded cipher/auth state).
