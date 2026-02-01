# Plan Critique — Note Loading & Editing Stalls

## Ordering

The ordering is good. Step 1 (bypass getDocumentState) and Step 2 (save snapshot on switch) are the highest-impact loading fixes and should come first. Step 3 (loadNoteInfo async) must precede Step 4 (fix syncNote). Step 5 (yield) is standalone. Step 6 (investigate vector clock loss) is independent and could move earlier, but keeping it after the main fixes is fine — the main fixes don't depend on it.

**Feedback loop**: After Steps 1+2, the user can deploy and test note loading improvement. After Steps 3+4+5, they can test editing stalls. Good progression for interactive testing.

## Critical Bug Found

**Step 2 has a pre-existing bug in onChange that must be fixed.** In `NoteEditorView.swift`, `note` is `let note: Note`. When `onChange(of: note.id)` fires, `note` has already been updated to the NEW note by SwiftUI. So:

```swift
CRDTManager.shared.closeNote(noteId: note.id)  // closes NEW note (wrong!)
```

This means:

- The OLD note's JSContext doc is never closed (memory leak)
- The OLD note's snapshot is never saved (the bug we want to fix)
- `closeNote` on the new note is a no-op (it hasn't been opened yet)

**Fix**: Use the `oldValue` parameter from `onChange(of: note.id) { oldValue, _ in }` for the old note ID, and get the sdId from the storage manager (single active SD).

This should be called out explicitly in Step 2 as it's a bug fix alongside the snapshot save.

## Missing Items

1. **Step 1 edge case**: When loading from a filesystem snapshot (not DB cache) and 0 new records are applied, we still need `getDocumentState` because the filesystem snapshot state went through the JSContext bridge and we don't have the raw bytes in Swift. The bypass only works for the DB cache path where we have the original bytes. The plan says "when cache was used" which is correct, but should be explicit about DB cache specifically.

2. **Step 4 timing**: `loadNoteInfo` is currently synchronous (not async). Step 3 makes it async. Step 4 depends on Step 3 being complete. The plan has them in the right order but should note the dependency explicitly.

## Risk Assessment

- **Step 1**: Low risk. Returning cached bytes when 0 records applied is logically sound — the Y.Doc state is definitionally identical. The Yjs encoding may differ byte-for-byte but is semantically equivalent, and the editor handles both.

- **Step 2**: Medium risk due to the onChange timing bug. Need careful testing that we're saving the correct note's snapshot (the OLD note, not the new one). Also need to verify that `saveSnapshotAndUpdateMetadata` works correctly when called before `loadNote`'s flush coordination — the JSContext doc has the load-time state (not including recent edits), but that's correct since the vector clock matches.

- **Step 3**: Medium risk. `loadNoteInfo` is called from `syncNote`, `fullSync` loop, and `reconcile`. All callers need to become async-aware. The `fullSync` loop processes hundreds of notes — making it async means it can yield between notes (good for UI responsiveness).

- **Step 4**: Low risk. Straightforward elimination of a redundant load cycle.

- **Step 5**: Very low risk. `Task.yield()` is standard.

- **Step 6**: Investigation step — outcome is unknown until we trace through the code.

## Design Compliance Audit

| Document                               | Status        | Notes                                                                                                                                             |
| -------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADR/storage/format-design.md`         | **Compliant** | No changes to snapshot format, vector clock structure, or log file format. Sharding unchanged.                                                    |
| `ADR/storage/yjs-sync-architecture.md` | **Compliant** | Step 4 relies on "apply same update twice is safe" for editor push. New clientIDs per session unchanged. Origin markers preserved.                |
| `ADR/storage/supplemental.md`          | **Compliant** | JSContext ↔ WKWebView dual-doc pattern preserved. Fragment name `'content'` unchanged.                                                            |
| `ADR/storage/startup-sync-strategy.md` | **Compliant** | Warm start contract preserved. Polling groups continue to work. Step 5 adds yielding (improves compliance with "yield to main thread" principle). |

No violations found.
