---
status: active
date: 2026-03-20
tags: [architecture, crdt, sync, storage, cross-sd, formal-verification]
---

# Cross-SD Migration Protocol

## Overview

When a task is moved to a project in a different Storage Directory (SD), or a note is moved
to a folder in a different SD, the CRDT files (logs, snapshots, attachments) must follow.
Leaving CRDT data in the wrong SD means it can be silently orphaned if that SD is archived,
desynced, or selectively replicated.

This ADR specifies the migration protocol, which has been **formally verified** using both
Quint (simulation + Apalache exhaustive model checking) and TLA+ (TLC exhaustive search)
before implementation.

Specs: `formal-specs/cross-sd-migration/`

---

## Invariants

1. **Tasks live in the same SD as their project.**
2. **Notes live in the same SD as their folder.**
3. **A project's `default_folder_id` is always in the same SD as the project.**

When a move would violate an invariant, CRDT migration is triggered automatically.

---

## New ID on Move

The migrated item receives a **new ID** in the target SD. The original item (old ID) is
soft-deleted in the source SD.

**Why new ID instead of same ID:**

- Round-trips are safe: moving X from A→B creates Y, then moving Y from B→A creates Z.
  Each tombstone (for X, for Y) wins unconditionally for its own ID. No conflicts.
- A moved item with the same ID would require resurrection semantics to handle round-trips
  correctly — resurrection introduces complex split-brain scenarios that are hard to verify.
- Soft delete keeps the source CRDT files in Recently Deleted, giving PostWriter B's edits
  a natural home without requiring reconstitution logic.

**Link rewriting:** Migration offers to batch-rewrite `[[N:X|...]]` → `[[N:Y|...]]` links.
The backlink index (`link-repository.ts`) supports enumerating all notes that link to a given
note. Task relationships (parent, blocked-by, discovered-from) are similarly rewritable.

**Mapping file:** A forwarding address `{SD-A}/moved/{type}/{X_id}` → `{sd_b_id}/{Y_id}` is
written so tooling can resolve broken links and users can trace migration history.

---

## No Resurrection

**Tombstones are final. There is no resurrection mechanism.**

When X's tombstone is written in the source SD, X is permanently dead there — placed in
Recently Deleted. No CRDT write can make X live again. The sync layer does not compare
vector clocks against tombstones — the tombstone wins unconditionally for X.

Y is a different item (different ID) and is unaffected by X's tombstone.

---

## Source CRDT Files Are Kept

Unlike a hard delete, migration performs a **soft delete**: the tombstone is written but the
CRDT files remain in SD-A. They are accessible under Recently Deleted until the user empties
trash or the aging policy removes them.

**Why keep files:** PostWriter B may write to X during migration (X loaded in memory). B's
write appends to X's CRDT log in SD-A. Since files are kept, B's write lands safely in
Recently Deleted — no orphaned data loss, no reconstitution needed.

---

## Protocol: Verified Migration Steps

The migrator (the instance performing the move) executes these steps **strictly in order**:

| Step | Action                                                    | Effect                                                                                       |
| ---- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1    | **Deep-copy CRDT files to target SD under new ID (Y)**    | `{targetSD}/{type}/{shard}/{Y_id}/` has all logs, snapshots, attachments; full history       |
| 2    | **Update Y's metadata + write activity log in target SD** | Load Y's CRDT, call `updateMetadata(sdId, folderId, modified)`, unload; activity log written |
| 3    | **Soft-delete X in source SD**                            | Write tombstone at `{sourceSD}/deleted/`; X's CRDT files kept; X in Recently Deleted         |
| 4    | **Write mapping file**                                    | `{sourceSD}/moved/{type}/{X_id}` → `{targetSD_id}/{Y_id}` for link resolution                |

Then the migrator:

- Updates its local SQL `sdId` and item `id` to Y in the target SD
- Offers to rewrite `[[N:X|...]]` / `[[T:X|...]]` links to Y
- Rewrites parent, blocked-by, discovered-from task relationships as needed

---

## Verified Properties

| Property                 | Description                                                           | Verified |
| ------------------------ | --------------------------------------------------------------------- | -------- |
| **TombstoneAfterCopy**   | X not tombstoned until Y safely exists in SD-B                        | ✓        |
| **TombstoneWins**        | Once tombstoned, X is in Recently Deleted for observers (not live)    | ✓        |
| **DataAlwaysAccessible** | X's CRDT data always reachable (soft delete keeps files)              | ✓        |
| **NoIdConflict**         | Y exists whenever X is tombstoned; X's tombstone says nothing about Y | ✓        |
| **NodeBTombstoneWins**   | B writing to X doesn't make X live after tombstone                    | ✓        |

Verification runs:

- `quint run cross_sd_migration.qnt --invariant=<name>` — simulation (10,000 traces each)
- `quint verify cross_sd_migration.qnt --invariants ...` — Apalache bounded exhaustive
- `tlc CrossSdMigration.tla -config CrossSdMigration.cfg` — TLC exhaustive model check

