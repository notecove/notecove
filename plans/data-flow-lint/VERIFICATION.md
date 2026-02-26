# Verification Strategy

## Automated Testing

| Strategy                    | Tests                                                           | Status   |
| --------------------------- | --------------------------------------------------------------- | -------- |
| SwiftSyntax lint tool       | Test cases: known-bad View files flagged, known-good files pass | 🟥 To Do |
| ESLint boundary rules       | Run `pnpm lint` — desktop passes with new rules                 | 🟥 To Do |
| Unit test (extractHeadings) | Headings read from DB not CRDT in UI path                       | 🟥 To Do |
| iOS build                   | `xcodebuild build` passes with new bridges                      | 🟥 To Do |
| Full CI                     | format, lint, typecheck, test, iOS build all pass               | 🟥 To Do |

## Manual Verification

| Check  | Why Manual?              | Status |
| ------ | ------------------------ | ------ |
| (none) | All checks are automated | —      |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] iOS builds successfully
- [ ] SwiftSyntax lint tool reports 0 violations in Views/
- [ ] Desktop ESLint boundary rules pass clean
- [ ] User has verified the feature works as expected
