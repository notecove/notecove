# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                                 | Status   |
| ---------- | --------------------------------------------------------------------- | -------- |
| Unit Tests | Auth model serialization, deserialization, version check              | 🟥 To Do |
| Unit Tests | Scope resolution (scope → projectIds, sdIds, folderIds)               | 🟥 To Do |
| Unit Tests | Task endpoint scoping (403 for unauthorized, filtering for list)      | 🟥 To Do |
| Unit Tests | Note endpoint scoping (403 without notes access, SD/folder filtering) | 🟥 To Do |
| Unit Tests | Folder endpoint scoping (403 without notes access, SD filtering)      | 🟥 To Do |
| Unit Tests | Project/search/open endpoint scoping                                  | 🟥 To Do |
| Unit Tests | CLI init with new flags (multi-project, --notes, --folder)            | 🟥 To Do |
| Unit Tests | Multi-project default project requirement                             | 🟥 To Do |
| Unit Tests | Old config format rejection with clear error                          | 🟥 To Do |

## Manual Verification

| Check                                                     | Why Manual?                              | Status   |
| --------------------------------------------------------- | ---------------------------------------- | -------- |
| Approval dialog shows scope summary                       | Requires running Electron app + CLI init | 🟥 To Do |
| End-to-end: init with multi-project, verify scoping works | Full stack with real app                 | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed
- [ ] User has verified the feature works as expected
