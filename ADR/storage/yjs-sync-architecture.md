# Yjs Sync Architecture

**Date**: 2025-01-24
**Status**: Active

## Overview

NoteCove uses Yjs CRDTs (Conflict-free Replicated Data Types) to enable real-time collaborative editing and offline-first synchronization. This document describes how Yjs sync works in NoteCove across desktop, iOS, and web platforms.

## 1. Yjs Core Concepts

### 1.1 ClientID

**What it is**: A random 53-bit integer that uniquely identifies a Y.Doc instance.

**Purpose**: Used internally by Yjs for CRDT conflict resolution. When two clients make conflicting changes to the same position, the clientID determines the winner (higher clientID wins in tie-breaks).

**Key principle**: **Yjs is designed to create a new ClientID for every session.**

Why a new clientID per session?

- Each Y.Doc instance needs a unique clientID
- If two Y.Doc instances share the same clientID and make concurrent changes, **permanent document corruption** can occur
- Users may open multiple browser windows with the same account - each window has its own Y.Doc and needs a unique clientID

**Important**: NoteCove's `instanceId` is **separate** from Yjs `clientID`:

- `instanceId`: Stable per app installation, used for log file naming and vector clocks
- `clientID`: Random per Y.Doc instance, used internally by Yjs for CRDT resolution

### 1.2 Document GUID

**What it is**: An optional string passed to `new Y.Doc({ guid: "..." })`.

**Purpose**: Identifies the document (like a "room name"). Used by sync providers to match documents across clients.

**In NoteCove**: We set `guid: noteId` to help with debugging and identification, but this is purely informational. The GUID does NOT affect sync behavior.

**Key principle**: **GUID and clientID are completely independent.** Setting the same GUID on two Y.Doc instances does NOT give them the same clientID.

### 1.3 State Vectors

**What it is**: A map of `{ clientID: clock }` pairs representing which operations from each client have been seen.

**Purpose**: Allows efficient sync by computing which operations are missing.

**How it works**:

- Each operation is identified by `{ clientID, clock }` (Lamport Timestamp)
- The clock auto-increments with each insertion from that client
- State vector tracks the highest clock seen from each clientID
- When syncing, clients compare state vectors to determine what's missing

**Key principle**: An update is "new" if its `clock > stateVector[clientID]`. Unknown clientIDs are treated as having `clock = 0` (all operations are new).

### 1.4 Applying Updates

**What Y.applyUpdate does**:

1. Decodes the update to extract operations
2. For each operation, checks if it's already applied (using state vector)
3. Applies new operations and updates the state vector
4. Fires the `'update'` event with the applied changes

**Key principles**:

- **Applying the same update twice is safe.** Yjs deduplicates based on `{ clientID, clock }`.
- **Order doesn't matter.** As long as all updates eventually arrive, documents converge.

## 2. NoteCove Concepts

### 2.1 Instance ID

**What it is**: A stable UUID generated on first app launch, stored in profile configuration.

**Purpose**: Identifies this app installation for:

- Vector clock entries (tracking sync progress per instance)
- CRDT log file naming (e.g., `<instanceId>_<timestamp>.bin`)
- Activity sync coordination between instances

**Location**: `~/.notecove/profile/notecove.json` → `instanceId` field

### 2.2 Profile ID

**What it is**: A Base32-encoded unique identifier for a user profile.

**Purpose**: Identifies a collection of user preferences and settings, including which storage directories are attached. Supports multiple profiles per installation of NoteCove (e.g., "Development", "Production", "Work").

**Location**: `~/.notecove/profiles.json` contains the list of profiles.

### 2.3 Note ID

**What it is**: A Base32-encoded unique identifier for each note.

**Purpose**: Used as:

- Database primary key
- Y.Doc GUID
- File system path component
- IPC message identifier

## 3. Desktop Sync Architecture

### 3.1 Process Model

