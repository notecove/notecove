# Plan Critique — Note Loading Performance (iOS)

## Ordering Analysis

**Current order: 1 → 2 → 3 → 4 → 5 → 6 → 7**

- Steps 1-2 (instrument → measure): Correct, must come first.
- Steps 3-6 (optimizations): The ordering is sound. Step 3 (snapshot) is independent. Steps 4 → 5 have a natural dependency: batch the bridge calls first (Step 4), then move the file prep work off main thread (Step 5). Step 6 (sleep) is independent of 3-5.
- Step 7 (final measurement): Correct, must come last.

**Verdict:** Ordering is good. No circular dependencies.

## Feedback Loop

**Issue:** The plan only measures at the start (Step 2) and end (Step 7). We should measure after each optimization step to know which change had the most impact and whether the remaining steps are still worth the effort.

**Fix:** Add a sub-item to Steps 3-6: "Re-run on device, collect timings, compare to baseline."

## Debug Tools

The instrumentation in Step 1 IS the debug tool. It's placed correctly (before any optimization work). The plan should note that instrumentation must be preserved through Steps 3-6 and only cleaned up in Step 7.

## Missing Items

### 1. Compressed snapshots are always complete (significant optimization)

From `ADR/storage/format-design.md` — the snapshot write protocol:

1. Write header with status `0x00`
2. Write vector clock + document state
3. `fsync()`
4. Seek to offset 5, write status `0x01`
5. `fsync()`
6. If compressed: **compress the complete file to `.snapshot.zst`, delete uncompressed**

**Key insight:** A `.snapshot.zst` file was compressed AFTER the write protocol completed (status was already `0x01`). Therefore, **compressed snapshots are always complete by definition**. `isSnapshotComplete` can return `true` immediately for `.snapshot.zst` files without reading them at all.

Only uncompressed `.snapshot` files (which represent in-progress writes that were interrupted before compression) need the status byte check.

This eliminates the most expensive part of the snapshot double-read for the common case (compressed snapshots).

### 2. Error handling in batch bridge method

Step 4 needs to define: what happens if one log file in the batch fails to parse? Options:

- Skip the bad file and continue (log a warning)
- Abort the entire batch

The current per-file loop logs errors but continues. The batch method should match this behavior.

### 3. Thread safety with JSContext

Step 5 must note that `JSContext` operations (bridge calls) MUST stay on the thread that created the context. File I/O can move to a background thread, but all bridge invocations must remain on the main thread.

## Risk Assessment

| Step | Risk     | Notes                                                                     |
| ---- | -------- | ------------------------------------------------------------------------- |
| 3    | Low      | Caching/short-circuit is straightforward                                  |
| 4    | Medium   | New bridge method, but Yjs re-application is safe (idempotent)            |
| 5    | Medium   | Threading with JSContext requires care                                    |
| 6    | **High** | Sleep exists to prevent data loss; must verify coordination is watertight |

Step 6 has the highest risk. The plan's approach (completion-based coordination with safety timeout) is sound, but the testing sub-item should be more specific about edge cases.

## Design Document Compliance Audit

### `ADR/storage/format-design.md`

- **Compliant.** No file format changes. Only changing how files are read.
- **Snapshot write protocol insight** captured above (`.snapshot.zst` ⇒ always complete).
- **Log file reading protocol** preserved: still reading header + records + applying in sequence order.

### `ADR/storage/yjs-sync-architecture.md`

- **Compliant.** Not changing the sync flow or update delivery mechanism.
- **Note:** "Applying the same update twice is safe" (Section 1.4). This gives us safety margin for the batch method — even if vector clock skipping has a subtle difference in the batch path, Yjs handles duplicates gracefully.

### `ADR/storage/supplemental.md`

- **Compliant.** Preserving the iOS architecture pattern (Swift ↔ JavaScriptCore bridge via `CRDTBridge`).
- **Noted:** Supplemental doc lists "Background sync workers to avoid blocking main thread" as a future improvement. Step 5 partially addresses this.

## Recommendations

1. **Add the `.snapshot.zst` ⇒ always-complete short-circuit** to Step 3
2. **Add intermediate measurements** after each optimization step
3. **Add explicit thread safety note** to Step 5
4. **Expand Step 6 testing** to cover: rapid note switching, switching from edited note, switching from unedited note
5. **Preserve instrumentation** through Steps 3-6
