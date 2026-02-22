# Phase 3: NOTE-tcs — iOS Task Link Support

**Progress:** `0%`

## Context

Bring task link support to iOS TipTap editor (WKWebView). Desktop already has full support — we're extending it to iOS using the same push-based update pattern used for CRDT updates (`NoteEditorBridge` → `evaluateJavaScript` → `NoteCoveEditor.*`).

## Tasks

### Step 3.1: Add TaskLink extension to iOS editor bundle

- [ ] 🟥 Check if `ios-editor-bundle.js` already includes TaskLink extension
- [ ] 🟥 If not: add TaskLink extension to the iOS editor build
  - May need iOS-specific adapter (like `inter-note-link.ts` has an iOS variant in `packages/shared/src/ios-editor/extensions/`)
  - Create `packages/shared/src/ios-editor/extensions/task-link.ts` if needed
  - Wire task resolution to Swift bridge (like note links use `swiftRequest()`)
- [ ] 🟥 Verify task link chips render in iOS WebView
- [ ] 🟥 Write unit tests for the iOS task link extension

### Step 3.2: iOS bridge — task lookup by ID (TDD)

**RED phase:**

- [ ] 🟥 Write tests for bridge `task.getById(taskId)` operation
  - Returns task data: id, title, slug, stateColor, stateName, isTerminal

**GREEN phase:**

- [ ] 🟥 Add `getById` to `packages/shared/src/ios-bridge/task-operations.ts`
- [ ] 🟥 Define Swift-side handler message type

### Step 3.3: iOS bridge — task search for autocomplete (TDD)

**RED phase:**

- [ ] 🟥 Write tests for bridge `task.search(query)` operation
  - Returns array of matching tasks for autocomplete
  - Matches on title AND slug text

**GREEN phase:**

- [ ] 🟥 Add `search` to `packages/shared/src/ios-bridge/task-operations.ts`
- [ ] 🟥 Define Swift-side handler message type

### Step 3.4: iOS Swift side — handle bridge calls

- [ ] 🟥 Add message handlers in appropriate Swift file for:
  - `task.getById` — query CRDTManager for task, return data
  - `task.search` — search tasks by title/slug, return results
- [ ] 🟥 Integrate with existing `CRDTManager+Tasks.swift` and project state data

### Step 3.5: iOS live task state updates (push pattern)

- [ ] 🟥 Add `NoteCoveEditor.updateTaskLinkState(taskId, stateColor, stateName, isTerminal)` JS API method
- [ ] 🟥 When task state changes (detected by BackgroundSyncService or local update):
  - Check if any open editor contains a link to that task
  - Call `evaluateJavaScript("NoteCoveEditor.updateTaskLinkState(...)")` via NoteEditorBridge
- [ ] 🟥 Task link chip re-renders with new color
- [ ] 🟥 Write tests for the push update flow

### Step 3.6: iOS XCTest for task link bridge

- [ ] 🟥 XCTest: bridge `task.getById` returns correct data
- [ ] 🟥 XCTest: bridge `task.search` returns matching results
- [ ] 🟥 XCTest: task link state push updates reach WebView

### Step 3.7: Update plan docs

- [ ] 🟥 Update PLAN.md and PLAN-PHASE-3.md with progress and deviations
