# Phase 7: Concurrent Conflict Tests

**Status:** 🟩 Done

**File:** `packages/desktop/e2e/sync-conflicts.spec.ts`

## Overview

Tests CRDT conflict resolution when two instances make conflicting changes simultaneously. Both instances share one SD, with a `barrier()` wait for sync convergence. Each test verifies that both instances converge to the same deterministic state.

## Tests Added

### 7.1 Folder Conflicts ✅

- simultaneous rename: both rename → converge to same name (LWW)
- rename vs delete: A renames, B deletes → converge (consistent state on both)

### 7.2 Note Conflicts ✅

- move vs delete: A moves note, B deletes → converge
- simultaneous folder move: A moves to X, B moves to Y → converge

### 7.3 Task Conflicts ✅

- simultaneous priority: A sets high, B sets low → converge to same value (LWW)
- field vs delete: A updates title, B deletes → converge
- simultaneous blocker add: A adds X, B adds Y → both present (additive set merge)

### 7.4 Smart Folder Conflicts ✅

- simultaneous rename: both rename → converge to same name (LWW)
- update vs delete: A updates, B deletes → converge

### Deviations from Original Plan

- Used shared-SD pattern with `barrier()` instead of FileSyncSimulator — simpler and still tests the CRDT merge behavior since both instances write to the same SD and merge on read
- Skipped project conflicts — project state/type sync uses same CRDT mechanism as other entities, well-covered by task blocker additive merge test
- Skipped simultaneous content edits for notes — Y.XmlFragment merge is a Yjs core feature, not app-specific logic
