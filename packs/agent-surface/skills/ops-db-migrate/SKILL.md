---
name: ops-db-migrate
description: "Execute zero-downtime database schema and data migrations safely using expand-and-contract steps, lock timeouts, chunked idempotent backfills, and rollback checks. Use when modifying relational schemas, backfilling large tables, renaming or dropping columns, or changing data formats in live systems. Do NOT use for general feature coding or read-only query profiling (`verify-performance`)."
---

# Safe Schema & Data Migration

Execute schema and data changes so running application instances keep working across deploy windows and failures can be rolled back without data loss.

## Expand-and-Contract Protocol

Never apply a breaking schema change in one deploy when older code may still be running.

1. **Expand**: add the new nullable column, table, index (`CONCURRENTLY`), or constraint (`NOT VALID`) without removing or renaming the old contract.
2. **Dual-write / Read-fallback**: deploy application code that writes both old and new representations and reads with safe fallback.
3. **Backfill**: populate historical rows in bounded, resumable chunks.
4. **Validate & Enforce**: validate `NOT VALID` constraints (`VALIDATE CONSTRAINT`) and add `NOT NULL` / stricter checks only after backfill reaches zero remaining nulls or mismatches.
5. **Contract**: remove old reads/writes in application code first, verify zero traffic on the legacy field, then drop legacy columns or tables in a later migration.

## Migration Safety Rules

- **Set short lock timeouts**: configure `lock_timeout` and `statement_timeout` before DDL (`ALTER TABLE ... ADD COLUMN` with volatile defaults or table rewrites must never queue indefinitely behind long transactions and block all reads/writes).
- **Avoid blocking index builds**: use concurrent index creation (`CREATE INDEX CONCURRENTLY` in PostgreSQL, online DDL in MySQL) outside an explicit transaction block where the engine requires it.
- **Keep transactions short**: never backfill millions of rows inside a single migration transaction.
- **Chunked, idempotent backfills**: process by primary-key range (e.g., `1000`–`5000` rows per batch) with `WHERE target IS NULL` or an explicit cursor/watermark, sleeping or throttling on replication lag.
- **Test both directions**: verify forward migration (`up`), backfill idempotency (running twice yields identical state), and rollback (`down`) against representative data before shipping.
- **Separate schema from data backfills** when runtime scales with table size: let schema migrations stay fast DDL (< seconds) and run backfills as observable, resumable jobs.

## Verification Checklist

- Forward migration runs cleanly on a fresh database and on a seeded copy of production schema/volume.
- Concurrent reads and writes from the previous application version succeed during and after Expand + Backfill.
- Lock acquisition time and query plans match expectations (`verify-performance` when adding hot-path indexes or triggers).
- Down migration / rollback plan is verified or explicitly documented as one-way before production execution.
