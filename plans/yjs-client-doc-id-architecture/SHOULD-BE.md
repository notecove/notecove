# How Yjs Sync SHOULD Work

This document establishes the correct behavior based on Yjs design principles, which will inform our implementation.

---

## 1. Yjs Core Concepts

### 1.1 ClientID

**What it is**: A random 53-bit integer that uniquely identifies a Y.Doc instance.

**Purpose**: Used internally by Yjs for CRDT conflict resolution. When two clients make conflicting changes to the same position, the clientID determines the winner (higher clientID wins in tie-breaks).

**Key principle**: **Yjs is designed to create a new ClientID for every session.**

Source: [Yjs FAQ](https://docs.yjs.dev/api/faq)

**Why a new clientID per session?**

- Each Y.Doc instance needs a unique clientID
- If two Y.Doc instances share the same clientID and make concurrent changes, **permanent document corruption** can occur
- Users may open multiple browser windows with the same account - each window has its own Y.Doc and needs a unique clientID

**When to retain clientID (rare)**: You CAN overwrite `ydoc.clientID`, but only if you can guarantee no other Y.Doc instance exists with that ID. This is nearly impossible in practice (multiple tabs, multiple devices).

**Recommendation**: Don't try to control clientID. Let Yjs generate random ones. Use the Awareness feature for user identification instead.

### 1.2 Document GUID

**What it is**: An optional string passed to `new Y.Doc({ guid: "..." })`.

**Purpose**: Identifies the document (like a "room name"). Used by sync providers to match documents across clients.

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

Source: [Yjs INTERNALS.md](https://github.com/yjs/yjs/blob/main/INTERNALS.md)

### 1.4 Applying Updates

**What Y.applyUpdate does**:

1. Decodes the update to extract operations
2. For each operation, checks if it's already applied (using state vector)
3. Applies new operations and updates the state vector
4. Fires the `'update'` event with the applied changes

**Key principle**: **Applying the same update twice is safe.** Yjs deduplicates based on `{ clientID, clock }`. If an operation was already applied, it's ignored.

**Key principle**: **Order doesn't matter.** As long as all updates eventually arrive, documents converge to the same state.

Source: [Document Updates | Yjs Docs](https://docs.yjs.dev/api/document-updates)

---

## 2. TipTap/y-prosemirror Behavior

### 2.1 How y-prosemirror Works

The `ySyncPlugin` creates a bidirectional binding between ProseMirror state and Yjs:

- Yjs changes → ProseMirror transactions
- ProseMirror transactions → Yjs updates

### 2.2 Initialization Behavior

**The problem**: When y-prosemirror initializes, it compares the ProseMirror document against an "empty document" to detect initial content. If there's ANY content, it may incorrectly call `_prosemirrorChanged`, generating an update.

**Known issue**: Custom document layouts (content size > 2) can trigger spurious `_prosemirrorChanged` calls even when content hasn't actually changed. This was partially fixed but edge cases remain.

Source: [y-prosemirror PR #13](https://github.com/yjs/y-prosemirror/pull/13/files)

### 2.3 What SHOULD Happen on Load

**Correct behavior**:

1. Load Yjs state into Y.Doc
2. Initialize ProseMirror with the Y.Doc content
3. **No updates should be generated** (content hasn't changed)
4. Only generate updates when the user actually edits

**The fix**: Use `initProseMirrorDoc(type, schema)` to get both `doc` and `mapping`, then pass the mapping to `ySyncPlugin`. This ensures proper initialization without spurious updates.

Source: [y-prosemirror documentation](https://github.com/yjs/y-prosemirror)

---

## 3. Correct Behavior for NoteCove

Based on Yjs design principles, here's what NoteCove SHOULD do:

### 3.1 ClientID Handling

**Should**: Let each Y.Doc instance have its own random clientID (Yjs default).

**Should NOT**: Try to make main and renderer share the same clientID (corruption risk).

**Should NOT**: Use clientID for identifying users or instances (use Awareness or custom metadata instead).

**NoteCove's instanceId is SEPARATE from Yjs clientID**:

- instanceId: Stable per app installation, used for log file naming and vector clocks
- clientID: Random per Y.Doc instance, used internally by Yjs for CRDT resolution

### 3.2 Opening a Note (No Edit)

**Expected behavior**:

1. Main process loads note from storage into Y.Doc
2. Main sends encoded state to renderer via IPC
3. Renderer creates fresh Y.Doc and applies the state
4. TipTap initializes with the loaded content
5. **NO updates written to CRDT log**
6. **NO modified timestamp change**
7. Editor becomes ready for user input

**Why no updates**: The content hasn't changed. Applying the same state twice is a no-op in Yjs. TipTap should recognize the content matches and not generate spurious updates.

### 3.3 Editing a Note

**Expected behavior**:

1. User types in TipTap
2. Y.Doc fires `'update'` event with the change
3. Renderer sends update to main via IPC
4. Main applies update to its Y.Doc
5. Main writes update to CRDT log
6. Main updates modified timestamp
7. Main broadcasts to other windows

### 3.4 Origin Markers

**Purpose**: Distinguish the source of an update to prevent double-processing.

**Current markers**:

- `'load'`: Applied during initial load (ignore in renderer's update handler)
- `'remote'`: Applied from another window (ignore in renderer's update handler)
- `'ipc'`: Applied from renderer via IPC (skip handleUpdate in main to prevent double-write)
- `'reload'`: Applied during ActivitySync reload (broadcast but don't persist)

**Should add**:

- `'init'`: TipTap initialization updates that don't represent real content changes

### 3.5 Main ↔ Renderer Coordination

**Architecture** (this is correct):

- Main has one Y.Doc per note (managed by CRDTManager)
- Renderer has a separate Y.Doc per note (managed by TipTapEditor)
- They have DIFFERENT clientIDs (this is correct and safe)
- Updates flow: Renderer → IPC → Main → Disk → Broadcast

**The issue**: TipTap may generate initialization updates that flow through this pipeline, causing spurious writes and timestamp updates.

**The fix**: Either:

1. Prevent TipTap from generating initialization updates (use proper `initProseMirrorDoc`)
2. OR filter out initialization updates before they cause timestamp updates/disk writes

---

## 4. Summary: Key Principles

1. **New clientID per session is correct** - Don't try to share clientIDs between main and renderer
2. **Applying the same update twice is safe** - Yjs deduplicates automatically
3. **Opening a note should NOT generate updates** - If it does, something is wrong with initialization
4. **Only real user edits should update timestamps** - Initialization, loading, and sync should not
5. **instanceId ≠ clientID** - These serve different purposes and shouldn't be conflated

---

## References

- [Yjs FAQ](https://docs.yjs.dev/api/faq)
- [Yjs Document Updates](https://docs.yjs.dev/api/document-updates)
- [Yjs INTERNALS.md](https://github.com/yjs/yjs/blob/main/INTERNALS.md)
- [y-prosemirror](https://github.com/yjs/y-prosemirror)
- [y-prosemirror PR #13 - Custom document layouts fix](https://github.com/yjs/y-prosemirror/pull/13/files)
- [TipTap Collaboration Extension](https://tiptap.dev/docs/editor/extensions/functionality/collaboration)
