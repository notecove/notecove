# Verification Strategy - Phase 4: Desktop UI

## Automated Testing

| Strategy                               | Tests                                                          | Status   |
| -------------------------------------- | -------------------------------------------------------------- | -------- |
| Unit: useSmartFolders hook             | `hooks/__tests__/useSmartFolders.test.ts`                      | 🟥 To Do |
| Unit: SmartFolderPanel                 | `SmartFolderPanel/__tests__/SmartFolderPanel.test.tsx`         | 🟥 To Do |
| Unit: SortBuilder                      | `SmartFolderDialog/__tests__/SortBuilder.test.tsx`             | 🟥 To Do |
| Unit: SmartFolderDialog                | `SmartFolderDialog/__tests__/SmartFolderDialog.test.tsx`       | 🟥 To Do |
| Unit: FilterBuilder                    | `SmartFolderDialog/__tests__/FilterBuilder.test.tsx`           | 🟥 To Do |
| Unit: useSmartFolderResults            | `hooks/__tests__/useSmartFolderResults.test.ts`                | 🟥 To Do |
| Unit: NotesListPanel smart folder mode | `NotesListPanel/__tests__/NotesListPanel.smartfolder.test.tsx` | 🟥 To Do |
| Unit: Manual reorder                   | `NotesListPanel/__tests__/`                                    | 🟥 To Do |
| E2E: Smart folder workflows            | `e2e/smart-folders.spec.ts`                                    | 🟥 To Do |

## Manual Verification

| Check                                       | Why Manual?                                     | Status   |
| ------------------------------------------- | ----------------------------------------------- | -------- |
| Visual appearance of sidebar section        | CSS/layout details hard to assert in unit tests | 🟥 To Do |
| Dialog UX flow (tab switching, icon picker) | Visual interaction quality                      | 🟥 To Do |
| Drag-reorder feel/smoothness                | Physical interaction quality                    | 🟥 To Do |

## Verification Checklist

Before marking Phase 4 complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed
- [ ] User has verified the feature works as expected
