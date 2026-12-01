# qa-trace Lenses & Tooling Playbook

Companion reference for `qa-trace`. Pick the lossless tools suited to the target language and buildability before doing deep line-by-line code reads.

## 1. Repo-Type Tooling Matrix

### General & Polyglot Repos (Go, Rust, TS/JS, Python, Java, Mixed)
- **Tree-sitter** (no build needed): extract HTTP/RPC/CLI/Queue routes, middleware wrappers, DB/exec/fs/deserialization sinks into an AST table in seconds before reading full files.
- **Semgrep**: structural anti-pattern sweep across files (e.g., route missing auth middleware, `filepath.Join` without canonical prefix check, outbound HTTP client missing timeout/SSRF guard).
- **LSP / SCIP indexers** (`gopls`, `rust-analyzer`, `pyright`, `tsserver`, `jdtls`, `scip-*`): exact cross-file go-to-definition, references, and call hierarchy — never grep common names like `Handle()` or `Process()`.
- **CodeQL / Joern (CPG)**: heavyweight full-program variant analysis once a concrete bad pattern or sink flow is confirmed.
- **Dynamic observability**: existing test suites, OpenTelemetry traces, runtime profilers (`pprof`, `py-spy`), and per-request coverage diffs to reveal DI/event-bus/ORM bindings in live execution.

### Systems, C/C++ & Linux Kernel Repos
- **Compilation DB + LSP**: generate `compile_commands.json` (`scripts/clang-tools/gen_compile_commands.py` or `bear` / `cmake -DCMAKE_EXPORT_COMPILE_COMMANDS=ON`) and query via `clangd` for macro-accurate definitions and struct member references.
- **Smatch (`smdb`) + Coccinelle (`spatch`)**: build cross-function call/value/lock/null SQLite (`build_kernel_data.sh`, query with `smdb.py`); use Coccinelle semantic patches for paired alloc/lock/refcount/unreg leaks across AST/CFG patterns.
- **Indirect-call caveat (MLTA)**: pure function-pointer signature matching explodes into noise; even multi-layer type analysis misses unresolvable edges or over-approximates without sound fallback. Record unresolved `ops->fn` slots as **Blind Spots** and anchor real targets dynamically.
- **Dynamic kernel anchoring & verification**: boot QEMU with KASAN, KCSAN, Lockdep, `ftrace` (`function_graph`), or `bpftrace` to capture actual call trees, lock dependency graphs, and `ops->fn` implementations under workload/KUnit/syzkaller before reading 20 branches statically. Apply `lint-kernel` (Grimoire) for upstream patch submission discipline.

## 2. Git Forensics ("开盒")

Run early on every repo with git history; prior mistakes repeat across sibling code:

```bash
# Fix/security commit archetypes & variant targets
git log -n 40 --oneline --grep='Fixes:\|CVE\|security\|race\|UAF\|bypass\|overflow\|leak\|TOCTOU\|fail-open' -- "${target:-.}"
# Churn hotspots (files frequently touched under fixes)
git log --since='1 year ago' --name-only --pretty=format: --grep='fix\|bug\|race\|sec' -- "${target:-.}" | sort | uniq -c | sort -rn | head -n 25
# Temporal coupling: files repeatedly changed together with a buggy patch (check omitted siblings)
git log -n 20 --name-only --pretty=format:'--- %h %s' -- "<suspected_subsystem_dir>"
```

**Reverse-variant hunt**: whenever a past `Fixes:` commit patched an unchecked length, missing lock, symlink escape, or stale state check in module `A`, query LSP/Semgrep/Smatch across sibling drivers/handlers `B, C, ...` copied from the same template.

## 3. Interrogation Checklists by Lens

### Lens 1 & 2: Entrypoint Matrix & Implicit Developer Beliefs
- Map rows = **Entrypoints** (HTTP, GraphQL, WebSocket/SSE, webhooks, queue workers, cron, RPC, CLI, uploads, OAuth/SAML, admin/loopback, sysfs/ioctl/netlink) × columns = **Controls** (AuthN, AuthZ/ownership, tenant scope, rate/size limits, idempotency, schema validation).
- For every critical parser/handler/teardown function, write down its **unstated assumptions**: "What must caller guarantee so this stays safe?" (held lock, validated actor/tenant, non-empty/sorted input, single execution, canonical path, initialized field). Test every caller and retry path against that list.

### Lens 3: Flow, Failure Policy & Temporal Lifecycle
- **Dataflow & 2nd-order**: follow input stored into DB, cache, queue, channel, object store, search index, log, or analytics sink to every downstream consumer. Verify encoding matches the sink (`SQL/NoSQL/LDAP/GraphQL`, command exec, template/XSS, path traversal, SSRF, open redirect, header/log injection, deserialization, prototype pollution).
- **Control-flow & failure policy**: inspect every `catch`, `recover`, `goto err_*`, fallback branch, and RPC/DB timeout. Is failure **Fail-Closed** or silently **Fail-Open**? Check archive extraction size/ratio caps, regex/parser $O(n^2)$ traps, unbounded queues/maps, and zombie child processes/goroutines on cancellation.
- **Lifecycle & concurrency**: trace object birth → async registrations (timers, workqueues, callbacks, listeners, RCU, signals) → normal destroy AND every error-rollback path. Verify strict **reverse-order teardown** (`timer_delete_sync`/`cancel_work_sync`/`synchronize_rcu` before `free`), non-atomic read-modify-write, lock order inversion, and retry/duplicate delivery idempotency.

### Lens 4: Desync, Seams & Spec-vs-Code
- Compare **upstream proxy/WAF/gateway vs. backend** on path decoding (`%2f`, `..;`, trailing slash), header smuggling/overwrite (`X-Forwarded-For`, `Host`, `Transfer-Encoding`), and buffering/timeouts (SSE/WebSocket vs. HTTP).
- Compare **check time vs. use time**: symlink resolution after validation, JWT signature valid without revocation/`aud`/`azp` check, regex validator ≠ execution parser, event schema without monotonic version rejecting stale out-of-order replay.
- For protocols, parsers, state machines, and auth/crypto: list hard spec invariants ("state `A` never transitions directly to `C`", "nonce never reused", "constant-time MAC verify before decrypt/parse") and compare one by one against actual branch conditions.

### Lens 5: Execution & Micro-Harness / Oracle Synthesis
- When source inspection yields a `C2` hypothesis on runnable code (inside an isolated container/VM if untrusted):
  1. **Capture execution trace first** when dynamic dispatch, DI, or concurrency obscures static paths (test run + trace/coverage diff, `bpftrace`/`ftrace`/KCSAN).
  2. **Synthesize a small, targeted proof harness**: unit/integration test asserting broken invariant on crafted non-destructive input, concurrent goroutine/thread stress test under race detector (`-race`, TSAN, KCSAN), memory/UB check (`ASan`/`UBSan`/KASAN), or differential check comparing spec oracle vs. implementation.
  3. Clean up temporary harness files unless requested as regression tests, retaining exact reproduction command + observed output in evidence.
