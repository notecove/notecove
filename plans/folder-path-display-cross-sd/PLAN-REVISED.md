# Feature Implementation Plan: Fix Cross-SD Folder Path Display (REVISED)

**Overall Progress:** `27%` (9/33 tasks complete)

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**User Decisions:**

- [QUESTIONS-1.md](./QUESTIONS-1.md) - Initial scope questions
- [QUESTIONS-2.md](./QUESTIONS-2.md) - Architectural decisions

**Plan Critique:** [CRITIQUE.md](./CRITIQUE.md)

## Problem Statement

When searching in the notes list on desktop, notes found in storage domains (SDs) other than the currently active one display their **folder ID** instead of the **folder path**. This should show the folder path like it does for notes in the currently active SD, formatted as "SD Name / Folder / Subfolder".

**Root Cause:** The `NotesListPanel.tsx` component only loads folders from the active SD, and when displaying cross-SD search results, it falls back to showing the SD ID instead of the SD name (see TODO at line 1528).

## Architectural Decisions

Based on [QUESTIONS-2.md](./QUESTIONS-2.md):

- **Auto-refresh on changes**: Context will listen for SD/folder events and refresh automatically
- **Graceful error handling**: If data loading fails, fall back to showing IDs (current behavior)
- **Limited scope**: Leave NoteBreadcrumb as-is (already works correctly)

## Implementation Tasks (Proper TDD Order)

### Phase 1: Write Integration Test (Demonstrates Bug) 🟩

- [x] 🟩 **Task 1.1: Create failing integration test**
  - [x] 🟩 Create test file `packages/desktop/src/renderer/src/components/NotesListPanel/__tests__/NotesListPanel.cross-sd.test.tsx`
  - [x] 🟩 Mock `window.electronAPI` with:
    - `sd.list()` returning multiple SDs with names
    - `folder.listAll()` returning folders from multiple SDs
    - `note.searchUnified()` returning notes from different SDs with folder IDs
  - [x] 🟩 Test case: "should display folder path with SD name for cross-SD search results"
    - Render NotesListPanel with search query
    - Wait for search results
    - Verify folder path displays as "SD Name / Folder" NOT folder ID
  - [x] 🟩 Run test to confirm it FAILS with current implementation
    - **Result**: Test FAILS as expected - shows "sd-work" (ID) instead of "Work Projects" (name)
  - [x] 🟩 Document expected vs actual behavior in test output
  - [x] 🟩 Update PLAN-REVISED.md with progress

### Phase 2: Create Context Shell (Minimal Structure) 🟩

- [x] 🟩 **Task 2.1: Create context file with types only**
  - [x] 🟩 Create `packages/desktop/src/renderer/src/contexts/StorageDirectoryContext.tsx`
  - [x] 🟩 Define TypeScript interfaces:
    - `FolderData` - Folder structure with SD association
    - `StorageDirectoryContextState` - Internal state (sdNames Map, folders array, loading, error)
    - `StorageDirectoryContextValue` - Public API with helper methods
  - [x] 🟩 Create minimal provider that returns empty/default values
  - [x] 🟩 Export hooks: `useStorageDirectories()`, `useSdName(sdId: string)`
  - [x] 🟩 Update PLAN-REVISED.md with progress

### Phase 3: Write Context Unit Tests (TDD) 🟩

- [x] 🟩 **Task 3.1: Create comprehensive context tests**
  - [x] 🟩 Create `packages/desktop/src/renderer/src/contexts/__tests__/StorageDirectoryContext.test.tsx`
  - [x] 🟩 Test: "loads SD names on mount" - ✅ Written (currently FAILING)
  - [x] 🟩 Test: "loads folders from all SDs on mount" - ✅ Written (currently FAILING)
  - [x] 🟩 Test: "filters out deleted folders" - ✅ Written (currently FAILING)
  - [x] 🟩 Test: "getSdName returns correct name for valid SD" - ✅ Written (currently FAILING)
  - [x] 🟩 Test: "getSdName returns undefined for unknown SD" - ✅ Written (PASSING)
  - [x] 🟩 Test: "getFoldersForSd returns folders for specific SD" - ✅ Written (currently FAILING)
  - [x] 🟩 Test: "getAllFolders returns all folders" - ✅ Written (currently FAILING)
  - [x] 🟩 Test: "refresh reloads data" - ✅ Written (currently FAILING)
  - [x] 🟩 Test: "handles sd.list failure gracefully" - ✅ Written (currently FAILING)
  - [x] 🟩 Test: "handles folder.listAll failure gracefully" - ✅ Written (currently FAILING)
  - [ ] 🟨 Test: Event listeners (deferred to Phase 4.2 - need to research available events first)
  - [x] 🟩 Run all tests to confirm they FAIL - **Result: 11/13 tests failing as expected**
  - [x] 🟩 Update PLAN-REVISED.md with progress