```
┌─────────────────────────────────────────────────────────┐
│                    Electron Main Process                │
│  ┌─────────────────────────────────────────────────┐   │
│  │               CRDTManager                        │   │
│  │  ┌───────────┐ ┌───────────┐ ┌───────────┐     │   │
│  │  │ Y.Doc A   │ │ Y.Doc B   │ │ Y.Doc C   │     │   │
│  │  │ clientID: │ │ clientID: │ │ clientID: │     │   │
│  │  │ 12345     │ │ 67890     │ │ 11111     │     │   │
│  │  └───────────┘ └───────────┘ └───────────┘     │   │
│  └─────────────────────────────────────────────────┘   │
│                        ↕ IPC                            │
└─────────────────────────────────────────────────────────┘
                         ↕
┌─────────────────────────────────────────────────────────┐
│                  Renderer Process (Window 1)            │
│  ┌─────────────────────────────────────────────────┐   │
│  │             TipTapEditor + useNoteSync           │   │
│  │  ┌───────────┐                                   │   │
│  │  │ Y.Doc A   │  ← Only one note open at a time   │   │
│  │  │ clientID: │                                   │   │
│  │  │ 99999     │  ← DIFFERENT from main's clientID │   │
│  │  └───────────┘                                   │   │
│  └─────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
```

**Key points**:

- Main process manages ALL loaded notes (one Y.Doc per note)
- Each renderer window has ONE Y.Doc for its currently open note
- Main and renderer have **DIFFERENT clientIDs** for the same note (this is correct!)

### 3.2 Update Flow

#### Opening a Note (No Edit)

```
Renderer                    Main                      Storage
   │                         │                          │
   ├──note.load(noteId)─────>│                          │
   │                         ├──loadNote(noteId)───────>│
   │                         │<──Y.Doc state────────────┤
   │<──state (Uint8Array)────┤                          │
   │                         │                          │
   ├──Y.applyUpdate(state)   │                          │
   │  origin='load'          │                          │
   │                         │                          │
   ├──TipTap initializes     │                          │
   │  (may generate spurious │                          │
   │   update, filtered)     │                          │
   │                         │                          │
   │  NO writes to storage ──┼──────────────────────────┤
   │  NO timestamp update    │                          │
```

#### Editing a Note

```
Renderer                    Main                      Storage
   │                         │                          │
   ├──User types             │                          │
   │                         │                          │
   ├──Y.Doc fires 'update'   │                          │
   │                         │                          │
   ├──note.applyUpdate(id,   │                          │
   │   update)──────────────>│                          │
   │                         ├──writeNoteUpdate────────>│
   │                         │                          │
   │                         ├──Y.applyUpdate           │
   │                         │  (to main's Y.Doc)       │
   │                         │                          │
   │                         ├──update timestamp        │
   │                         │                          │
   │                         ├──broadcast to            │
   │                         │  other windows           │
   │                         │                          │
   │<──note:updated event────┤                          │
   │  (filtered - own update)│                          │
```

### 3.3 Origin Markers

Updates are tagged with an origin to prevent double-processing:

| Origin            | Source                     | Handler Behavior                               |
| ----------------- | -------------------------- | ---------------------------------------------- |
| `'load'`          | Initial state from main    | Renderer ignores in update handler             |
| `'remote'`        | Update from another window | Renderer ignores in update handler             |
| `'ipc'`           | Update from renderer       | Main skips handleUpdate (no double-write)      |
| `'reload'`        | ActivitySync reload        | Broadcast but don't persist                    |
| `[object Object]` | TipTap transaction         | If during loading, filtered; else sent to main |

### 3.4 Spurious Update Prevention

**Problem**: TipTap's Collaboration extension generates initialization updates when binding to Y.Doc, even when content hasn't changed.

**Solution**: Filter updates during the loading phase.

```typescript
// In useNoteSync.ts update handler
if (isLoadingRef.current) {
  // Ignore updates during loading - these are spurious initialization updates
  return;
}
```

**Special case for new notes**: When creating a new note, `setContent('')` and `setHeading({ level: 1 })` generate structural updates that MUST be sent to main. For new notes, loading is cleared BEFORE these calls.

## 4. iOS Sync Architecture

iOS uses a similar architecture but with different implementation details:

```
┌─────────────────────────────────────────────────────────┐
│                    Swift Native Code                    │
│  ┌─────────────────────────────────────────────────┐   │
│  │            CRDTManager (Swift)                   │   │
│  │  ┌───────────┐                                   │   │
│  │  │ Y.Doc     │  (via JavaScriptCore)             │   │
│  │  └───────────┘                                   │   │
│  └─────────────────────────────────────────────────┘   │
│                        ↕ JavaScript Bridge              │
└─────────────────────────────────────────────────────────┘
                         ↕
┌─────────────────────────────────────────────────────────┐
│                    WKWebView (Editor)                   │
│  ┌─────────────────────────────────────────────────┐    │
│  │             TipTap + Yjs (same as desktop)      │    │
│  └─────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────┘
```

