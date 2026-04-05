# Verification Strategy

## Automated Testing

| Strategy                            | Tests                                       | Status   |
| ----------------------------------- | ------------------------------------------- | -------- |
| Unit: registry completeness         | `cli-endpoint-registry.test.ts`             | 🟥 To Do |
| Unit: wrapper enforcement           | `cli-endpoint-registration.test.ts`         | 🟥 To Do |
| E2E cross-machine: folders          | `e2e/cli-folder-sync.spec.ts`               | 🟥 To Do |
| E2E cross-machine: notes            | `e2e/cli-note-sync.spec.ts`                 | 🟥 To Do |
| E2E cross-machine: projects         | `e2e/cli-project-sync.spec.ts`              | 🟥 To Do |
| E2E cross-machine: comments         | `e2e/cli-comment-sync.spec.ts`              | 🟥 To Do |
| E2E cross-machine: tasks (extended) | `e2e/cli-task-sync.spec.ts`                 | 🟥 To Do |
| E2E cross-machine: attachments      | `e2e/cli-attachment-sync.spec.ts`           | 🟥 To Do |
| CI: test file coverage              | `tools/check-cli-endpoint-sync-coverage.js` | 🟥 To Do |

## Manual Verification

| Check  | Why Manual? | Status |
| ------ | ----------- | ------ |
| (none) |             |        |

## Verification Checklist

Before marking feature complete:

- [ ] All unit tests pass
- [ ] All cross-machine E2E tests pass
- [ ] CI script (`check-cli-endpoint-sync-coverage.js`) passes
- [ ] Adding a new mutating route without registry entry fails at server startup
- [ ] CI passes (format, lint, typecheck, test)
