---
status: active
date: 2026-05-01
tags: [storage, crdt, sync, mpc, peer, holding-area, write-invariant, sqlite]
---

# Peer-Received Updates Pattern

## Summary

When a device receives CRDT updates from a peer via a direct transport (e.g. Multipeer Connectivity over Bluetooth/Wi-Fi Direct), those updates are stored in a local SQLite table called `peer_pending_updates` — **not** written to SD `.crdtlog` files. This is an intentional, documented exception to the CRDT → activity log → SQL write invariant. The DB acts as a temporary holding area until iCloud delivers the same data via the SD.

## The Pattern

**Normal (local authorship) path:**

```
User edits → CRDT write (SD .crdtlog) → activity log entry → SQL cache
```

**Peer-received path:**

```
MPC receive → peer_pending_updates DB row → Y.Doc apply → SQL (via sync callbacks)
                                              ↓
                              (iCloud delivers SD file eventually)
                                              ↓
                             DB rows cleaned up (sub-file granularity)
```

Device B receives a binary Yjs update from Device A via MPC. Device B:

1. Inserts the update into `peer_pending_updates` (keyed by sender instance, item, and sequence number).
2. Applies the update to the in-memory Y.Doc immediately, so the UI reflects the change at once.
3. Does **not** write to any SD `.crdtlog` file.
4. Awaits iCloud to deliver Device A's `.crdtlog` file containing the same update.
5. When iCloud delivers and processes the file, the corresponding DB rows are deleted.

## Why Not Write to SD Files

SD `.crdtlog` files are **single-writer**: each file belongs to exactly one instance (the instance whose updates it records). Writing another instance's updates into a local `.crdtlog` file would:

1. **Cause iCloud re-sync loops.** iCloud would see a new or modified `.crdtlog` file on Device B and treat it as a change originating from B, triggering propagation back to all other devices — including Device A, which already authored those updates.
2. **Produce duplicate log files.** Other devices would receive both A's original file (via iCloud from A) and a copy on B's file tree, leading to double-application of updates.
3. **Violate the single-writer invariant.** The storage format guarantees each `.crdtlog` file has exactly one author. A file on B containing A's updates would break this invariant and make authorship tracking unreliable.

Storing in the local DB avoids all filesystem-level conflicts. The DB is local-only and never synced via iCloud.

## DB Schema: `peer_pending_updates`

This schema is shared across all platforms (desktop and iOS use the same SQLite schema).

```sql
CREATE TABLE peer_pending_updates (
  id                 TEXT     PRIMARY KEY,  -- 26-char Crockford base32 ID
  item_id            TEXT     NOT NULL,     -- ID of the note/task/folder/project
  item_type          TEXT     NOT NULL,     -- 'note' | 'task' | 'folder' | 'project'
  sender_instance_id TEXT     NOT NULL,     -- instance ID that authored the update
  sender_sequence    INTEGER  NOT NULL,     -- sequence number in sender's CRDT log
  update_data        BLOB     NOT NULL,     -- binary Yjs update
  received_at        INTEGER  NOT NULL      -- unix timestamp ms
);

CREATE INDEX peer_pending_updates_by_item
  ON peer_pending_updates(item_id, item_type);

CREATE INDEX peer_pending_updates_by_sender
  ON peer_pending_updates(sender_instance_id, item_id, sender_sequence);
```

`sender_sequence` corresponds to the varint-encoded sequence number in the `.crdtlog` binary record header (see `ADR/storage/format-design.md`). It uniquely identifies a record within a sender instance's log for a given item.

### Synthesized Updates and `sender_sequence`

The MPC sync protocol (step 7) sends **synthesized updates** — Yjs state deltas computed on-the-fly via `Y.encodeStateAsUpdate(doc, remoteStateVector)`. These are not tied to a specific `.crdtlog` record; they represent the aggregate of all local changes the remote peer is missing.

When inserting a synthesized update into `peer_pending_updates`, the `sender_sequence` **must be set to the sender's current CRDT log sequence** for the given item — obtained from the vector clock (`getVectorClock` on iOS, `crdtManager.getVectorClock` on Desktop) — **not zero**.