---

## Three-Actor Safety Analysis

The formal model covers three actors and verifies safety for all of them under arbitrary
artifact delivery ordering.

### Actor 1: Mover (A)

Executes the four migration steps in strict order. After step 4: Y is live in target SD,
X is in Recently Deleted in source SD, tombstone is written, mapping exists.
A's local DB updates to Y (new ID) in the target SD.

### Actor 2: Observer C (source SD only)

C has access only to the source SD — never learns about the target SD directly.

**All orderings are safe:**

- C sees tombstone → X is permanently in Recently Deleted. C may still have a stale DB
  entry; when C's sync processes the tombstone it marks X deleted (recently_deleted state).
- C eventually learns Y exists via the target SD's activity log (if C gains access to target SD).
- C never sees Y: correct — Y is inaccessible to C. If C later gains access to the target SD,
  the activity log there will surface Y.

### Actor 3: PostWriter B (has SD-A access, writes to X)

B has X loaded in memory and writes new CRDT data to SD-A's X files during migration.

**Under v3 (soft delete + new ID):**

- B's write to X appends to X's CRDT log in SD-A.
- When step 3 runs, X is tombstoned but **files are kept** — B's write is preserved in
  X's Recently Deleted entry.
- Tombstone wins for liveness: X is in Recently Deleted, not live.
- **No reconstitution needed.** B's write is not lost — it's in Recently Deleted.
- B can observe the tombstone, discover Y via activity log, and understand the migration.

**Safety invariant (NodeBTombstoneWins):** B writing to X after the tombstone does not make
X live. X remains in Recently Deleted regardless of B's writes.

---

## Ordering Safety Under Arbitrary Sync Delivery

Cloud sync may deliver artifacts in any order. All orderings are safe:

### Tombstone arrives before activity log (target SD not yet known)

→ Observer marks X in Recently Deleted. When Y's activity log eventually arrives, observer
learns Y is in target SD. No data loss — X's files are kept in Recently Deleted.

### Activity log (for Y) arrives before target CRDT files

→ Observer knows Y is in target SD (sdId updated). When CRDT files arrive, they are
where expected. Consistent.

### Target files arrive before activity log

→ Observer updates sdId when activity log arrives. Target CRDT files already present.

### Stale source-SD metadata arrives after observer knows target SD

→ The **modified-timestamp guard** in `upsertNote` / `upsertTaskFromSync` prevents rollback:

```sql
sd_id = CASE WHEN excluded.modified > notes.modified
             THEN excluded.sd_id
             ELSE notes.sd_id
        END
```

Migration writes `modified = Date.now()` in Y's metadata, which is strictly greater than
any pre-migration source-SD timestamp. This is the discriminant.

---

## Crash Safety

| Crash point                 | State                                            | Recovery                                                |
| --------------------------- | ------------------------------------------------ | ------------------------------------------------------- |
| After step 1, before step 2 | Y in SD-B; no tombstone for X; X live in SD-A    | Re-run from step 2 — Y already copied, safe to continue |
| After step 2, before step 3 | Y live in SD-B; no tombstone; X live in SD-A     | Re-run from step 3 — detect Y already exists            |
| After step 3, before step 4 | X tombstoned in SD-A; Y live in SD-B; no mapping | Cleanup writes mapping; item safely in target SD        |
| After step 4                | Complete                                         | —                                                       |

Crash safety is strongest from step 3 onward — once X's tombstone is written, the item
is logically dead in SD-A regardless of what files remain.

---

## Round-Trip Safety

Moving X from A→B creates Y (new ID). Moving Y from B→A creates Z (new ID).

- X's tombstone is in SD-A for X. Tombstone wins for X. X is in Recently Deleted in SD-A.
- Y's tombstone is in SD-B for Y. Tombstone wins for Y. Y is in Recently Deleted in SD-B.
- Z is a new item in SD-A with a new ID. Z is live in SD-A.

No conflicts. Each tombstone applies only to its own item ID. Each migration is independent.

---

## What Is Not Covered

- **iOS initiating cross-SD moves**: Not yet supported. iOS benefits automatically from
  desktop-initiated migrations.
- **Folder moves across SDs**: Cascades to all notes in that folder; each migrated
  individually using this protocol.
- **Concurrent migrations** (two instances migrating the same item simultaneously):
  Prevented at the UI level; treated as out of scope for the protocol itself.

---

## References

- Quint spec: `formal-specs/cross-sd-migration/cross_sd_migration.qnt`
- TLA+ spec: `formal-specs/cross-sd-migration/CrossSdMigration.tla`
- Tenets: `ADR/storage/Storage_Implementation_Tenets.md`
- Storage format: `ADR/storage/format-design.md`
- Sync architecture: `ADR/storage/yjs-sync-architecture.md`
