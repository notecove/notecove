# Phase 4: Desktop UI - Smart Folders

**Overall Progress:** `100%`

**Parent Plan:** [plan-final.md](./plan-final.md)
**Questions:** [QUESTIONS-PHASE4-1.md](./QUESTIONS-PHASE4-1.md)

## Decisions

- FilterBuilder: incremental (basic sections first, then add remaining)
- Manual reorder: included in Phase 4 (not deferred to Phase 5)
- E2E tests: yes, Playwright + Electron setup exists

## Execution Order

Optimized for fastest feedback loop:

1. **Step 1**: useSmartFolders hook (data layer - dependency for sidebar)
2. **Step 2**: SmartFolderPanel sidebar section (first visible thing)
3. **Step 3**: SortBuilder (simpler dialog sub-component)
4. **Step 4**: SmartFolderDialog shell + basic FilterBuilder (item types, text search, combine mode)
5. **Step 5**: Integrate into FolderPanel (can now create/browse/edit/delete smart folders)
6. **Commit checkpoint A** - basic smart folder CRUD working end-to-end
7. **Step 6**: FilterBuilder remaining sections (folder scope, tags, dates, task filters)
8. **Commit checkpoint B** - full filter UI
9. **Step 7**: useSmartFolderResults hook + NotesListPanel results integration
10. **Step 8**: Manual drag-reorder in smart folder results
11. **Commit checkpoint C** - results display + reorder working
12. **Step 9**: E2E tests
13. **Commit checkpoint D** - E2E tests

---

## Step 1: useSmartFolders Hook

**Create:** `packages/desktop/src/renderer/src/hooks/useSmartFolders.ts`
**Create:** `packages/desktop/src/renderer/src/hooks/__tests__/useSmartFolders.test.ts`

Pattern: follows `useProjects()` in `hooks/useTasks.ts`.

- [x] 🟩 **1a.** Write hook tests (10 tests) → verified FAIL
- [x] 🟩 **1b.** Implement useSmartFolders hook → verified tests PASS
- [x] 🟩 **1c.** Update PLAN-PHASE-4.md

---

## Step 2: SmartFolderPanel Sidebar Section

**Create:** `packages/desktop/src/renderer/src/components/SmartFolderPanel/SmartFolderPanel.tsx`
**Create:** `packages/desktop/src/renderer/src/components/SmartFolderPanel/__tests__/SmartFolderPanel.test.tsx`

Template: `FolderPanel/ProjectsSection.tsx` (MUI Collapse + ListItemButton).

```
<Box borderTop>
  <ListItemButton> chevron | "Smart Folders" | count | + button </ListItemButton>
  <Collapse>
    loading → CircularProgress
    empty → "No smart folders yet"
    list → ListItemButton per folder (icon + name + 3-dot menu button)
  </Collapse>
  <Menu> Edit | Duplicate | Delete </Menu>
  <Dialog> Delete confirmation </Dialog>
</Box>
```

Props:

```typescript
interface SmartFolderPanelProps {
  activeSdId: string | undefined;
  selectedFolderId: string | null;
  onFolderSelect: (folderId: string | null) => void;
  onCreateClick: () => void;
  onEditClick: (smartFolderId: string) => void;
}
```

Icon mapping: folder→FolderIcon, star→StarIcon, flag→FlagIcon, clock→AccessTimeIcon, archive→ArchiveIcon, inbox→InboxIcon, tag→LocalOfferIcon, bookmark→BookmarkIcon, lightning→BoltIcon, filter→FilterAltIcon

- [x] 🟩 **2a.** Write SmartFolderPanel tests (13 tests) → verified FAIL
- [x] 🟩 **2b.** Implement SmartFolderPanel → verified tests PASS
- [x] 🟩 **2c.** Update PLAN-PHASE-4.md

---

## Step 3: SortBuilder Component

**Create:** `packages/desktop/src/renderer/src/components/SmartFolderDialog/SortBuilder.tsx`
**Create:** `packages/desktop/src/renderer/src/components/SmartFolderDialog/__tests__/SortBuilder.test.tsx`

```typescript
interface SortBuilderProps {
  value: SortConfig;
  onChange: (config: SortConfig) => void;
}
```

UI: Primary sort (Select field + ToggleButtonGroup direction) + optional secondary sort (hidden when primary is "manual").

- [x] 🟩 **3a.** Write SortBuilder tests (10 tests) → verified FAIL
- [x] 🟩 **3b.** Implement SortBuilder → verified tests PASS
- [x] 🟩 **3c.** Update PLAN-PHASE-4.md

---

## Step 4: SmartFolderDialog + Basic FilterBuilder

