# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                                            | Status   |
| ---------- | -------------------------------------------------------------------------------- | -------- |
| Unit Tests | `parseAutocompleteQuery` with `→` in note titles (desktop InterNoteLink.test.ts) | 🟥 To Do |
| Unit Tests | `parseAutocompleteQuery` with `→` in note titles (shared inter-note-link tests)  | 🟥 To Do |
| Unit Tests | `parseAutocompleteQuery` with `→` in note titles (iOS link-autocomplete tests)   | 🟥 To Do |

## Manual Verification

| Check                                                                | Why Manual?                                                                 | Status   |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------- |
| Create note with `→` in title, link to its heading from another note | Requires live autocomplete UI interaction (popup rendering, selection flow) | 🟥 To Do |
| Single-click note link in task (main window) — navigates to note     | Requires full app with task+note content, verifying panel switch            | 🟥 To Do |
| Single-click note link in task (project window) — opens new window   | Requires project window with task containing note link                      | 🟥 To Do |
| Double-click note link in task — opens correct note in new window    | Requires verifying the race condition fix with real app state               | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed
- [ ] User has verified the feature works as expected
