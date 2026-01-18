# Feature Implementation Plan: Search Notes Display Issues

**Overall Progress:** `92%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Answers:**

- [QUESTIONS-1.md](./QUESTIONS-1.md) - Initial clarifications
- [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md) - Plan critique questions

---

## Summary

This plan addresses missing metadata in search results, keyboard shortcut issues, and path display enhancements:

1. **Search results missing metadata** - extend search query to include `folder_id`, `created`, `modified`, `sdId` for both notes AND tasks
2. **Shift+Cmd+F keyboard shortcut** - should focus notes search box (same as Opt+Cmd+F)
3. **Folder path should include SD name** - update folder path display to show "SD Name / Folder / Path"
4. **Note editor needs path display** - add breadcrumb above editor toolbar showing current note's path
5. **Multi-SD search support** - search results show notes/tasks from all SDs with SD name displayed

---

## Tasks

### 1. 🟥 Extend search results to include metadata (folder_id, created, modified, sdId)

**1.1** 🟩 Write failing tests for search results including metadata

- Test: note search results should include folderId, created, modified, sdId
- Test: task search results should include folderId, created, modified, sdId
- Location: `packages/desktop/src/main/database/__tests__/note-repository.test.ts`
- Location: `packages/desktop/src/main/database/__tests__/task-repository.test.ts`
- Update PLAN.md

**1.2** 🟩 Update `UnifiedSearchResult` type in `packages/shared/src/database/schema.ts`

- Add to note variant: `folderId: UUID | null`, `created: number`, `modified: number`, `sdId: string`
- Add to task variant: `folderId: UUID | null`, `created: number`, `modified: number`, `sdId: string`
- Update PLAN.md

**1.3** 🟩 Update `searchNotesExcludingTasks` in `packages/desktop/src/main/database/note-repository.ts`

- Modify SQL query to include `notes.folder_id`, `notes.created`, `notes.modified`, `notes.sd_id` in SELECT (line 363+)
- Update return type and mapping to include these fields (line 377+)
- Update PLAN.md

**1.4** 🟩 Update `searchTasksWithSnippet` in `packages/desktop/src/main/database/task-repository.ts`

- Modify SQL query to include `notes.folder_id`, `notes.created`, `notes.modified`, `notes.sd_id`
- Update return mapping to include these fields
- Update PLAN.md

**1.5** 🟩 Update `searchUnified` in `packages/desktop/src/main/database/database.ts`

- Update mapping for note results to pass through new fields (lines 177-184)
- Task results already pass through from searchTasksWithSnippet
- Update PLAN.md

**1.6** 🟩 Update `performSearch` in `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx`

- For notes: change from hardcoded values to `folderId: result.folderId`, `created: result.created`, `modified: result.modified`, `sdId: result.sdId` (lines 287-298)
- For tasks: same changes (lines 300-325)
- Update PLAN.md

**1.7** 🟩 Update NotesListPanel tests

- Update mock for `searchUnified` in `packages/desktop/src/renderer/src/components/NotesListPanel/__tests__/NotesListPanel.test.tsx`
- Add tests verifying search results display folder path and correct timestamps
- Update PLAN.md

**1.8** 🟩 Run tests to verify search results now include metadata

- Update PLAN.md

---

### 2. 🟩 Add Shift+Cmd+F keyboard shortcut for notes search

**2.1** 🟩 Write failing tests for Shift+Cmd+F keyboard shortcut

- Test: Shift+Cmd+F should focus notes search box
- Test: Opt+Cmd+F should still work (existing functionality)
- Location: `packages/desktop/src/renderer/src/__tests__/App.test.tsx` or create new test file
- Update PLAN.md

**2.2** 🟩 Update keyboard listener in `packages/desktop/src/renderer/src/App.tsx`

- Change Shift+Cmd+F handler (lines 763-770) from toggling SearchPanel to triggering 'menu:find'
- Should call the same logic as Opt+Cmd+F (focus notes search box)
- Update PLAN.md

**2.3** 🟩 Run tests to verify both shortcuts work

- Update PLAN.md

---

### 3. 🟩 Pass SD name to NotesListPanel and update folder path display

**3.1** 🟩 Write failing tests for folder path with SD name

- Test: folder path should start with SD name
- Test: format should be "SD Name / Folder / Path"
- Test: cross-SD search results show correct SD name for each note
- Location: `packages/desktop/src/renderer/src/components/NotesListPanel/__tests__/NotesListPanel.test.tsx`
- Update PLAN.md

**3.2** 🟩 Update App.tsx to fetch and pass SD name

- Add state for active SD name: `const [activeSdName, setActiveSdName] = useState<string | undefined>()`
- Fetch SD details when `activeSdId` changes and set `activeSdName`
- Pass `activeSdName` prop to NotesListPanel
- Update PLAN.md

**3.3** 🟩 Update NotesListPanel to accept SD name prop

- Add `activeSdName?: string` to NotesListPanelProps interface
- Update PLAN.md

**3.4** 🟩 Update folder path building to include SD name

- Modify `getFolderPathForNote` function (line 1542) to accept `sdId` parameter
- When `sdId` doesn't match `activeSdId`, fetch that SD's name and prepend it
- Format: "SD Name / Folder / Subfolder" (or just "SD Name" for root notes)
- Handle edge cases (null folder, missing SD)
- Update PLAN.md

**3.5** 🟩 Update DraggableNoteItem calls to pass sdId

- Pass note's `sdId` to `getFolderPathForNote(note.folderId, note.sdId)`
- Verify the folder path display handles longer paths gracefully
- Update PLAN.md

**3.6** 🟩 Run tests to verify SD name in folder paths

- Update PLAN.md

---

### 4. 🟩 Add path display above note editor toolbar

**4.1** 🟩 Write failing tests for editor path display

- Test: path breadcrumb should be visible when note is selected
- Test: path format should be "SD Name / Folder / Path / Note Title"
- Test: path should update when selecting different notes
- Test: path should handle notes from different SDs
- Location: `packages/desktop/src/renderer/src/components/EditorPanel/__tests__/EditorPanel.test.tsx` or create new test file
- Update PLAN.md

**4.2** 🟩 Design and implement breadcrumb path component

- Create new component `NoteBreadcrumb.tsx` in `packages/desktop/src/renderer/src/components/EditorPanel/`
- Accepts props: `noteId`, `noteTitle`, `folderId`, `sdId`
- Fetches folder hierarchy and SD name
- Displays: "SD Name / Folder / Path / Note Title"
- Styled to match application design (subtle, non-intrusive)
- Update PLAN.md

**4.3** 🟩 Integrate breadcrumb into EditorPanel

- Import NoteBreadcrumb component in `EditorPanel.tsx`
- Add breadcrumb above TipTapEditor component (before line 161)
- Pass necessary props from EditorPanel (will need to add props to EditorPanel interface)
- Update PLAN.md

**4.4** 🟩 Update EditorPanel props to include note metadata

- Add props: `noteTitle?: string`, `noteFolderId?: string | null`, `noteSdId?: string`
- Update App.tsx to pass these props when rendering EditorPanel
- Update PLAN.md

**4.5** 🟩 Run tests to verify path display

- Update PLAN.md

---

### 5. 🟨 Run full CI suite before commit

**5.1** 🟥 Ask user before running CI

- Update PLAN.md

**5.2** 🟥 Run `pnpm format:check` and fix issues

- Update PLAN.md

**5.3** 🟥 Run `pnpm lint` and fix issues

- Update PLAN.md

**5.4** 🟥 Run `pnpm typecheck` and fix issues

- Update PLAN.md

**5.5** 🟥 Run `pnpm test` and fix any failures

- Update PLAN.md

---

### 6. 🟥 Final review and commit

**6.1** 🟥 Review all changes

- Verify search results show folder path with SD name
- Verify search results show correct timestamps
- Verify both Opt+Cmd+F and Shift+Cmd+F work
- Verify folder paths include SD name in notes list (even for cross-SD results)
- Verify path breadcrumb shows above editor
- Update PLAN.md

**6.2** 🟥 Create commit with all changes

- Update PLAN.md

---

## Deferred Items

None

---

## Files to be Modified

### Backend (Database Layer)

- `packages/shared/src/database/schema.ts` - UnifiedSearchResult type
- `packages/desktop/src/main/database/note-repository.ts` - searchNotesExcludingTasks query
- `packages/desktop/src/main/database/task-repository.ts` - searchTasksWithSnippet query
- `packages/desktop/src/main/database/database.ts` - searchUnified mapping

### Frontend (React Components)

- `packages/desktop/src/renderer/src/App.tsx` - Shift+Cmd+F handler, SD name state/prop
- `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx` - performSearch, getFolderPathForNote
- `packages/desktop/src/renderer/src/components/EditorPanel/EditorPanel.tsx` - breadcrumb integration
- `packages/desktop/src/renderer/src/components/EditorPanel/NoteBreadcrumb.tsx` - NEW component

### Tests

- `packages/desktop/src/main/database/__tests__/note-repository.test.ts`
- `packages/desktop/src/main/database/__tests__/task-repository.test.ts`
- `packages/desktop/src/renderer/src/components/NotesListPanel/__tests__/NotesListPanel.test.tsx`
- `packages/desktop/src/renderer/src/components/EditorPanel/__tests__/NoteBreadcrumb.test.tsx` - NEW test file