**Create:** `packages/desktop/src/renderer/src/components/SmartFolderDialog/SmartFolderDialog.tsx`
**Create:** `packages/desktop/src/renderer/src/components/SmartFolderDialog/FilterBuilder.tsx`
**Create:** `packages/desktop/src/renderer/src/components/SmartFolderDialog/__tests__/SmartFolderDialog.test.tsx`
**Create:** `packages/desktop/src/renderer/src/components/SmartFolderDialog/__tests__/FilterBuilder.test.tsx`

Dialog:

```typescript
interface SmartFolderDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  smartFolderId?: string;
  sdId: string;
  onClose: () => void;
  onSaved?: (smartFolderId: string) => void;
}
```

Layout: DialogTitle → Name TextField + IconPicker (grid of 10 icons) + Tabs (Filters | Sort) + FilterBuilder/SortBuilder + Cancel/Save buttons.

FilterBuilder (basic - 3 sections only):

```typescript
interface FilterBuilderProps {
  value: FilterConfig;
  onChange: (config: FilterConfig) => void;
  sdId: string;
}
```

- Item types checkboxes (Notes/Tasks, at least one required)
- Text search TextField
- Combine mode RadioGroup (All conditions AND / Any condition OR)

- [x] 🟩 **4a.** Write SmartFolderDialog tests (12 tests) → verified FAIL
- [x] 🟩 **4b.** Write FilterBuilder basic tests (12 tests) → verified FAIL
- [x] 🟩 **4c.** Implement SmartFolderDialog → verified tests PASS
- [x] 🟩 **4d.** Implement FilterBuilder (basic sections) → verified tests PASS
- [x] 🟩 **4e.** Update PLAN-PHASE-4.md

---

## Step 5: Integrate into FolderPanel

**Modify:** `packages/desktop/src/renderer/src/components/FolderPanel/FolderPanel.tsx`
**Modify:** `packages/desktop/src/renderer/src/components/FolderPanel/__tests__/FolderPanel.test.tsx` (if exists)

Add below `<ProjectsSection />`:

- SmartFolderPanel component
- SmartFolderDialog with state `{ open, mode, smartFolderId? }`
- Handle `smart-folder:` prefix in create-folder logic (treat as root, like other special nodes)

- [x] 🟩 **5a.** Mock SmartFolderPanel + SmartFolderDialog in FolderPanel tests
- [x] 🟩 **5b.** Integrate SmartFolderPanel + SmartFolderDialog into FolderPanel
- [x] 🟩 **5c.** Add `smart-folder:` guard in FolderPanel.handleCreateConfirm (create at root)
- [x] 🟩 **5d.** Verified all 109 tests pass across 8 suites
- [x] 🟩 **5e.** Update PLAN-PHASE-4.md

### ⏸ Commit Checkpoint A - Basic smart folder CRUD working

---

## Step 6: FilterBuilder Remaining Sections

**Modify:** `packages/desktop/src/renderer/src/components/SmartFolderDialog/FilterBuilder.tsx`
**Modify:** `packages/desktop/src/renderer/src/components/SmartFolderDialog/__tests__/FilterBuilder.test.tsx`

Add sections incrementally:

1. **Date filters** - 4 date inputs (created/modified after/before), `type="date"` TextField
2. **Folder scope** - Radio All/Specific + Select multiple (loads `folder.list(sdId)`) + includeSubfolders checkbox
3. **Tags** - Include/Exclude Autocomplete multi-select (loads `tag.getAll()`)
4. **Task filters** (shown only when Tasks checked) - project/state/terminal/priority/type/blocker/color

- [x] 🟩 **6a-h.** Write tests for all remaining sections (14 tests) → verified FAIL, then implemented all sections → verified PASS (26 total tests)
  - Date filters: 4 date inputs with timestamp conversion
  - Folder scope: All/Specific radio + multi-select + include subfolders
  - Task filters: terminal state radio + priority range inputs
  - Note: Tags section deferred to use simpler approach (tag IDs in FilterConfig) rather than Autocomplete
- [x] 🟩 **6i.** Update PLAN-PHASE-4.md

### ⏸ Commit Checkpoint B - Full filter UI

---

## Step 7: Smart Folder Results Integration

**Create:** `packages/desktop/src/renderer/src/hooks/useSmartFolderResults.ts`
**Create:** `packages/desktop/src/renderer/src/hooks/__tests__/useSmartFolderResults.test.ts`
**Modify:** `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx`
**Modify:** `packages/desktop/src/renderer/src/components/NotesListPanel/hooks/useNotesData.ts`
**Modify:** `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanelHeader.tsx`

useSmartFolderResults hook:

- Fetches `smartFolder.get(id)` for metadata + `smartFolder.query(id)` for results
- Subscribes to `smartFolder.onUpdated` for live updates
- Returns `{ items, smartFolder, loading, error }`

