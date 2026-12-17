# Kernel C Taste: Bad vs. Mediocre vs. Solid Upstream Engineering

`checkpatch.pl` and compiler warnings only catch syntax and obvious type errors. Maintainers reject
patches that compile cleanly yet exhibit user-space habits, defensive AI slop, lifetime confusion,
or data structures fighting control flow. Use this reference to separate **broken/bad** code,
**mediocre ("works-by-accident")** code, and **solid good-taste** kernel C.

Always obey `finding-discipline.md` ("Compare to the neighbours") first: never force a shiny idiom
into a driver whose surrounding file uses an older, working convention cleanly.

## 1. Data Structures vs. Control Flow (Linus's Core Rule)

| Level | Pattern | Why Maintainers Hate / Accept It |
|---|---|---|
| **Bad** | Deeply nested `if/else` trees tracking 4 boolean locals (`did_alloc`, `locked`, `registered`, `is_head`) to decide what to run or undo. | Combinatorial state explosion; at least one error cell leaks or double-frees. |
| **Mediocre** | Chopping one cohesive 90-line state transition into 5 single-caller 18-line helpers passing 7 pointer arguments around just to reduce line count. | Hides lock/lifetime context across stack frames without hiding any design complexity ("shallow functions"). |
| **Good Taste** | **Reshape the data so special cases disappear**: indirect pointers (`struct node **pp = &head`) removing head-node branches; `static const struct chip_info` `.rodata` descriptor tables / capability bits replacing `switch (hw_id)` ladders across ten functions; distinct sequential `goto err_undo_step` labels matching acquisition order. | Control flow stays linear; adding hardware variants becomes a `const` table row rather than surgery across control paths. |

## 2. Scope-Based Cleanup (`<linux/cleanup.h>`) vs. Classic `goto` Ladders

Modern trees (`v6.5+`, when `<linux/cleanup.h>` landed) provide `__free(kfree)`, `guard(mutex)(&lock)`, `guard(spinlock_irqsave)(&lock)`,
`guard(rcu)()`, `scoped_guard(...)`, and `return_ptr(p)`. They eliminate manual unlock/free ladders
when used strictly, and cause catastrophic UB when mixed carelessly.

- **BAD (Fatal UB — Never Ship)**:
  - Declaring `struct foo *p __free(kfree);` **without immediate initialization** (`= NULL` or `= kzalloc(...)`), OR placing a `goto out;` above `p`'s declaration that jumps *past* `p` to a label inside the same scope. At scope exit, the cleanup attribute frees uninitialized stack garbage.
  - Mixing `goto err_*` resource unwind and `__free()`/`guard()` in the **same function** (`include/linux/cleanup.h` explicitly warns against interleaving them).
- **Mediocre**:
  - Converting one function in a legacy `goto`-ladder driver to `guard(mutex)` while 40 sibling functions use `mutex_lock`/`goto unlock`, creating jarring local inconsistency for a 3-line fix.
- **Good Taste**:
  - In files/subsystems already adopting `cleanup.h`: initialize every `__free(...)` variable at declaration (`= NULL` or constructor), transfer ownership out exclusively via `return_ptr(p)` / `no_free_ptr(p)`, and return `-Exxx` directly with zero `goto` labels.
  - In classic files (and minimal `Cc: stable` fixes, since backports to older LTS trees may lack specific `__free` helpers!): write strict reverse-order `goto err_<action>` ladders where every label names the exact undo action (`err_unmap:`, `err_free_ida:`), never numbered `out1:` / `err2:`.

## 3. Managed Device Resources (`devm_*`) Lifetime Traps

`devm_*` releases resources in `devres_release_all()` **after** `driver->remove()` finishes.

- **BAD (Classic UAF / Race)**:
  - **`devm_request_irq()` mixed with manual `remove()` teardown**: `remove()` stops clocks, frees a non-`devm` workqueue/ring, or unmaps state, and an IRQ fires *before* `remove()` returns and `devres` finally frees the IRQ.
  - **`devm_kzalloc()` for reference-counted / device-embedding objects** (`struct device`, `struct net_device`, `struct wiphy`, `struct cdev`, `struct kobject`): user space holding an open fd or sysfs handle past driver unbind hits freed memory when `devres` sweeps it. Their memory belongs in their own `->release()` callback.
- **Mediocre**:
  - Calling `devm_kfree()` everywhere on normal runtime paths—if memory cycles dynamically during runtime rather than living from `probe()` to detach, `kmalloc`/`kfree` is the honest tool.
- **Good Taste**:
  - Use `devm_*` strictly for resources whose lifetime equals `probe() -> post-remove()`. When interleaving custom teardown steps into a `devm_*` chain, register them via **`devm_add_action_or_reset()`** in acquisition order so `devres` unwinds the entire stack in exact reverse order.

## 4. Flexible Arrays, `__counted_by`, and Allocation Idioms

- **BAD**:
  - Fake flexible arrays (`u8 data[0]` or `u8 data[1]`), open-coded `kmalloc(sizeof(*p) + n * sizeof(*p->elem), ...)` without overflow helpers, or **populating `p->elem[i]` *before* setting `p->count = n` on a `__counted_by(count)` struct** (triggers an immediate runtime UBSAN bounds fault because dynamic object size evaluates `p->count == 0`!).
