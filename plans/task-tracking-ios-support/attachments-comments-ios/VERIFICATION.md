# Verification Strategy

## Automated Testing

| Strategy           | Tests                                                                                                                             | Status   |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------- | -------- |
| **iOS Unit Tests** | `TaskTrackingIntegrationTests.swift`: comment save routing (verify `saveTaskUpdate` called for tasks, `saveNoteUpdate` for notes) | 🟥 To Do |
| **iOS Unit Tests** | `TaskTrackingIntegrationTests.swift`: TipTapWebView auto-save routing (verify task edits save to tasks/ directory)                | 🟥 To Do |
| **iOS UI Tests**   | `TaskTrackingUITests.swift`: open task → verify TipTap editor loads, add text, verify save                                        | 🟥 To Do |
| **iOS UI Tests**   | `TaskTrackingUITests.swift`: open task → add photo attachment, verify image appears in editor                                     | 🟥 To Do |
| **iOS UI Tests**   | `TaskTrackingUITests.swift`: open task → view comments, add reply, resolve thread, delete thread                                  | 🟥 To Do |
| **Desktop E2E**    | `task-comments-sync.spec.ts`: create task comment via iOS simulator → verify desktop sees it in tasks/ (not notes/)               | 🟥 To Do |

## Manual Verification

Only include items that CANNOT be automated:

| Check  | Why Manual? | Status |
| ------ | ----------- | ------ |
| (none) |             |        |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
