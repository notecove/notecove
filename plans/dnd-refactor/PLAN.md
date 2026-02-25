# DnD Refactor — NotesListPanel Drag-and-Drop

**Overall Progress:** `80%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Root Cause

The current DnD implementation mutates the drag item during hover:

```typescript
dragItem.index = indexRef.current; // ANTI-PATTERN
```

This violates react-dnd's immutability contract, causing isDragging corruption, drops not persisting, and unstable drag previews.

**Reference implementation:** `KanbanBoard/DraggableTaskCard.tsx` — uses immutable drag items with DOM-position-based hover. This refactor adopts that pattern.

## Tasks

- [x] 🟩 **Step 1: Refactor all draggable components + parent handlers atomically**
  - The 3 draggable components and NotesListPanel share the `onReorder`/`onReorderEnd` interface — they must change together to maintain type safety.
  - [ ] 🟥 **DraggableNoteItem.tsx**: Remove `dragItem.index` mutation from hover. Use `getBoundingClientRect()` + `monitor.getClientOffset()` to determine before/after position. Call `onReorder(dragId, hoverId, 'before'|'after')`. End handler: `onReorderEnd(dragItem.id)` (no index). Remove `index`/`originalIndex` from drag item.
  - [ ] 🟥 **DraggableTaskCard.tsx** (NotesListPanel version): Same changes as DraggableNoteItem.
  - [ ] 🟥 **DraggableSmartFolderItem.tsx**: Same changes, adapted for SMART_FOLDER_ITEM type.
  - [ ] 🟥 **NotesListPanel.tsx**: Change `handleNoteReorder` to `(dragId, hoverId, position)` — find by ID, splice. Change `handleNoteReorderEnd` to `(itemId)` — look up index from ref. Same for task and smart folder handlers.
  - [ ] 🟥 Replace 500ms setTimeout race condition with pending-position check on data refresh.
  - [ ] 🟥 Run targeted unit tests: `pnpm test -- --testPathPattern NotesListPanel` (verify no render regressions — existing tests use `noop` for callbacks so signature change is compatible)
  - [ ] 🟥 TypeScript check: `pnpm typecheck`
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **Step 2: Build and run E2E tests**
  - [ ] 🟥 Rebuild desktop app
  - [ ] 🟥 Run `e2e/drag-reorder.spec.ts` — verify all 7 tests pass
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 3: User manual smoke test**
  - [ ] 🟥 User verifies: no greyed-out cards after drag
  - [ ] 🟥 User verifies: reorder persists in regular folders
  - [ ] 🟥 User verifies: reorder persists in smart folders
  - [ ] 🟥 User verifies: drag shadows are compact
  - [ ] 🟥 User verifies: drag to folder still works
  - [ ] 🟥 Update PLAN.md and VERIFICATION.md

## Design Compliance

No ADRs applicable — pure UI component refactor.

## Deferred Items

- None