- **Mediocre**:
  - Printing `"failed to allocate memory\n"` on `kmalloc` failure (the page allocator already dumps a loud OOM/warn trace unless `__GFP_NOWARN` was set).
- **Good Taste**:
  - Declare C99 flexible array `struct item elem[] __counted_by(n_elem);`; allocate flexible-array structs via `kzalloc_flex()` / `kmalloc_flex()` (where present in `v7.0+`; `kzalloc_obj` / `kzalloc_objs` are for fixed-size objects/arrays only) or `kzalloc(struct_size(p, elem, n), GFP_KERNEL)` on `<v7.0` and stable-backport targets; assign `p->n_elem = n;` **immediately** after the `!p` check and *before* touching `p->elem[]`; shrink `p->n_elem` *after* clearing elements.

## 5. Error Pointers, Probe Deferral & Diagnostic Taste

- **BAD**:
  - Mindless **`IS_ERR_OR_NULL(p)`** when the callee returns only `ERR_PTR` (dead `NULL` branch) or returns `NULL` on failure while the caller writes `return PTR_ERR(p);` (`PTR_ERR(NULL)` is **`0`**, silently turning failure into success!).
  - Raw `%p` (hashes pointer address into useless noise for most error messages) or `%px` (leaks raw kernel addresses in production dmesg).
- **Mediocre**:
  - `if (err != -EPROBE_DEFER) dev_err(dev, "failed: %d\n", err); return err;` hand-rolled in every `probe()` step, printing cryptic raw negative integers like `-22`.
- **Good Taste**:
  - Know the callee's exact tri-state contract (`ERR_PTR` on error vs. `NULL` when optional feature/DT property is absent). Use **`ERR_CAST(p)`** for typed pointer casting, **`%pe`** to print symbolic error names (`-EINVAL`) directly from `ERR_PTR(err)`, and **`return dev_err_probe(dev, err, "...\n");`** in `probe()` paths (silences `-EPROBE_DEFER` spam while recording the deferral reason in debugfs).

## 6. UAPI, Padding Holes & 32/64-Bit Portability

- **BAD**:
  - Unaligned `__u64` inside `include/uapi/` structs (4-byte aligned on 32-bit x86, 8-byte aligned on x86_64 -> instant ABI break without compat wrappers); unchecked `flags` or `reserved` fields (prevents ever extending the ioctl/netlink struct); stack struct initialized only by field assignment and passed to `copy_to_user` (leaks uninitialized kernel stack bytes through unnamed compiler padding holes!).
  - Raw 64-bit `/` or `%` (`u64_val / divisor`) — compiles on x86_64/arm64, fails linking on 32-bit `i386`/`arm` with undefined `__udivdi3`.
- **Good Taste**:
  - Use `__aligned_u64` in UAPI structs; verify **zero implicit holes** with `pahole -C`; validate `if (req.flags & ~KNOWN_FLAGS) return -EINVAL;` and `if (memchr_inv(req.reserved, 0, sizeof(req.reserved))) return -EINVAL;`; `memset(&resp, 0, sizeof(resp))` before filling and copying out.
  - Use `<linux/math64.h>` (`div_u64`, `div64_u64`, `DIV_ROUND_UP_ULL`) for 64-bit division and exact `%zu`/`%zd`/`%pap`/`%pad` printk specifiers. Keep stack frames lean (`< 1024` bytes; never put large structs/arrays on the 8K/16K kernel stack).

## 7. Subsystem Sharp Edges (Netdev, Wireless & MM)

- **Networking & `sk_buff`**:
  - Reload cached header pointers (`eth_hdr(skb)`, `ip_hdr(skb)`, `ieee80211_hdr`, `skb->data` offsets) after **every** `pskb_may_pull()`, `skb_linearize()`, `pskb_expand_head()`, or `skb_cow()`—underlying `skb->head` may have moved.
  - Use `consume_skb()` / `dev_consume_skb_any()` on normal packet consumption and `kfree_skb()` / `kfree_skb_reason()` only on actual drops (calling `kfree_skb` on normal TX completion poisons drop-monitor telemetry).
  - Validate netlink attributes through strict `struct nla_policy` tables rather than manual `nla_len()` arithmetic.
- **Wireless (`cfg80211` / `mac80211` / drivers)**:
  - Assert locking invariants in code with `lockdep_assert_wiphy(wiphy)` (or `lockdep_assert_held()`) rather than prose comments that rot.
  - Prefer `wiphy_work` / `wiphy_delayed_work` (`wiphy_work_queue`, `wiphy_work_cancel`) over raw `work_struct` tasks that re-acquire `wiphy_lock` internally—eliminating classic AB-BA deadlocks between `wiphy_lock()` teardown and `cancel_work_sync()`.
- **Memory Management (`mm` / `hugetlb`)**:
  - Use `struct folio` APIs rather than adding new `struct page` consumers where the subsystem has converted; keep charge/reservation/subpool accounting strictly symmetric across every `(input × concurrent-free)` unwind cell; never add `VM_BUG_ON` where `VM_WARN_ON_ONCE` + error recovery works.
