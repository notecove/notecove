# Questions & Analysis - Smart Folder Bug Fixes

## Relevant Design Documents

- `ADR/testing/unit-tests.md` — testing patterns for shared package
- `ADR/testing/e2e-playwright.md` — E2E test patterns for desktop
- No IPC or storage ADRs are directly relevant (these are bug fixes in existing code)

## Website Documentation

No changes needed — no smart folders feature page exists yet, and these are bug fixes not new features.

## Bug Analysis

### Bug 1: FTS Text Search — ROOT CAUSE CONFIRMED

SQLite FTS5 `MATCH` requires the FTS virtual table to be the **primary** table in the FROM clause. The working pattern in `note-repository.ts:431` uses `FROM notes_fts INNER JOIN notes ON ...`. The smart folder query builder places it as a secondary JOIN: `FROM notes n ... INNER JOIN notes_fts ON ...`. This causes MATCH to silently return no results.

Fix: Restructure the FROM clause in `query-builder.ts` when FTS is active, making `notes_fts` the primary table.

### Bug 2: Drag-and-Drop — LIKELY CAUSES IDENTIFIED

Two probable causes working together:

1. **useEditorImages.ts** registers a document-level `drop` handler that fires on ALL drops. While it returns early for drops outside the editor, the async wrapper (`void handleDocumentDrop(event as DragEvent)`) may cause event handling timing issues with react-dnd's HTML5Backend.
2. **State reset race**: When `updatePosition` IPC fires, it broadcasts `smart-folder:updated`, which triggers a re-fetch of results. The `useEffect(() => { setReorderedItems(null); }, [smartFolderItemData])` resets the optimistic state before the new data (with updated position) arrives.

### Bug 3: Tag Filter UI — STRAIGHTFORWARD ADDITION

FilterBuilder has no tag section. Need to add tri-state tag chips. Two format conversions needed:

- **UI format**: `Record<string, 'include' | 'exclude'>` (what TagPanel uses)
- **FilterConfig format**: `{ includeTagIds: string[] | null, excludeTagIds: string[] | null }`

## Questions

1. **Bug 2 — useEditorImages fix approach**: The simplest fix is to add an early return in `handleDocumentDrop` when `dataTransfer.types` does NOT include `'Files'` (same check the dragover handler already does). This means react-dnd internal drags (which use `application/json` type) are completely ignored. Is that acceptable, or do you want a more surgical approach?

What are the pros/cons of the approaches

2. **Bug 3 — Tag chip extraction**: Two approaches:
   - **Option A**: Extract a `TagChips` component from `TagPanel.tsx` that both `TagPanel` and `FilterBuilder` can use
   - **Option B**: Keep it simpler — just inline the tag chip rendering in FilterBuilder (duplicate ~30 lines of chip rendering code, avoid touching TagPanel at all)

   Option B is lower risk since it doesn't touch working TagPanel code. Which do you prefer?

A - let's reuse

## Verification Strategy

| Strategy   | Tests                                                 | Rationale                                  |
| ---------- | ----------------------------------------------------- | ------------------------------------------ |
| Unit Tests | `sql-filter-builder.test.ts`, `query-builder.test.ts` | FTS FROM clause restructuring              |
| Unit Tests | `FilterBuilder.test.tsx`                              | Tag section rendering and onChange         |
| Unit Tests | `DraggableSmartFolderItem.test.tsx`                   | Drag connectors always attached            |
| E2E Tests  | `smart-folders.spec.ts`                               | Text search results, drag-drop persistence |

Per `ADR/testing/unit-tests.md` — unit tests for shared package query logic, component tests for UI changes, E2E for integration verification.

No sync/CRDT, cross-machine, iOS, or storage format changes involved.
