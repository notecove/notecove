# Plan Critique

## Ordering: OK

Step 1 (TaskCard) → Step 2 (NotesListPanel) → Step 3 (KanbanBoard) is correct. TaskCard is the shared display component; it needs the `folderPath` prop before callers can use it. Step 2 gets us to a visually testable state in the list view first.

## Feedback Loop: OK

After Step 2, we can visually verify folder paths on tasks in the list view. Step 3 extends to kanban. Good incremental progression.

## TDD Compliance: OK

Each step starts with "Write tests" before implementation. Correct RED-GREEN ordering.

## Missing Concern: StorageDirectoryProvider not available in ProjectWindow

**Problem**: KanbanBoard is rendered inside `ProjectWindow` (App.tsx lines 1417–1426). The ProjectWindow render path does NOT include `StorageDirectoryProvider`, which means `useStorageDirectories()` cannot be used inside KanbanBoard or its parent `ProjectKanbanView`.

The main layout render path (line 1610+) DOES include it, but KanbanBoard is never rendered in the main layout — only inside standalone project windows.

**Solution**: Add `StorageDirectoryProvider` to the ProjectWindow render path in App.tsx. This is a small, justified one-line wrapper change:

```tsx
<StorageDirectoryProvider>
  <DndProvider backend={HTML5Backend}>
    <TaskDragLayer />
    <ProjectWindow projectId={projectWindowId} />
  </DndProvider>
</StorageDirectoryProvider>
```

This is the cleanest approach because:

- It mirrors what the main layout already does
- It makes all folder/SD data available to the entire ProjectWindow subtree
- It doesn't require threading props or duplicating data-fetching logic
- Other providers missing from ProjectWindow (FontSettings, etc.) are a separate concern

**Plan impact**: Step 3 needs a sub-step to add StorageDirectoryProvider to the ProjectWindow render path, and then use `useStorageDirectories()` inside either KanbanBoard or ProjectKanbanView to resolve folder paths.

## Risk Assessment

- **Low risk**: Adding a context provider is additive and can't break existing behavior
- **Low risk**: `folderPath` is optional on TaskCardData, so all existing callers are unaffected
- **Low risk**: Reusing the same `getFolderPathForNote` utility ensures consistency with notes

## Design Document Compliance

- No relevant ADRs — UI-only change confirmed
- No storage, sync, or IPC changes
