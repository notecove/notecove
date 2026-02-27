# Verification Strategy

## Automated Testing

| Strategy     | Tests                                                                            | Status   |
| ------------ | -------------------------------------------------------------------------------- | -------- |
| Unit Tests   | `entity-registry.test.ts` — validates registry completeness, knownItemTypes sync | 🟥 To Do |
| Unit Tests   | `check-entity-sync-coverage.test.ts` — validates the CI script logic             | 🟥 To Do |
| Manual Smoke | Run CI script, verify it passes with current state                               | 🟥 To Do |
| Manual Smoke | Remove a test file, verify CI script catches it                                  | 🟥 To Do |

## Manual Verification

| Check           | Why Manual?                                                   | Status   |
| --------------- | ------------------------------------------------------------- | -------- |
| ADR readability | Human judgment on whether the checklist is clear and complete | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass
- [ ] CI passes (format, lint, typecheck, test)
- [ ] CI script correctly detects missing test files
- [ ] ADR is clear and complete
- [ ] CLAUDE.md references the ADR
