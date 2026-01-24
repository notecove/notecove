# Current Behavior Analysis

This document traces what actually happens when a note is opened in NoteCove.

---

## 1. Note Loading Sequence

### Step 1: Renderer requests note load

**Location**: `useNoteSync.ts:200-226`

```typescript
// Tell main process to load this note
await window.electronAPI.note.load(noteId);

// Get the current state from main process
const state = await window.electronAPI.note.getState(noteId);

// Apply the state to our local Yjs document with 'load' origin
Y.applyUpdate(yDoc, state, 'load');
```

### Step 2: Main loads note from storage

**Location**: `note-handlers.ts:57-88` → `crdt-manager.ts:156-249`

1. Main loads note via `crdtManager.loadNote(noteId, sdId)`
2. Creates `DocumentSnapshot` with Y.Doc (guid = noteId)
3. Applies all updates from CRDT logs to the Y.Doc
4. Sets up update listener on the Y.Doc

### Step 3: Renderer receives state and applies it

**Location**: `useNoteSync.ts:232-242`

```typescript
const state = await window.electronAPI.note.getState(noteId);
Y.applyUpdate(yDoc, state, 'load'); // <-- origin is 'load'
```

### Step 4: TipTap initializes

**Location**: `TipTapEditor.tsx:120-134` (Y.Doc creation) + `getEditorExtensions.ts:138-141` (Collaboration extension)

1. Renderer creates a fresh Y.Doc with `guid: noteId`
2. TipTap's Collaboration extension binds to the Y.Doc
3. **This is where spurious updates may be generated**

---

## 2. Update Handler Behavior

**Location**: `useNoteSync.ts:108-173`

```typescript
const updateHandler = (update: Uint8Array, origin: unknown) => {
  // Ignore updates from loading or remote sources
  if (origin === 'load' || origin === 'remote') {
    return; // ✓ Correctly filtered
  }

  // REMOVED: Code that ignored updates during isLoadingRef.current
  // This was removed because of a belief that TipTap's initialization
  // updates are needed for main to know about renderer's clientID.

  // All other updates are sent to main
  window.electronAPI.note.applyUpdate(noteId, update);
};
```

### The Critical Comment

```typescript
// REMOVED: We need to send TipTap's initialization updates to main even during loading
// so that main's state vector includes renderer's client ID. Without this, subsequent
// typing updates from renderer won't apply because main doesn't know about renderer's client.
```

**This comment's reasoning is INCORRECT** based on Yjs documentation:

- Yjs handles unknown clientIDs automatically
- When an update with an unknown clientID arrives, Yjs just adds it to the state vector
- There's no need to "pre-register" a clientID

---

## 3. Main Process Update Handling

**Location**: `crdt-manager.ts:310-478`

When main receives an update via `applyUpdate()`:

1. **Writes to disk** via `storageManager.writeNoteUpdate()`
2. **Updates vector clock** in the snapshot
3. **Updates modified timestamp** (line 459):
   ```typescript
   state.noteDoc.updateMetadata({ modified: now });
   ```
4. **Updates database cache** (lines 462-469)
5. **Broadcasts to other windows** (line 446)

**The problem**: Every update triggers timestamp update, including initialization updates.

---

## 4. What TipTap Generates During Initialization

Based on prior investigation (`debug-769-update.js`, `debug-769-mystery.js`):

1. TipTap's Collaboration extension creates a `ProsemirrorBinding`
2. The binding compares ProseMirror state to Y.js state
3. If there's any "difference" (even structural, not content), it calls `_prosemirrorChanged`
4. This generates an update with the renderer's clientID

**Size**: Approximately 769 bytes for the welcome note.

**Why does this happen?** The y-prosemirror sync plugin has a known issue where it may detect "differences" during initialization even when content hasn't actually changed, particularly with custom document layouts.

---

## 5. Origin Markers Currently Used

| Origin     | Set By                               | Filtered By             | Purpose                           |
| ---------- | ------------------------------------ | ----------------------- | --------------------------------- |
| `'load'`   | `useNoteSync.ts:242`                 | Renderer update handler | State loaded from main            |
| `'remote'` | `useNoteSync.ts:305`                 | Renderer update handler | Updates from other windows        |
| `'ipc'`    | `crdt-manager.ts:389`                | Main's doc.on('update') | Prevent double-write              |
| `'reload'` | `crdt-manager.ts:718`, `938`, `1065` | Main's doc.on('update') | ActivitySync reloads              |
| (none)     | TipTap/y-prosemirror                 | NOT filtered            | **Problem: treated as user edit** |

---

## 6. The Spurious Update Flow

```
1. User opens note
2. Main loads note from storage
3. Main sends state to renderer
4. Renderer applies state (origin='load') ✓
5. TipTap/Collaboration initializes
6. TipTap generates ~769 byte update (origin=undefined) ✗
7. Renderer sends update to main (not filtered!)
8. Main writes to CRDT log ✗
9. Main updates modified timestamp ✗
10. Main updates database cache ✗
11. User sees note as "modified" without editing
```

---

## 7. Key Code Locations

### Renderer

- `TipTapEditor.tsx:120-134` - Y.Doc creation with guid
- `getEditorExtensions.ts:138-141` - Collaboration extension config
- `useNoteSync.ts:108-173` - Update handler (sends to main)
- `useNoteSync.ts:200-260` - Note loading

### Main

- `note-handlers.ts:57-88` - handleLoadNote
- `note-handlers.ts:163-175` - handleApplyUpdate
- `crdt-manager.ts:310-478` - applyUpdate + timestamp update
- `crdt-manager.ts:448-459` - The timestamp update code

---

## 8. Summary of Problems

1. **TipTap generates initialization updates** even when content hasn't changed
2. **These updates have no origin marker** distinguishing them from real edits
3. **Renderer doesn't filter them** (code was removed based on incorrect reasoning)
4. **Main treats them as real edits** → writes to disk, updates timestamp

---

## 9. Console Log Evidence

When opening a note, you would see logs like:

```
[useNoteSync] updateHandler called, origin=undefined, size=769
[useNoteSync] Sending update to main process for note xxx, size: 769 bytes
[CRDT Manager] Applying update to note xxx, size: 769 bytes
```

The `origin=undefined` combined with the timing (immediately after load) indicates this is an initialization update, not a user edit.
