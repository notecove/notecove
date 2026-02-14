# Verification Strategy

## Automated Testing

| Strategy       | Tests                                           | Status   |
| -------------- | ----------------------------------------------- | -------- |
| Unit Tests     | `ProjectWindowHeader.test.tsx` - search UI      | 🟥 To Do |
| Unit Tests     | `ProjectWindow.test.tsx` - search state         | 🟥 To Do |
| Unit Tests     | `TaskListView.test.tsx` - searchQuery prop      | 🟥 To Do |
| Unit Tests     | `ProjectKanbanView.test.tsx` - searchQuery prop | 🟥 To Do |
| E2E Playwright | `project-search.spec.ts` - full flow            | 🟥 To Do |

## Test Scenarios

### Unit Tests - ProjectWindowHeader

1. Search input renders with placeholder
2. Search input accepts text and calls onSearchChange callback
3. Clear button (X) appears only when search has text
4. Clear button click calls onClearSearch callback
5. Escape key in search field calls onClearSearch callback
6. Search field has appropriate aria-label for accessibility

### Unit Tests - ProjectWindow

1. Search state starts empty
2. Search state is passed to ProjectWindowHeader
3. Search state is passed to child view components
4. View mode toggle (Kanban ↔ List) doesn't clear search

### Unit Tests - TaskListView

1. Empty searchQuery uses useProjectTasks (shows all tasks)
2. Non-empty searchQuery (2+ chars) uses useSearchTasks with projectId filter
3. Shows "No matching tasks" message when search returns empty array
4. 1-character query shows all tasks (doesn't trigger search)

### Unit Tests - ProjectKanbanView

1. Empty searchQuery uses useProjectTasks (shows all tasks)
2. Non-empty searchQuery (2+ chars) uses useSearchTasks with projectId filter
3. Shows "No matching tasks" message when search returns empty array

### Unit Tests - Selected Task Handling

1. Selected task is deselected when filtered out by search results

### E2E Tests - project-search.spec.ts

1. **Search by title**: Type task title, verify only matching tasks shown
2. **Search by slug**: Type "PROJ-123" format, verify specific task shown
3. **Clear search**: After filtering, click X button, verify all tasks return
4. **Escape clears search**: After typing, press Escape, verify search cleared
5. **Search in Kanban view**: Filter tasks in Kanban mode
6. **Search in List view**: Filter tasks in List mode
7. **Search persists across view toggle**: Search in Kanban, switch to List, verify search still active
8. **No results state**: Search for non-existent text, verify "No matching tasks" message

## Manual Verification

| Check           | Why Manual?                | Status |
| --------------- | -------------------------- | ------ |
| (none expected) | All verification automated | N/A    |

## Verification Checklist

Before marking feature complete:

- [ ] All unit tests pass
- [ ] All E2E tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] User has verified the feature works as expected