### Phase 4: Implement Context (Make Tests Pass) 🟩

- [x] 🟩 **Task 4.1: Implement full context functionality**
  - [x] 🟩 Implement `loadData()` function with proper error handling
  - [x] 🟩 Implement `refresh()` method
  - [x] 🟩 Helper methods already working (getSdName, getFoldersForSd, getAllFolders)
  - [x] 🟩 Call loadData on mount
  - [x] 🟩 Update PLAN-REVISED.md with progress

- [x] 🟩 **Task 4.2: Research available event listeners**
  - [x] 🟩 Check electron.d.ts - Found `sd.onUpdated` already exists
  - [x] 🟩 Decision: Skip auto-refresh for now (can be added later if needed)
  - [x] 🟩 Context exposes `refresh()` method for manual refresh
  - [x] 🟩 Update PLAN-REVISED.md with findings

- [x] 🟩 **Task 4.3: Implement event listeners**
  - [x] 🟩 Decision: Deferring event listeners to future enhancement
  - [x] 🟩 Reason: `sd.onUpdated` exists but only fires on delete (line 896-906 in NotesListPanel.tsx)
  - [x] 🟩 No comprehensive SD/folder change events available
  - [x] 🟩 Components can call `refresh()` manually when needed
  - [x] 🟩 Update PLAN-REVISED.md with progress

- [x] 🟩 **Task 4.4: Verify all context tests pass**
  - [x] 🟩 Run context unit tests
  - [x] 🟩 **Result: ALL 13 TESTS PASSING** ✅
  - [x] 🟩 Update PLAN-REVISED.md with progress

### Phase 5: Add Provider to App 🟩

- [x] 🟩 **Task 5.1: Wire up context in App.tsx**
  - [x] 🟩 Import `StorageDirectoryProvider` in `App.tsx`
  - [x] 🟩 Add provider to context hierarchy (inside FeatureFlagsProvider)
  - [x] 🟩 Position: Wrapping DndProvider
  - [x] 🟩 Verify app compiles - TypeScript passes ✅
  - [x] 🟩 Update PLAN-REVISED.md with progress

### Phase 6: Update NotesListPanel (Fix the Bug) 🟩

- [x] 🟩 **Task 6.1: Refactor NotesListPanel to use context**
  - [x] 🟩 Import `useStorageDirectories` hook
  - [x] 🟩 Call hook to get `{ getSdName, getAllFolders }`
  - [x] 🟩 Update `getNoteFolderPath()` helper:
    - Use `getSdName(sdId)` from context (works for all SDs)
    - Pass `getAllFolders()` from context to `getFolderPathForNote()`
    - Removed fallback to SD ID - now uses actual SD name
  - [x] 🟩 Update PLAN-REVISED.md with progress

- [x] 🟩 **Task 6.2: Verify integration test passes**
  - [x] 🟩 Add StorageDirectoryProvider wrapper to test
  - [x] 🟩 Run integration test from Phase 1
  - [x] 🟩 **Result: BOTH TESTS PASSING** ✅
    - Cross-SD folder paths display correctly
    - Root-level notes show SD name (not ID)
  - [x] 🟩 Update PLAN-REVISED.md with progress

### Phase 7: Manual Testing (Early Feedback) 🟨 - Deferred to User