**Key differences from desktop**:

- Swift side uses JavaScriptCore to run bundled JavaScript (Yjs runs in JSC, not compiled to Swift)
- Communication via `WKScriptMessageHandler` instead of Electron IPC
- Same update flow principles apply

## 5. Storage Interface

### 5.1 CRDT Log Files

Each note stores updates in CRDT log files using a sharded directory structure:

```
<storage-dir>/
  notes/
    <first-char>/           # First character of noteId (sharding)
      <second-char>/        # Second character of noteId (sharding)
        <noteId>/
          logs/
            <profileId>.<instanceId>.<timestamp>.crdtlog
          snapshots/
            <profileId>.<instanceId>.<timestamp>.snapshot.zst   # current format (compressed)
            <instanceId>_<timestamp>.snapshot                   # legacy format (backward compat)
```

**Log file format** (binary, see `binary-format.ts`):

- Header: 4-byte magic (`NCLG`) + 1-byte version
- Records: `[varint length][8-byte timestamp][varint sequence][data bytes]`
- Termination sentinel: `0x00` (length=0)

**Snapshot file format**:

- Header: 4-byte magic (`NCSS`) + 1-byte version + 1-byte status (0x00=incomplete, 0x01=complete)
- Vector clock: Array of `{ instanceId, sequence, offset, filename }` entries
- Document state: Full Y.Doc binary state

**Vector clock entries** track per-instance sync progress: which log file, byte offset, and sequence number was last processed.

### 5.2 Vector Clocks

Vector clocks track sync progress per instance (stored in snapshot files):

```typescript
interface VectorClockEntry {
  instanceId: string; // Instance UUID
  sequence: number; // Highest sequence number seen
  offset: number; // Byte offset in log file
  filename: string; // Log filename (e.g., "profile.inst.123.crdtlog")
}
```

**Purpose**: When loading a note, read the snapshot's vector clock to know where to resume reading from each instance's log files. Only replay records with `sequence > vectorClock[instanceId].sequence`.

### 5.3 Activity Logging

Activity logs track operations for cross-instance sync:

```
<storage-dir>/
  activity/
    <profileId>.<instanceId>.log    # One file per profile+instance
```

Each activity log is a text file with one record per line:

```
<itemType>|<itemId>|<sequenceNo>
```

**Item types**: `note`, `task`, `folder`, `project`, `media-note`, `media-task`, `virtual-folder`, `chat-channel`

**Example**:

```
note|abc123|42
task|def456|17
folder|0|5
virtual-folder|0|3
```

**Purpose**: When cloud sync detects changes, read activity logs from other instances to know which items need to be synced. Each instance only writes to its own log file (no multi-writer conflicts).

## 6. Debugging Guide

### 6.1 Common Issues

**Issue**: Modified timestamp updates when just opening a note

**Diagnosis**:

1. Check console for `[useNoteSync] Ignoring update during loading`
2. If NOT ignoring, the loading filter isn't working
3. Check if `isLoadingRef.current` is set correctly

**Issue**: Content lost when switching notes

**Diagnosis**:

1. Check if updates are being sent: `[useNoteSync] Sending update to main process`
2. Check if state is small when loading: `Got state from main process, size: X bytes`
3. For new notes, verify structural updates (setContent/setHeading) are sent

### 6.2 Debug Logging

Enable verbose logging by checking console for these prefixes:

- `[useNoteSync]` - Renderer-side sync logic
- `[CRDT Manager]` - Main process document management
- `[TipTapEditor]` - Editor initialization and updates

### 6.3 CRDT Log Inspection

Use the built-in inspection tool:

```bash
# Inspect all records in a .crdtlog file
node tools/inspect-crdt-log.js path/to/file.crdtlog

# Inspect a specific range of sequence numbers
node tools/inspect-crdt-log.js path/to/file.crdtlog 10 20
```

The tool decodes each record and shows:

- Record number, sequence, and byte offset
- Timestamp
- Yjs update contents (using `Y.logUpdate`)
- Decoded structure

For checking recent updates across all logs:

```bash
node tools/check-recent-crdt-updates.js <storage-dir>
```

## 7. Known Issues & Fixes

### 7.1 Spurious Timestamp Updates When Opening Notes

**Problem**: When opening an existing note (without editing), the modified timestamp would update.

