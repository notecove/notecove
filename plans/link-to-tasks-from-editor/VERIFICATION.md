# Verification Strategy

## Automated Testing

| Strategy       | Tests                                                 | Status   |
| -------------- | ----------------------------------------------------- | -------- |
| **Unit Tests** | Task link pattern parsing (`parseTaskLink()`)         | 🟥 To Do |
| **Unit Tests** | TaskLinkChip component rendering (states, truncation) | 🟥 To Do |
| **Unit Tests** | TaskLinkPreview component rendering                   | 🟥 To Do |
| **Unit Tests** | Decoration plugin finding/caching logic               | 🟥 To Do |
| **Unit Tests** | Autocomplete suggestion matching                      | 🟥 To Do |
| **E2E Tests**  | Link rendering from typed syntax                      | 🟥 To Do |
| **E2E Tests**  | Preview popup on click                                | 🟥 To Do |
| **E2E Tests**  | Navigation via "Open Task" button                     | 🟥 To Do |
| **E2E Tests**  | Live update when task state changes                   | 🟥 To Do |
| **E2E Tests**  | Broken link styling for deleted tasks                 | 🟥 To Do |
| **E2E Tests**  | Autocomplete flow (trigger → select → insert)         | 🟥 To Do |

## Manual Verification

Only items that CANNOT be automated:

| Check                            | Why Manual?                 | Status   |
| -------------------------------- | --------------------------- | -------- |
| Visual appearance matches design | Subjective styling judgment | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual visual check completed
- [ ] User has verified the feature works as expected

## Test File Locations

| Test Type         | Location                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| Pattern parsing   | `packages/shared/src/utils/__tests__/task-link-patterns.test.ts`                                 |
| TaskLinkChip      | `packages/desktop/src/renderer/src/components/EditorPanel/__tests__/TaskLinkChip.test.tsx`       |
| TaskLinkPreview   | `packages/desktop/src/renderer/src/components/EditorPanel/__tests__/TaskLinkPreview.test.tsx`    |
| Decoration plugin | `packages/desktop/src/renderer/src/components/EditorPanel/extensions/__tests__/TaskLink.test.ts` |
| E2E               | `packages/desktop/e2e/task-links.spec.ts`                                                        |