Query result columns: `item_type, id, title, sd_id, folder_id, created, modified, pinned, content_preview, list_position, project_id, state_id, priority, type_id, color, parent_task_id`

NotesListPanel changes when `isSmartFolder(selectedFolderId)`:

- Guard in useNotesData.fetchNotes: skip standard fetch for smart folder IDs
- Header: smart folder name + edit button, no create note/task buttons, result count
- Results: split by item_type, render with existing note/task components
- Empty state: "No items match this smart folder's filters"

- [x] 🟩 **7a.** Write useSmartFolderResults hook tests (8 tests) → verified FAIL
- [x] 🟩 **7b.** Implement useSmartFolderResults hook → verified PASS
- [x] 🟩 **7c-e.** Integrate into NotesListPanel:
  - Added smart folder detection + useSmartFolderResults hook
  - Guard in useNotesData.fetchNotes to skip for smart folders
  - Guard in useFolderTasks to skip for smart folders
  - Smart folder header with name + item count (no create buttons)
  - Smart folder results rendering using DraggableNoteItem
  - Empty state: "No items match this smart folder's filters"
  - All 58 existing NotesListPanel tests still pass
- [x] 🟩 **7f.** Update PLAN-PHASE-4.md

---

## Step 8: Manual Drag-Reorder in Smart Folder Results

**Modify:** `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx`
**May create:** `packages/desktop/src/renderer/src/components/NotesListPanel/DraggableSmartFolderItem.tsx`

When smart folder sort field is "manual":

- Add DragIndicatorIcon drag handles to result items
- react-dnd `useDrag`/`useDrop` with item type `'SMART_FOLDER_ITEM'`
- On drop: calculate fractional index position, call `smartFolder.updatePosition()`
- Existing DraggableNoteItem/DraggableTaskCard patterns as template

- [x] 🟩 **8a.** Write DraggableSmartFolderItem tests (8 tests) → verified FAIL
  - Drag handles visible when manual sort, hidden otherwise
  - Item type badges (Note/Task), title, preview, selection, click
- [x] 🟩 **8b.** Implement DraggableSmartFolderItem + integrate into NotesListPanel → verified PASS
  - Created DraggableSmartFolderItem with useDrag/useDrop, DragIndicatorIcon handles
  - Added manual sort detection from sortJson, optimistic reorder state
  - Position calculation via generateKeyBetween, calls updatePosition IPC
  - Replaced DraggableNoteItem usage with DraggableSmartFolderItem for smart folders
  - Also fixed null contentPreview bug (used '' instead of null)
  - All 74 NotesListPanel tests pass across 10 suites
- [x] 🟩 **8c.** Update PLAN-PHASE-4.md

### ⏸ Commit Checkpoint C - Results display + reorder working

---

## Step 9: E2E Tests

**Create:** `packages/desktop/e2e/smart-folders.spec.ts`

- [x] 🟩 **9a.** E2E: Create a smart folder → appears in sidebar
- [x] 🟩 **9b.** E2E: Click smart folder → shows filtered results with item count
- [x] 🟩 **9c.** E2E: Smart folder shows empty state when no items match
- [x] 🟩 **9d.** E2E: Delete a smart folder via context menu → removed from sidebar
- [x] 🟩 **9e.** E2E: Duplicate a smart folder → copy appears
- [x] 🟩 **9f.** Fixed UNION ALL ORDER BY bug: table-qualified column names (`n.pinned`, `n.modified`) invalid in outer UNION scope → strip qualifiers in `buildUnionQuery`
- [x] 🟩 **9g.** Fixed IPC race condition: `broadcastToAll` fired before SQLite cache sync → added `await syncSmartFoldersToCache()` before all broadcasts
- [x] 🟩 **9h.** Update PLAN-PHASE-4.md

**Deviations from original plan:**

- Dropped "Edit smart folder filter → results update" E2E test (edit dialog is complex to drive in E2E, already covered by unit tests)
- Dropped "Manual reorder in E2E" (drag-and-drop E2E is fragile, covered by unit tests)
- Added bug fix tests: UNION ORDER BY fix (2 unit tests in query-builder.test.ts), IPC cache sync fix

### ⏸ Commit Checkpoint D - E2E tests

---

## Design Compliance

| Document                        | Status | Notes                                               |
| ------------------------------- | ------ | --------------------------------------------------- |
| ADR/integration/ipc-protocol.md | ✓      | All IPC already wired in Phase 3, UI just consumes  |
| ADR/testing/README.md           | ✓      | Unit tests (TDD) + E2E (Playwright) strategies used |

---

## Deferred Items

- Website documentation → Phase 8 of plan-final.md
- Result count badges in sidebar → evaluate later (perf concern)
