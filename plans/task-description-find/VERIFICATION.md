# Verification Strategy

## Automated Testing

| Strategy       | Tests                                                                                         | Status   |
| -------------- | --------------------------------------------------------------------------------------------- | -------- |
| E2E Playwright | `task-find-in-editor.spec.ts` — Cmd+F opens search panel in task description (main window)    | 🟥 To Do |
| E2E Playwright | `task-find-in-editor.spec.ts` — Cmd+F opens search panel in task description (project window) | 🟥 To Do |
| E2E Playwright | `task-find-in-editor.spec.ts` — Search highlights matches in task description                 | 🟥 To Do |
| E2E Playwright | `task-find-in-editor.spec.ts` — Escape closes the search panel                                | 🟥 To Do |
| E2E Playwright | `task-find-in-editor.spec.ts` — Cmd+F still works for notes (regression)                      | 🟥 To Do |

## Manual Verification

| Check                                               | Why Manual?                                                           | Status   |
| --------------------------------------------------- | --------------------------------------------------------------------- | -------- |
| Search panel positioning in narrow task detail pane | Visual layout check — hard to assert pixel-perfect positioning in E2E | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
