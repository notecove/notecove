# Verification Strategy

## Automated Testing

| Strategy        | Tests                                                           | Status   |
| --------------- | --------------------------------------------------------------- | -------- |
| BUG-1 test      | Folder offset calculation uses `record.bytesRead`               | 🟥 To Do |
| BUG-2 test      | Folder truncation errors are rethrown                           | 🟥 To Do |
| BUG-3 test      | `virtual-folder` activity log compaction deduplicates correctly | 🟥 To Do |
| BUG-4 test      | `loadNoteFromCache` sets ref count; `closeNote` respects it     | 🟥 To Do |
| BUG-5 test      | `safeBroadcast` skips destroyed windows                         | 🟥 To Do |
| BUG-6           | Fix test name (no separate test needed)                         | 🟥 To Do |
| MED-13          | Grep confirms no `console.trace` in note-storage-manager        | 🟥 To Do |
| Phase 2         | All existing storage manager tests pass after refactor          | 🟥 To Do |
| Phase 3         | Existing tag/link tests pass after extraction                   | 🟥 To Do |
| Typecheck       | `pnpm typecheck` passes                                         | 🟥 To Do |
| Lint            | `pnpm lint` + `node tools/lint-adr-rules.js` passes             | 🟥 To Do |
| Full test suite | `pnpm test` passes                                              | 🟥 To Do |
| iOS build       | `xcodebuild build` succeeds                                     | 🟥 To Do |

## Manual Verification

| Check  | Why Manual?                                                      | Status |
| ------ | ---------------------------------------------------------------- | ------ |
| (none) | All changes are testable via existing tests + new targeted tests |        |

## Verification Checklist

Before marking feature complete:

- [ ] All new bug-fix tests pass (RED then GREEN for each)
- [ ] All existing storage manager tests pass unchanged
- [ ] All existing IPC/handler tests pass unchanged
- [ ] CI passes (format, lint, typecheck, test, iOS build)
- [ ] No E2E needed (behavior unchanged from user perspective)
