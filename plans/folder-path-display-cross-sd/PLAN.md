# Feature Implementation Plan: Fix Cross-SD Folder Path Display

**Overall Progress:** `0%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**User Decisions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Problem Statement

When searching in the notes list on desktop, notes found in storage domains (SDs) other than the currently active one display their **folder ID** instead of the **folder path**. This should show the folder path like it does for notes in the currently active SD, formatted as "SD Name / Folder / Subfolder".

**Root Cause:** The `NotesListPanel.tsx` component only loads folders from the active SD, and when displaying cross-SD search results, it falls back to showing the SD ID instead of the SD name (see TODO at line 1528).

**User Decisions:**

- Load folders from all SDs at initialization (cached approach)
- Use context/app-level state for caching (not component state)
- Fix desktop first, then verify iOS still works
- Fix all locations in desktop app (though most already work correctly)

## Implementation Tasks

### Phase 1: Create Storage Directory Context 🟥

- [ ] 🟥 **Task 1.1: Create StorageDirectoryContext**
  - [ ] 🟥 Create `packages/desktop/src/renderer/src/contexts/StorageDirectoryContext.tsx`
  - [ ] 🟥 Define context state interface with:
    - Map of SD ID → SD name
    - Array of all folders from all SDs with their SD IDs
    - Loading state
    - Error state
  - [ ] 🟥 Define context value interface with:
    - State fields
    - `getSdName(sdId: string): string | undefined` helper
    - `getFoldersForSd(sdId: string)` helper
    - `getAllFolders()` helper
    - `refresh()` method to reload data
  - [ ] 🟥 Implement provider component that:
    - Loads all SD names via `window.electronAPI.sd.list()`
    - Loads all folders via `window.electronAPI.folder.listAll()`
    - Filters out deleted folders
    - Stores data in state
    - Handles loading and error states
  - [ ] 🟥 Export custom hooks: `useStorageDirectories()`, `useSdName(sdId)`, `useFolders()`
  - [ ] 🟥 Update PLAN.md with progress

- [ ] 🟥 **Task 1.2: Add StorageDirectoryProvider to App**
  - [ ] 🟥 Import `StorageDirectoryProvider` in `App.tsx`
  - [ ] 🟥 Add provider to context hierarchy (near FeatureFlagsProvider)
  - [ ] 🟥 Update PLAN.md with progress

### Phase 2: Update NotesListPanel 🟥

- [ ] 🟥 **Task 2.1: Write failing test for cross-SD folder path display**
  - [ ] 🟥 Create test file `packages/desktop/src/renderer/src/components/NotesListPanel/__tests__/NotesListPanel.cross-sd.test.tsx`
  - [ ] 🟥 Test setup: Mock search results with notes from different SDs
  - [ ] 🟥 Test case: Verify folder paths show "SD Name / Folder" instead of folder IDs
  - [ ] 🟥 Run test to confirm it fails with current implementation
  - [ ] 🟥 Update PLAN.md with progress

- [ ] 🟥 **Task 2.2: Update NotesListPanel to use context**
  - [ ] 🟥 Import and use `useStorageDirectories()` hook
  - [ ] 🟥 Update `getNoteFolderPath()` helper function (lines 1519-1533) to:
    - Use `getSdName(sdId)` from context instead of falling back to `sdId`
    - Pass all folders from context to `getFolderPathForNote()`
  - [ ] 🟥 Remove the TODO comment about fetching SD names (line 1528)
  - [ ] 🟥 Update PLAN.md with progress

- [ ] 🟥 **Task 2.3: Verify test passes**
  - [ ] 🟥 Run the cross-SD test to confirm it passes
  - [ ] 🟥 Update PLAN.md with progress

### Phase 3: Write Tests for StorageDirectoryContext 🟥

- [ ] 🟥 **Task 3.1: Write unit tests for context**
  - [ ] 🟥 Create `packages/desktop/src/renderer/src/contexts/__tests__/StorageDirectoryContext.test.tsx`
  - [ ] 🟥 Test: Provider loads SD names on mount
  - [ ] 🟥 Test: Provider loads folders from all SDs on mount
  - [ ] 🟥 Test: Provider filters out deleted folders
  - [ ] 🟥 Test: `getSdName()` returns correct name for valid SD ID
  - [ ] 🟥 Test: `getSdName()` returns undefined for invalid SD ID
  - [ ] 🟥 Test: `getFoldersForSd()` returns folders for specific SD
  - [ ] 🟥 Test: `getAllFolders()` returns all folders
  - [ ] 🟥 Test: `refresh()` reloads data
  - [ ] 🟥 Test: Error handling when API calls fail
  - [ ] 🟥 Run tests to confirm they pass
  - [ ] 🟥 Update PLAN.md with progress

### Phase 4: Verify Other Components Still Work 🟥

- [ ] 🟥 **Task 4.1: Audit other folder path display locations**
  - [ ] 🟥 Review Note Info Window (`NoteInfoWindow.tsx`) - already works correctly
  - [ ] 🟥 Review Note Breadcrumb (`NoteBreadcrumb.tsx`) - already works correctly
  - [ ] 🟥 Review Export Service (`export-service.ts`) - already works correctly
  - [ ] 🟥 Verify no regressions in these components
  - [ ] 🟥 Update PLAN.md with progress

- [ ] 🟥 **Task 4.2: Consider using context in other components (optional enhancement)**
  - [ ] 🟥 Evaluate if Note Breadcrumb could benefit from using the context
  - [ ] 🟥 If beneficial, refactor to use context instead of direct API calls
  - [ ] 🟥 Update PLAN.md with progress

### Phase 5: Run Full CI Suite 🟥

- [ ] 🟥 **Task 5.1: Ask user before running CI**
  - [ ] 🟥 Confirm with user that it's okay to run CI tests
  - [ ] 🟥 Update PLAN.md with progress

- [ ] 🟥 **Task 5.2: Run CI checks**
  - [ ] 🟥 Run `pnpm format:check` and fix any issues
  - [ ] 🟥 Run `pnpm lint` and fix any issues
  - [ ] 🟥 Run `pnpm typecheck` and fix any issues
  - [ ] 🟥 Run `pnpm test` and fix any failures
  - [ ] 🟥 Update PLAN.md with progress

### Phase 6: Test on Desktop 🟥

- [ ] 🟥 **Task 6.1: Manual testing on desktop**
  - [ ] 🟥 Create test scenario with multiple SDs and folders
  - [ ] 🟥 Add notes in different folders across different SDs
  - [ ] 🟥 Perform search that returns results from multiple SDs
  - [ ] 🟥 Verify folder paths display as "SD Name / Folder / Subfolder"
  - [ ] 🟥 Verify no folder IDs are shown
  - [ ] 🟥 Update PLAN.md with progress

### Phase 7: Verify iOS Still Works 🟥

- [ ] 🟥 **Task 7.1: Review iOS implementation**
  - [ ] 🟥 Review `NoteListView.swift` implementation (lines 867-896, 1030-1038)
  - [ ] 🟥 Confirm iOS already handles cross-SD folder paths correctly
  - [ ] 🟥 Document iOS approach in plan notes
  - [ ] 🟥 Update PLAN.md with progress

- [ ] 🟥 **Task 7.2: Manual testing on iOS (if available)**
  - [ ] 🟥 If iOS testing is available, create same test scenario
  - [ ] 🟥 Verify folder paths still display correctly
  - [ ] 🟥 Document results
  - [ ] 🟥 Update PLAN.md with progress

### Phase 8: Update Documentation (if applicable) 🟥

- [ ] 🟥 **Task 8.1: Check if website update needed**
  - [ ] 🟥 This is a bug fix, not a new feature
  - [ ] 🟥 No website documentation update needed
  - [ ] 🟥 Update PLAN.md with final status

### Phase 9: Commit and Review 🟥

- [ ] 🟥 **Task 9.1: Create commit**
  - [ ] 🟥 Review all changes
  - [ ] 🟥 Create commit with message: "fix: display folder paths instead of IDs for cross-SD search results"
  - [ ] 🟥 Update PLAN.md with final status

## Technical Details

### Context Structure

```typescript
interface SDFolderCache {
  sdNames: Map<string, string>; // sdId → sdName
  folders: Array<{
    id: string;
    name: string;
    parentId: string | null;
    sdId: string;
    order: number;
    deleted: boolean;
  }>;
  loading: boolean;
  error: string | null;
}
```

### API Calls Used

- `window.electronAPI.sd.list()` - Returns list of SDs with id and name
- `window.electronAPI.folder.listAll()` - Returns folders from all SDs grouped by SD with sdName

### Files Modified

1. `packages/desktop/src/renderer/src/contexts/StorageDirectoryContext.tsx` (new)
2. `packages/desktop/src/renderer/src/App.tsx` (add provider)
3. `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx` (use context)
4. Test files (new)

### Files Verified (No Changes Needed)

1. `packages/desktop/src/renderer/src/components/NoteInfoWindow/NoteInfoWindow.tsx` - Already works
2. `packages/desktop/src/renderer/src/components/EditorPanel/NoteBreadcrumb.tsx` - Already works
3. `packages/desktop/src/renderer/src/services/export-service.ts` - Already works
4. `packages/ios/NoteCove/Views/NoteListView.swift` - Already works correctly

## Notes

- iOS already implements this pattern correctly by loading folders from all SDs and looking up SD names
- The desktop implementation will mirror the iOS approach but use React context instead of Swift state
- This fix will also improve performance by avoiding redundant API calls for SD/folder data
- The context can be reused by other components that need cross-SD folder path display
