# Verification Strategy

## Automated Testing

| Strategy     | Tests                                                                | Status  |
| ------------ | -------------------------------------------------------------------- | ------- |
| Unit Tests   | `crdt-manager.test.ts` - "should NOT create demo folders for new SD" | ✅ Pass |
| Folder Tests | All folder-related tests (144 total)                                 | ✅ Pass |

## Manual Verification

| Check         | Why Manual?                       | Status |
| ------------- | --------------------------------- | ------ |
| (none needed) | All verification can be automated | N/A    |

## Verification Checklist

Before marking feature complete:

- [x] Updated test passes (expects empty folder tree)
- [x] All CRDT manager tests pass (51 tests)
- [x] All folder operation tests pass (144 tests)
- [ ] CI passes (format, lint, typecheck, test)
- [x] iOS confirmed to have no demo folder creation code
