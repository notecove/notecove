# Verification Strategy

## Automated Testing

| Strategy                       | Tests                                                                     | Status   |
| ------------------------------ | ------------------------------------------------------------------------- | -------- |
| Unit Tests - path parsing      | `parseFolderPath()` - split on `/`, handle `\/` escapes, detect SD prefix | 🟥 To Do |
| Unit Tests - folder resolution | `resolveFolderRef()` - ID vs path detection, DB lookup, ambiguity errors  | 🟥 To Do |
| Unit Tests - scope validation  | `validateAndResolveScope()` - project slugs, folder refs, error messages  | 🟥 To Do |
| Unit Tests - dialog formatting | `formatScopeDetail()` - resolved names shown in approval dialog           | 🟥 To Do |

## Manual Verification

| Check                                | Why Manual?                                 | Status   |
| ------------------------------------ | ------------------------------------------- | -------- |
| Approval dialog shows resolved names | Requires running desktop app with real data | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
