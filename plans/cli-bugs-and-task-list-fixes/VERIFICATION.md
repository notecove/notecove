# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                                  | Status   |
| ---------- | ---------------------------------------------------------------------- | -------- |
| Unit Tests | `task/__tests__/list.test.ts` - project filtering error, --parent flag | 🟥 To Do |
| Unit Tests | `note/__tests__/show.test.ts` - --json strips redundant content field  | 🟥 To Do |

## Manual Verification

| Check                                                       | Why Manual?                                   | Status   |
| ----------------------------------------------------------- | --------------------------------------------- | -------- |
| Run `notecove task list --project CLAU` against live app    | End-to-end with real data confirms fix        | 🟥 To Do |
| Run `notecove note show <id> --json` against live app       | Confirm contentJson present, content stripped | 🟥 To Do |
| Run `notecove task list --parent NOTE-f94` against live app | Confirm parent filtering works                | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