**Why zero is wrong:** The cleanup query deletes rows where `sender_sequence <= :newVectorClockSequence`. If `sender_sequence` is stored as 0 but the receiving device's vector clock is already at sequence N > 0 (because the SD was partially synced before the MPC session), the synthesized-update row would be deleted on the next iCloud CRDT log processing pass — before the update has been confirmed as superseded by iCloud delivery. This causes premature data loss.

**Correct value:** The sender's current vector-clock sequence for that item at the time the MPC session runs. If no vector clock is available (note never opened / not loaded), fall back to 0 — the update will be retained until the vector clock advances past 0, which is safe.

## Invariants

1. **Immediate application.** Received updates are applied to the in-memory Y.Doc immediately on DB insert, so the UI reflects peer changes without waiting for iCloud.
2. **DB is authoritative until iCloud converges.** The DB row is the only local record of the update until iCloud delivers Device A's `.crdtlog` file containing the same update.
3. **Cleanup on iCloud convergence.** Once iCloud delivers the SD file and it is processed, the DB rows for the covered records are deleted (see Cleanup Mechanism below).
4. **SD remains authoritative.** The SD is the permanent, canonical storage medium. The DB is a temporary holding area only. On any fresh DB reconstruction, peer-pending rows that have already been delivered via SD can be safely discarded.

## Write Invariant Exception

`ADR/storage/object-creation-lifecycle.md` requires the sequence CRDT → activity log → SQL for all mutations. This path is a deliberate exception because:

- **Peer updates are not local mutations.** They are remotely authored updates being held temporarily. The write invariant governs the authorship path; this path is a holding area for updates the local device did not author.
- **Yjs idempotency guarantees safety.** Applying the same Yjs update twice (once from the DB, once from the SD file when it arrives) is safe — Y.Doc convergence is guaranteed by Yjs semantics.
- **The SD remains authoritative.** If the DB is lost or rebuilt, no data is lost — iCloud will eventually deliver the SD files.
- **No activity log entry is needed.** The update originated on a peer device that already wrote its own activity log entry. The receiving device must not emit a duplicate entry.

## History Implication

The View History feature (Tools > View History) reconstructs document state by replaying CRDT updates. Currently, history is sourced exclusively from `.crdtlog` files on the SD.

**Requirement:** While updates are in the `peer_pending_updates` holding area (before iCloud has delivered the corresponding SD files), those updates must also be included in history reconstruction. Omitting them would produce gaps in history for changes made on nearby devices during a MPC session that has not yet been confirmed by iCloud.

This requirement is implemented: `history-handlers.ts` and `cli-server.ts` both call `getPendingHistoryUpdates()` which reads the `peer_pending_updates` table and converts rows to `HistoryUpdate[]`, passing them as the second argument to `TimelineBuilder.buildTimeline()` and `getHistoryStats()`.

## Cleanup Mechanism

Cleanup is **sub-file granularity** — rows are deleted record-by-record as the SD CRDT log is processed, not all-at-once when a file arrives.

**When cleanup runs:** After processing each record from a delivered `.crdtlog` file, the vector clock for the sender instance advances. Any `peer_pending_updates` rows whose `sender_sequence` is ≤ the new vector clock value for that instance and item can be safely deleted.

**Cleanup query** (run after advancing the vector clock for a given instance+item):

```sql
DELETE FROM peer_pending_updates
WHERE item_id          = :itemId
  AND item_type        = :itemType
  AND sender_instance_id = :senderInstanceId
  AND sender_sequence  <= :newVectorClockSequence;
```

**Why sub-file granularity matters:** Per `ADR/storage/Storage_Implementation_Tenets.md`, iCloud may deliver `.crdtlog` files in truncated form — a file containing records 1–10 may arrive with only records 1–5 visible initially. Cleanup tied to file arrival (rather than record processing) would prematurely delete rows for records 6–10 that have not yet been delivered. Tying cleanup to the vector clock advancement ensures rows are only deleted once the corresponding SD data is confirmed.

**Rows that are never cleaned up:** If iCloud never delivers a `.crdtlog` file (e.g., the SD is detached), the DB rows persist indefinitely. This is safe — they continue to serve as the source of truth for the received updates. On SD re-attach, normal sync processing will advance the vector clock and trigger cleanup.
