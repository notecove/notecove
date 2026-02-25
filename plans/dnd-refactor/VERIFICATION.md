# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                                                         | Status   |
| ---------- | --------------------------------------------------------------------------------------------- | -------- |
| Unit Tests | `DraggableNoteItem.test.tsx` — update onReorder/onReorderEnd signatures                       | 🟥 To Do |
| Unit Tests | `DraggableTaskCard.test.tsx` — update onReorder/onReorderEnd signatures                       | 🟥 To Do |
| Unit Tests | `DraggableSmartFolderItem.test.tsx` — update onReorder/onReorderEnd signatures                | 🟥 To Do |
| E2E Tests  | `e2e/drag-reorder.spec.ts` — 7 existing tests (greyed-out, cancel, folder move, context menu) | 🟥 To Do |

## Manual Verification

| Check                                                     | Why Manual?                                                                   | Status   |
| --------------------------------------------------------- | ----------------------------------------------------------------------------- | -------- |
| Drag shadow size is compact (not full-card browser ghost) | HTML5Backend native ghost behavior is DOM/OS-dependent, hard to assert in E2E | 🟥 To Do |
| Reorder persists across folder navigation                 | Could be E2E-tested but involves complex multi-step IPC timing                | 🟥 To Do |
| No greyed-out cards after drag ends                       | isDragging state corruption is timing-dependent                               | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed
- [ ] User has verified the feature works as expected
