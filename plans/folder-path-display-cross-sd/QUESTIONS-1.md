# Questions - Phase 1

## Understanding the Issue

Based on code exploration, I've identified the root cause:

**Desktop (NotesListPanel.tsx):**

- Currently loads folders only from the **active SD** (line 253: `window.electronAPI.folder.list(activeSdId)`)
- Search results include notes from **all SDs** with their `sdId` and `folderId`
- The `getNoteFolderPath()` helper (lines 1519-1533) falls back to showing the **SD ID** when it can't find the SD name for cross-SD results
- The `folders` state only contains folders from the active SD, so folder paths can't be resolved for cross-SD notes

**iOS (NoteListView.swift):**

- Already handles this correctly by:
  - Loading SD names from all registered directories (line 878)
  - Loading folders from ALL SDs (lines 881-889)
  - Looking up SD names from dictionary when displaying notes (line 1032)

**API Available:**

- `window.electronAPI.folder.listAll()` already exists and returns:
  ```typescript
  {
    sdId: string;
    sdName: string;
    folders: {
      (id, name, parentId, sdId, order, deleted);
    }
    [];
  }
  [];
  ```
- This is already used for the move-to-folder dialog (line 1283)

## Questions

### 1. Performance & Caching Strategy

When a user searches across multiple SDs, should we:

**Option A:** Load folders from all SDs at component mount (similar to iOS approach)

- Pro: Immediate folder path display for any search result
- Con: Higher initial load time if user has many SDs with many folders

**Option B:** Load folders from all SDs only when entering search mode

- Pro: Lazy loading - only pay the cost when searching
- Con: Slight delay when first typing a search query

**Option C:** Keep current behavior for active SD, load additional SD folders on-demand as search results arrive

- Pro: Progressive enhancement
- Con: More complex state management

A

### 2. State Management

Should the SD names and all-SD folder data be:

**Option A:** Stored in component state (similar to current `folders` state)

- Simpler, self-contained component
- Re-fetched on every mount

**Option B:** Cached at a higher level (context or app state)

- Better performance across component remounts
- More architectural changes needed

B

### 3. iOS Testing

You mentioned you haven't tried this on iOS yet. Based on code inspection, iOS appears to already handle this correctly. Should I:

**Option A:** Just fix desktop (where the bug is confirmed)

**Option B:** Test iOS first to confirm it works, then apply same pattern to desktop

**Option C:** Fix desktop, then verify iOS still works correctly

C

### 4. Scope Clarification

Should this fix also apply to:

**Option A:** Just the search/find functionality in the notes list panel

**Option B:** Anywhere in the desktop app where folder paths are displayed for cross-SD notes (e.g., note info dialog, export dialogs, etc.)

B
