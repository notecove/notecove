# Phase 7: Concurrent Conflict Tests

**Status:** 🟥 To Do

**File:** `packages/desktop/e2e/sync-conflicts.spec.ts`

## Overview

Tests for concurrent modifications using FileSyncSimulator to control sync timing. These test what happens when both instances modify the same entity before syncing. CRDT merge semantics should produce a deterministic, non-lossy result.

## Test Groups

### 7.1 Folder Conflicts

```
describe('folder concurrent conflicts')
  - simultaneous rename: A renames to "Alpha", B renames to "Beta" → both sync → consistent name on both (LWW)
  - rename vs delete: A renames folder, B deletes same folder → sync → deleted wins (or renamed and deleted)
  - simultaneous reorder: A moves folder to position 1, B moves same to position 3 → sync → consistent order on both
  - simultaneous reparent: A moves folder under X, B moves same under Y → sync → consistent parent on both
```

### 7.2 Note Conflicts

```
describe('note concurrent conflicts')
  - simultaneous title/content edits: A edits title to "Alpha", B edits to "Beta" → sync → merged content (Y.XmlFragment merge)
  - move vs delete: A moves note to folder X, B deletes note → sync → consistent state
  - simultaneous pin: A pins, B unpins same note → sync → consistent pin state (LWW)
  - simultaneous folder move: A moves to folder X, B moves to folder Y → sync → consistent folder (LWW)
```

### 7.3 Task Conflicts

```
describe('task concurrent conflicts')
  - simultaneous title update: A sets "Alpha", B sets "Beta" → sync → consistent (LWW)
  - simultaneous state change: A sets "In Progress", B sets "Done" → sync → consistent state (LWW)
  - simultaneous priority: A sets High, B sets Low → sync → consistent (LWW)
  - field vs delete: A updates title, B deletes task → sync → deleted wins
  - simultaneous blocker add: A adds blocker X, B adds blocker Y → sync → both blockers present (set merge)
```

### 7.4 Smart Folder Conflicts

```
describe('smart folder concurrent conflicts')
  - simultaneous rename: A renames "Alpha", B renames "Beta" → sync → consistent (LWW)
  - simultaneous filter update: A changes filter, B changes filter → sync → consistent (LWW)
  - update vs delete: A updates name, B deletes → sync → deleted wins
```

### 7.5 Project Conflicts

```
describe('project concurrent conflicts')
  - simultaneous rename: A renames "Alpha", B renames "Beta" → sync → consistent (LWW)
  - simultaneous state add: A adds state X, B adds state Y → sync → both states present (set merge)
  - simultaneous state update: A changes state color, B changes state name → sync → both changes present (different fields)
  - same field conflict: A changes state color to red, B changes same state color to blue → sync → consistent (LWW)
```

## Test Pattern

Each test follows this structure:

```
1. Setup: Create entity on instance A, wait for sync to B
2. Pause sync: Use FileSyncSimulator to pause file propagation
3. Mutate on A: Make change on instance A
4. Mutate on B: Make conflicting change on instance B
5. Resume sync: Let FileSyncSimulator propagate files
6. Verify convergence: Both A and B show the same state
7. Verify UI: Both instances' UIs reflect the converged state
```

## Key Verification

- After conflict resolution, **both instances must converge to the same state**
- The specific winner (A or B) depends on CRDT semantics (typically LWW = last-writer-wins based on timestamp)
- Set-like structures (blockers, states, types) should merge additively
- UI on both instances must reflect the converged state without requiring reload
