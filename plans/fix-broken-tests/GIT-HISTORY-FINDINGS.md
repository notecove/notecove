# Git History Investigation - Test Modifications Since v0.2.4

## Summary

Checked git history of failing tests since v0.2.4 tag to see if they were modified to pass during the breakage period.

## Findings

### Tests Unchanged Since v0.2.4

These failing tests have **NOT** been modified since v0.2.4:

- `note-sync.spec.ts` - No changes
- `permanent-delete-duplicate.spec.ts` - No changes
- `recently-deleted-bugs.spec.ts` - No changes
- `simple-sync-test.spec.ts` - No changes
- `tags.spec.ts` - No changes
- `tri-state-checkboxes.spec.ts` - No changes

**Conclusion**: These tests were NOT weakened during the breakage. Their expectations are the same as when they were passing at v0.2.4.

### Tests Added After v0.2.4

These tests didn't exist at v0.2.4 and were added to debug current issues:

- `crdt-persistence-debug.spec.ts` - Added in commit `127cdc1b` (Jan 19)
- `crdt-snapshot-persistence.spec.ts` - Added in commit `127cdc1b` (Jan 19)

These were explicitly created to debug the CRDT persistence bug.

### Cross-Machine Sync Tests

Modified in commits since v0.2.4:

- Commit `3f84e8ef`: "fix: enable cross-machine sync tests with shared SD IDs"
- Commit `efdaeecf`: "feat: complete Phase 8 - Cross-Instance Sync Validation"

**Nature of changes**: These were infrastructure fixes to make the tests work with the new storage architecture (shared SD IDs, two-level sharding). The test expectations themselves were not weakened - the tests were fixed to properly set up the test environment.

## Persistence Bug Timeline

### Jan 18 - Bug Introduced

**Commit `73eef8aa`**: "fix: prevent timestamp updates when opening notes"

- Added `dropUpdateCountRef` mechanism
- **BUG**: This mechanism incorrectly dropped real user edits, not just normalization updates
- Tests started failing because edits weren't being saved

### Jan 19 - Bug Fixed

**Commit `de1a06cd`**: "fix: restore CRDT persistence and remove timestamp workaround"

- Reverted the `dropUpdateCountRef` mechanism
- Added GUID support to Y.Doc for consistent client IDs
- Persistence restored

### Jan 19 - Debug Tests Added

**Commit `127cdc1b`**: "fix: rely on activity log + polling group for task discovery"

- Added `crdt-persistence-debug.spec.ts` to track persistence issues
- Added `crdt-snapshot-persistence.spec.ts`

## Key Observation

The persistence bug was fixed on Jan 19, but tests are still failing. This means:

1. **Not a test expectation issue** - Tests haven't been weakened
2. **Possibly a timing issue** - The fix may not account for test timing requirements
3. **Possibly incomplete fix** - There may be edge cases where persistence still fails
4. **Possibly a different bug** - The empty editors may be caused by something else

## Next Steps

Since tests haven't been modified to pass during the breakage, the failures are legitimate. We need to:

1. Fix obvious selector issues (button aria-label mismatch)
2. Run one failing test locally with extensive logging to see what's actually happening
3. Determine if it's:
   - A timing issue (tests need longer waits)
   - A persistence issue (CRDT still not saving correctly in some cases)
   - A loading issue (notes not loading content properly)