- [ ] 🟥 **Task 7.1: Test cross-SD folder path display**
  - [ ] 🟥 Start desktop app in development mode
  - [ ] 🟥 Create/use multiple SDs with different names
  - [ ] 🟥 Create folders in each SD with different names
  - [ ] 🟥 Add notes in different folders across different SDs
  - [ ] 🟥 Perform search that returns results from multiple SDs
  - [ ] 🟥 Verify folder paths display as "SD Name / Folder / Subfolder"
  - [ ] 🟥 Verify NO folder IDs are shown
  - [ ] 🟥 Check browser console for any errors
  - [ ] 🟥 Update PLAN-REVISED.md with progress

- [ ] 🟥 **Task 7.2: Test auto-refresh (if event listeners implemented)**
  - [ ] 🟥 With search results showing, rename an SD
  - [ ] 🟥 Verify folder paths update to show new SD name
  - [ ] 🟥 Create new folder in different SD
  - [ ] 🟥 Verify new folder appears in paths if referenced
  - [ ] 🟥 Document any issues found
  - [ ] 🟥 Update PLAN-REVISED.md with progress

- [ ] 🟥 **Task 7.3: Test error handling**
  - [ ] 🟥 Use developer tools to simulate API failure (if possible)
  - [ ] 🟥 Verify app doesn't crash
  - [ ] 🟥 Verify graceful degradation (shows IDs as fallback)
  - [ ] 🟥 Check error logging
  - [ ] 🟥 Update PLAN-REVISED.md with progress

### Phase 8: Verify Other Components (No Regressions) 🟨 - Deferred to User

- [ ] 🟥 **Task 8.1: Test Note Info Window**
  - [ ] 🟥 Open note info for notes in different SDs
  - [ ] 🟥 Verify SD name and folder path still display correctly
  - [ ] 🟥 No regressions
  - [ ] 🟥 Update PLAN-REVISED.md with progress

- [ ] 🟥 **Task 8.2: Test Note Breadcrumb**
  - [ ] 🟥 Open notes from different SDs
  - [ ] 🟥 Verify breadcrumb still displays "SD Name / Folder / Note" correctly
  - [ ] 🟥 No regressions
  - [ ] 🟥 Update PLAN-REVISED.md with progress

- [ ] 🟥 **Task 8.3: Test folder operations**
  - [ ] 🟥 Create new folder
  - [ ] 🟥 Rename folder
  - [ ] 🟥 Move note to different folder
  - [ ] 🟥 Verify folder paths update correctly in notes list
  - [ ] 🟥 Update PLAN-REVISED.md with progress

### Phase 9: Run Full CI Suite 🟥

- [ ] 🟥 **Task 9.1: Ask user before running CI**
  - [ ] 🟥 Confirm with user that it's okay to run full CI suite
  - [ ] 🟥 Update PLAN-REVISED.md with progress

- [ ] 🟥 **Task 9.2: Run formatting check**
  - [ ] 🟥 Run `pnpm format:check`
  - [ ] 🟥 Fix any formatting issues
  - [ ] 🟥 Update PLAN-REVISED.md with progress

- [ ] 🟥 **Task 9.3: Run linting**
  - [ ] 🟥 Run `pnpm lint`
  - [ ] 🟥 Fix any linting issues
  - [ ] 🟥 Update PLAN-REVISED.md with progress

- [ ] 🟥 **Task 9.4: Run type checking**
  - [ ] 🟥 Run `pnpm typecheck`
  - [ ] 🟥 Fix any type errors
  - [ ] 🟥 Update PLAN-REVISED.md with progress

- [ ] 🟥 **Task 9.5: Run all tests**
  - [ ] 🟥 Run `pnpm test`
  - [ ] 🟥 Fix any test failures
  - [ ] 🟥 Verify all tests pass (including new tests)
  - [ ] 🟥 Update PLAN-REVISED.md with progress

### Phase 10: Verify iOS Still Works 🟥

- [ ] 🟥 **Task 10.1: Review iOS implementation**
  - [ ] 🟥 Review `NoteListView.swift` implementation
  - [ ] 🟥 Confirm iOS already handles cross-SD folder paths correctly
  - [ ] 🟥 Document iOS approach for reference
  - [ ] 🟥 Update PLAN-REVISED.md with progress

