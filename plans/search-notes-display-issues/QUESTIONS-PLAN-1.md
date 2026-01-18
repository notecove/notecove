# Plan Critique Questions

## Analysis of Current Plan

After reviewing the plan as a staff engineer and exploring the codebase, I've identified some questions that need your input:

### 1. Task Search Results

The `performSearch` function in `NotesListPanel.tsx` also processes **task** results (lines 300-325), which have the same issues:

- `folderId: null` (line 305)
- `created: 0, modified: 0` (lines 306-307)
- `sdId: activeSdId ?? ''` (line 304)

**Question**: Should I also fix the metadata for task search results, or only focus on note search results? Task search comes from `taskRepo.searchTasksWithSnippet()`.

I'm assuming **yes, fix both** since they're part of the same search results display, but I want to confirm.

## yes

### 2. SD Name Access in NotesListPanel

To display "SD Name / Folder / Path" in the notes list, `NotesListPanel` needs access to:

- The SD name (currently it only has `activeSdId`)

**Question**: Should I:

- **Option A**: Add `activeSdName` prop to NotesListPanel (requires changes to App.tsx to fetch/pass SD name) - cleaner data flow
- **Option B**: Have NotesListPanel fetch SD info internally using `window.electronAPI.sd.get()` - fewer changes

I'm leaning toward **Option A** as it follows better React patterns (data flows down from parent).

A

---

### 3. Search Results from Multiple SDs

Currently, `searchUnified` searches across all notes/tasks in the database (not filtered by SD). When we return `sdId` in search results, notes from different SDs might appear in the search results.

**Question**: Should search results:

- **Option A**: Show notes from all SDs (and display which SD each belongs to)
- **Option B**: Filter search results to only the active SD

I'm assuming **Option A** is correct since you specifically asked for the SD to be included in the display, which implies cross-SD search results.

A

---

## What I've Confirmed from Codebase Exploration

✓ **Editor structure**: Found that the breadcrumb should go in `EditorPanel.tsx`, above the `EditorToolbar` component
✓ **Test coverage**: Found existing tests with `searchUnified` mocks in `NotesListPanel.test.tsx` - will update these
✓ **Folder path building**: Located `buildFolderPath` function at line 1521 of NotesListPanel.tsx - will extend this to include SD name
