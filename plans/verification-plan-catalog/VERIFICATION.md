# Verification Strategy

## Automated Testing

| Strategy   | Tests                                                         | Status          |
| ---------- | ------------------------------------------------------------- | --------------- |
| Unit Tests | `crdt-inspector.test.ts` - 16 tests for CRDTInspector utility | 🟩 Done         |
| Unit Tests | `sync-simulator.test.ts` - existing tests for sync utilities  | 🟩 Pre-existing |

## Documentation Review

| Item                             | Check                                     | Status  |
| -------------------------------- | ----------------------------------------- | ------- |
| ADR/testing/README.md            | Index is complete and accurate            | 🟩 Done |
| ADR/testing/unit-tests.md        | Documents Jest patterns correctly         | 🟩 Done |
| ADR/testing/e2e-playwright.md    | Documents Playwright patterns correctly   | 🟩 Done |
| ADR/testing/multi-instance.md    | Documents two-instance patterns correctly | 🟩 Done |
| ADR/testing/sloppy-sync.md       | Documents FileSyncSimulator correctly     | 🟩 Done |
| ADR/testing/crdt-inspection.md   | Documents CRDTInspector API correctly     | 🟩 Done |
| ADR/testing/ios-testing.md       | Documents iOS testing correctly           | 🟩 Done |
| ADR/testing/future-strategies.md | Catalogs potential strategies             | 🟩 Done |

## Manual Verification

| Check                         | Why Manual?                                                                                    | Status   |
| ----------------------------- | ---------------------------------------------------------------------------------------------- | -------- |
| /feature command verification | The feature command is a Claude Code skill interpreted at runtime - no automated test possible | 🟥 To Do |

**Manual Test Procedure:**

1. Start a new Claude Code session
2. Run `/feature Add a test button to the UI`
3. Verify Phase 1 includes "Verification Plan" section
4. Verify the dialogue asks about feature characteristics
5. Verify it references `ADR/testing/README.md`

## Verification Checklist

Before marking feature complete:

- [x] All automated tests pass (16/16 CRDTInspector tests + 16/16 sync-simulator tests)
- [x] CI passes (format, lint, typecheck, test) - 3131 tests passing
- [ ] Manual feature command verification completed
- [ ] User has verified the feature works as expected
