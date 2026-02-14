# Verification Strategy

## Automated Testing

| Strategy  | Tests                                                                                    | Status   |
| --------- | ---------------------------------------------------------------------------------------- | -------- |
| E2E Tests | Existing `note-context-menu.spec.ts` - other tests continue to verify context menu works | 🟩 Done  |

After removing the "New Note" and "Note Info" menu items, the remaining E2E tests in `note-context-menu.spec.ts` verify:

- Context menu still appears on right-click
- "Delete" option works
- "Move to..." option works
- Deletion/restore flow works

These provide adequate coverage that we haven't broken the context menu.

## Manual Verification

| Check  | Why Manual?                   | Status |
| ------ | ----------------------------- | ------ |
| (none) | All verification is automated | -      |

## Verification Checklist

Before marking feature complete:

- [x] All automated tests pass (3244 unit tests, 15 E2E tests)
- [x] CI passes (format, lint, typecheck, test)
- [x] Manual checks completed (if any) - N/A
- [ ] User has verified the feature works as expected
