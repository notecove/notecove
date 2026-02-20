# Verification Strategy

## Automated Testing

| Strategy         | Tests                                                   | Status   |
| ---------------- | ------------------------------------------------------- | -------- |
| Unit Tests       | `tag-extractor.test.ts` — hyphenated tag extraction     | 🟥 To Do |
| Unit Tests       | `database-tags.test.ts` — note listing with tag filters | 🟥 To Do |
| Unit Tests       | Task repository tests — task listing with tag filters   | 🟥 To Do |
| Unit Tests       | Unified search with tag filters                         | 🟥 To Do |
| iOS Unit Tests   | `TagsTests.swift` — hyphenated tag extraction           | 🟥 To Do |
| E2E (Playwright) | `tags.spec.ts` — hyphenated tag creation and display    | 🟥 To Do |

## Manual Verification

| Check                                      | Why Manual?                                                                                                                 | Status   |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | -------- |
| Hyphenated tag visual appearance in editor | Editor decoration styling is hard to assert in unit tests; E2E covers functional behavior but visual check confirms styling | 🟥 To Do |
| Tag autocomplete suggests hyphenated tags  | Autocomplete popup interaction is complex to test in isolation                                                              | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual checks completed (if any)
- [ ] User has verified the feature works as expected
