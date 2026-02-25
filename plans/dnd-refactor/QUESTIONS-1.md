# Phase 1 Questions — DnD Refactor

## Resolved by Codebase Analysis

1. **Does this involve sync/CRDT/storage format changes?** No — purely UI refactor of react-dnd hover/end handlers.
2. **Does this affect iOS?** No — desktop-only component.
3. **Does this change IPC protocol?** No — same IPC calls, just fixing when/how they're invoked.
4. **Are there working patterns to follow?** Yes — `KanbanBoard/DraggableTaskCard.tsx` uses immutable drag items with position-based hover. This is the reference implementation.

## No Open Questions

The scope is clear: refactor 3 draggable components and their parent state management to use ID-based hover with DOM position calculation instead of drag item mutation. No ambiguities remain.

## Relevant Design Documents

None directly applicable — this is a UI component refactor that doesn't touch storage, sync, IPC protocol, or cross-SD operations.

## Verification Strategy

| Strategy          | Rationale                                                                                                       | Reference                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Unit tests        | Existing tests for DraggableNoteItem, DraggableTaskCard, DraggableSmartFolderItem — update onReorder signatures | Existing test files                                              |
| E2E Playwright    | `e2e/drag-reorder.spec.ts` already has 7 passing tests for visual behavior                                      | Existing spec                                                    |
| Manual smoke test | Drag-reorder visual feel, drag shadows — hard to fully automate DnD visual behavior                             | Necessary: react-dnd + HTML5Backend interaction is DOM-dependent |

## Website Documentation

No changes needed — drag-reorder is an existing feature, this is a bug fix refactor.
