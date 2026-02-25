# Phase 3: NOTE-tcs — iOS Task Link Support

**Progress:** `100%`

## Context

Bring task link support to iOS TipTap editor (WKWebView). Desktop already has full support — we're extending it to iOS using the same push-based update pattern used for CRDT updates (`NoteEditorBridge` → `evaluateJavaScript` → `NoteCoveEditor.*`).

## Implementation Deviations from Original Plan

The original plan assumed Steps 3.2/3.3 would add bridge functions in `ios-bridge/task-operations.ts` (the CRDT bridge layer). In practice, task link data resolution uses the `swiftRequest()` pattern directly from the editor extension — task data comes from the **SQL cache** on the Swift side (DatabaseManager), not from the CRDT bridge. So Steps 3.2/3.3 were partially folded into 3.1 (editor extension) and 3.4 (Swift handler) for **rendering**. The **autocomplete** portion (searching tasks when user types `[[T:`) is implemented in Step 3.3 by extending the existing `link-autocomplete.ts`.

Similarly, Step 3.5 (live updates) was implemented as part of 3.1 — the `updateTaskLinkState()` and `refreshTaskLinkDecorations()` APIs are in the editor extension and wired into the NoteCoveEditor bridge.

## Tasks

### Step 3.1: Add TaskLink extension to iOS editor bundle

- [x] 🟩 Created `packages/shared/src/ios-editor/extensions/task-link.ts`
  - Decoration plugin: parses `[[T:taskId|title]]`, renders chips with slug/state/title
  - Fetches task data via `swiftRequest('getTaskLinkData', { taskId })`
  - Click handler sends `postToSwift('taskLink', { taskId })`
  - Keyboard shortcuts: Backspace/Delete select link, Arrow keys skip over
  - After fetch completes, sends `postToSwift('refreshTaskLinkDecorations')` to trigger re-render
- [x] 🟩 Exported from `extensions/index.ts`
- [x] 🟩 Registered in `editor.ts` extensions array
- [x] 🟩 Added NoteCoveEditor API methods:
  - `updateTaskLinkState(taskId, data)` — push state updates from Swift
  - `markTaskLinkBroken(taskId)` — mark deleted tasks
  - `clearTaskLinkCache()` — cache management
  - `refreshTaskLinkDecorations()` — force decoration re-render
- [x] 🟩 TypeScript typechecks and lints clean

### Step 3.2: iOS bridge — task data lookup (MERGED into 3.1/3.4)

The `swiftRequest('getTaskLinkData', { taskId })` pattern in the editor extension handles task data lookup for rendering existing links.

### Step 3.3: iOS `[[T:` task autocomplete

- [x] 🟩 Extended `link-autocomplete.ts` to detect `[[T:` or `[[t:` prefix → `mode: 'task'`
- [x] 🟩 Added `searchTasksForAutocomplete()` function using `swiftRequest`
- [x] 🟩 Added `searchTasksForAutocomplete` Swift handler in TipTapWebView.swift
  - Queries `DatabaseManager.getAllTasks()`, filters by title/slug
  - Looks up project names for display context
- [x] 🟩 Renders task suggestions in popup (slug monospace, title, project name)
- [x] 🟩 On selection, inserts `[[T:taskId|taskTitle]]`
- [x] 🟩 Added `TaskSuggestionItem` type, exported from index.ts
- [x] 🟩 TypeScript typechecks clean, iOS build passes

### Step 3.4: iOS Swift side — handle bridge calls

- [x] 🟩 Added `getTaskLinkData` message handler in `TipTapWebView.swift`
  - Queries `DatabaseManager.getTask(id:)` for TaskRecord
  - Queries `DatabaseManager.getProjectStates(projectId:)` for state color/name/isTerminal
  - Resolves promise via `NoteCoveEditor.resolveSwiftRequest(requestId, result)`
- [x] 🟩 Added `taskLink` message handler — fires `onTaskLinkClicked?(taskId)`
- [x] 🟩 Added `refreshTaskLinkDecorations` message handler — calls JS refresh
- [x] 🟩 Added `onTaskLinkClicked` callback to TipTapWebView struct
- [x] 🟩 Refactored `userContentController` to extract `handleExtensionAction()` (SwiftLint function_body_length fix)
- [x] 🟩 iOS build passes

### Step 3.5: iOS live task state updates (push pattern)

- [x] 🟩 `NoteCoveEditor.updateTaskLinkState()` JS API is ready
- [x] 🟩 Added `.taskDidUpdate` notification to `SyncMonitor.swift`
- [x] 🟩 `NoteEditorBridge.pushTaskLinkUpdate(taskId:)` — fetches task + state from DB, calls `NoteCoveEditor.updateTaskLinkState()` on WebView
- [x] 🟩 NoteEditorBridge subscribes to both `.taskDidSyncFromOtherInstance` (remote) and `.taskDidUpdate` (local)
- [x] 🟩 `TaskDetailView.notifyAndSync()` now posts `.taskDidUpdate` with taskId for local edits

### Step 3.6: iOS XCTest for task link bridge

- [x] 🟩 XCTest: bridge `getTaskLinkData` returns correct data (5 tests in TaskLinkBridgeTests.swift)
- [x] 🟩 XCTest: `testGetTaskLinkData_terminalState`, `testGetTaskLinkData_taskNotFound`, etc.
- N/A: click callback and WebView push tests require WKWebView in test environment (deferred)

### Step 3.7: Update plan docs

- [x] 🟩 Updated PLAN-PHASE-3.md with progress and deviations
- [x] 🟩 Updated top-level PLAN.md

### Additional fixes found during testing

- [x] 🟩 Added v12 DB migration for missing `description` column on `projects` table
- [x] 🟩 Added debug "Path Reg" tab in DebugUtilitiesView for simulator testing
- [x] 🟩 Task link CSS injected at runtime from `task-link.ts` (Prettier strips CSS from `ios-editor.html`)
- [x] 🟩 Direct DOM click handlers on widget spans for both note links and task links (ProseMirror `handleClick` unreliable on WKWebView widget decorations)
- [x] 🟩 Task link click navigation: `onTaskLinkClicked` wired through NoteEditorView → ContentView, opens TaskDetailView as sheet
- [x] 🟩 `TaskLinkDestination` wrapper struct in ContentView (avoids Swift `Task` / `_Concurrency.Task` naming conflict)
- [x] 🟩 Added `ios-editor.html` to `.prettierignore` (partial mitigation; runtime CSS injection is the real fix)