**Root Cause**: TipTap's Collaboration extension (`y-prosemirror`) generates initialization updates when binding to a Y.Doc. These use the renderer's `clientID` to establish internal data structures.

**Why we cannot simply filter loading-phase updates**: If initialization updates are dropped, main never receives the structures they create. When the user subsequently edits, their updates reference those structures as Y.js dependencies — main is missing them, so the updates enter Y.js's pending queue and are never integrated (silent data loss).

**Current approach** (origin-based filtering + `skipTimestampUpdate`):

```typescript
// In useNoteSync.ts update handler

// 1. Drop updates that originated from loading or remote sync — these are
//    already reflected in main's state and don't need to be sent back.
if (origin === 'load' || origin === 'remote') {
  return;
}

// 2. TipTap initialization updates during the loading phase MUST be forwarded
//    to main so main has the dependency structures. We pass skipTimestampUpdate=true
//    so they don't cause a timestamp change.
window.electronAPI.note.applyUpdate(noteId, update, isLoadingRef.current);
```

Main writes the update to CRDT storage but skips the timestamp update when `skipTimestampUpdate` is true. Y.js idempotency means re-applying an update that's already present is harmless.

**Resolved**: As of commit `ff89b327`, read-only opens no longer write to CRDT storage. See section 7.3 for details.

**Special case for new notes**: When creating a new note, `setContent('')` and `setHeading({ level: 1 })` generate structural updates that MUST reach main with `skipTimestampUpdate=false` (they represent real initial content). The loading flag is cleared before these calls:

```typescript
if (isNewlyCreated) {
  editor.setEditable(!readOnly);
  setLoadingState(false); // Clear BEFORE structural updates — they must update the timestamp
  editor.commands.setContent('');
  editor.commands.setHeading({ level: 1 });
} else {
  editor.setEditable(!readOnly);
  setLoadingState(false); // Clear AFTER — initialization updates already forwarded
}
```

### 7.3 Read-Only Opens Writing to CRDT Storage (Resolved)

**Problem**: Opening a note without editing was writing TipTap initialization updates to the CRDT log, even though no user-visible content changed.

**Fix** (commit `ff89b327`): Before touching disk, apply the update to the in-memory Y.Doc and compare full document snapshots before and after. If the snapshot is unchanged (the update is a no-op), return early without writing.

```typescript
if (skipTimestampUpdate) {
  Y.applyUpdate(doc, update, 'ipc');
  const snapAfter = Y.encodeSnapshot(Y.snapshot(doc));
  const stateChanged =
    snapBefore.length !== snapAfter.length || !snapBefore.every((byte, i) => byte === snapAfter[i]);

  if (!stateChanged) {
    // Pure no-op — skip the disk write entirely
    return;
  }
  // State genuinely changed (e.g. brand-new note) — fall through to write
}
```

`Y.encodeSnapshot` is used rather than `Y.encodeStateVector` because the state vector only tracks insertions; deletions are tombstones that don't change it. `Y.snapshot` captures both the state vector and the delete set, so it correctly identifies deletions as real changes.

Y.js idempotency means re-applying an update already applied in the pre-check is harmless — the subsequent `state.snapshot.applyUpdate` call simply deduplicates.

### 7.2 Duplicate Note Loads

**Problem**: Notes would sometimes load twice when switching between notes.

**Root Cause**: Cleanup function was resetting `loadedNoteIdRef.current = null`, causing the guard check to pass on effect re-runs.

**Fix**: Remove the ref reset in cleanup. Component recreation with `key={noteId}` handles fresh state automatically.

## 8. Summary: Key Principles

1. **New clientID per session is correct** - Don't share clientIDs between main and renderer
2. **Applying the same update twice is safe** - Yjs deduplicates automatically
3. **Opening a note should NOT update timestamps or write to storage** - TipTap initialization updates are forwarded to main with `skipTimestampUpdate=true`; they are no-op writes and skipped entirely (see 7.3)
4. **Only real user edits should update timestamps** - Loading and sync should not
5. **instanceId ≠ clientID** - These serve different purposes

## References

- [Yjs Documentation](https://docs.yjs.dev/)
- [Yjs INTERNALS.md](https://github.com/yjs/yjs/blob/main/INTERNALS.md)
- [TipTap Collaboration Extension](https://tiptap.dev/docs/editor/extensions/functionality/collaboration)
- [y-prosemirror](https://github.com/yjs/y-prosemirror)