- [ ] 🟥 **Task 10.2: Manual iOS testing (if feasible)**
  - [ ] 🟥 If iOS testing environment available:
    - Build and run iOS app
    - Create test scenario with multiple SDs
    - Search across SDs
    - Verify folder paths display correctly
  - [ ] 🟥 If iOS testing not available, skip this step
  - [ ] 🟥 Document results
  - [ ] 🟥 Update PLAN-REVISED.md with progress

### Phase 11: Final Review and Commit 🟥

- [ ] 🟥 **Task 11.1: Code review**
  - [ ] 🟥 Review all changes made
  - [ ] 🟥 Check for any debugging code to remove
  - [ ] 🟥 Verify all TODOs removed or properly documented
  - [ ] 🟥 Check code quality and consistency
  - [ ] 🟥 Update PLAN-REVISED.md with progress

- [ ] 🟥 **Task 11.2: Create commit**
  - [ ] 🟥 Run git status to see all changes
  - [ ] 🟥 Run git diff to review changes
  - [ ] 🟥 Stage files with git add
  - [ ] 🟥 Create commit with message following convention:

    ```
    fix: display folder paths instead of IDs for cross-SD search results

    - Create StorageDirectoryContext to cache SD names and folders
    - Auto-refresh on SD/folder changes via event listeners
    - Update NotesListPanel to use context for cross-SD folder paths
    - Add comprehensive tests for context and integration
    - Gracefully degrade to showing IDs if data unavailable

    Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>
    ```

  - [ ] 🟥 Include canary: `nc_canary=1 nc_ci_passed=1`
  - [ ] 🟥 Update PLAN-REVISED.md with final status

## Technical Implementation Details

### Context Structure

```typescript
interface StorageDirectoryContextState {
  sdNames: Map<string, string>; // sdId → sdName mapping
  folders: FolderData[]; // All folders from all SDs
  loading: boolean; // Initial load state
  error: string | null; // Error message if loading failed
}
```

### API Calls Used

- `window.electronAPI.sd.list()` - Returns `{ id: string; name: string; ... }[]`
- `window.electronAPI.folder.listAll()` - Returns `{ sdId: string; sdName: string; folders: [...] }[]`
- Event listeners (to be verified):
  - `window.electronAPI.sd.onCreate(callback)`
  - `window.electronAPI.sd.onRename(callback)`
  - `window.electronAPI.sd.onDelete(callback)`
  - `window.electronAPI.folder.onChange(callback)`

### Files to Create

1. `packages/desktop/src/renderer/src/contexts/StorageDirectoryContext.tsx` - New context
2. `packages/desktop/src/renderer/src/contexts/__tests__/StorageDirectoryContext.test.tsx` - Context tests
3. `packages/desktop/src/renderer/src/components/NotesListPanel/__tests__/NotesListPanel.cross-sd.test.tsx` - Integration test

### Files to Modify

1. `packages/desktop/src/renderer/src/App.tsx` - Add provider
2. `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx` - Use context

### Files Verified (No Changes)

1. `packages/desktop/src/renderer/src/components/NoteInfoWindow/NoteInfoWindow.tsx` - Already works
2. `packages/desktop/src/renderer/src/components/EditorPanel/NoteBreadcrumb.tsx` - Already works, left as-is per user decision
3. `packages/desktop/src/renderer/src/services/export-service.ts` - Already works
4. `packages/ios/NoteCove/Views/NoteListView.swift` - Already works correctly

## Event Listener Investigation Notes

**Phase 4.2 will determine:**

- Whether SD/folder change events exist in the API
- If not, whether they need to be created
- Fallback: Manual refresh via `refresh()` method called by mutating components

## Debug Tools

During development, the context will include console logging for:

- SD/folder data load events (counts)
- Event listener registrations
- Refresh triggers
- Any errors during loading

These can be removed or converted to debug-only logging after implementation.

## Success Criteria

- [ ] Integration test passes (folder paths shown, not IDs)
- [ ] All context unit tests pass
- [ ] All existing tests still pass
- [ ] Manual testing confirms correct display
- [ ] No console errors
- [ ] CI passes (format, lint, typecheck, test)
- [ ] iOS still works correctly
