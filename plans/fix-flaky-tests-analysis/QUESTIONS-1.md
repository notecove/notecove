# Questions - Phase 1: Flaky Test Analysis

## Summary of Test Failures

From `testout.log`, there were **32 failing tests** and **3 flaky tests** (passed on retry). After analysis, I've identified the root cause for the vast majority of failures.

## Root Cause Analysis

### Primary Issue: Hardcoded `'default'` SD ID

The overwhelming majority of test failures (25+ tests) are caused by tests using hardcoded `'default'` as the Storage Directory ID.

**Background**: At some point, the codebase was refactored to use UUIDs for all SD IDs instead of a hardcoded `'default'` ID. This is documented in `packages/desktop/src/main/profile-database-init.ts:42`:

```typescript
// Use the UUID as the SD id (no more hardcoded 'default')
```

**Impact**: Tests fail because:

1. They look for `data-testid="folder-tree-node-all-notes:default"` but the actual ID is something like `folder-tree-node-all-notes:a1b2c3d4-...`
2. They call `window.electronAPI.note.list('default')` but no SD has the ID `'default'`

**Examples of affected test patterns**:

```typescript
// Pattern 1: Hardcoded selector
const allNotesNode = window.locator('[data-testid="folder-tree-node-all-notes:default"]');

// Pattern 2: Hardcoded API call
const notes = await window.electronAPI.note.list('default');
```

**Tests affected by this issue** (non-exhaustive):

- `e2e/cross-sd-drag-drop.spec.ts` (6 tests)
- `e2e/folder-bugs.spec.ts` (5 tests)
- `e2e/note-count-badges.spec.ts` (1+ tests)
- `e2e/note-count-debug.spec.ts` (1 test)
- `e2e/cross-machine-sync-creation.spec.ts` (1 test)
- `e2e/cross-machine-sync-note-move.spec.ts` (1 test)
- `e2e/cross-machine-sync-move-conflict.spec.ts` (1 test)
- `e2e/inter-note-links.spec.ts` (1 test)
- `e2e/note-list-display.spec.ts` (2 tests)
- And more...

### Secondary Issues

#### 2. Profile Picker Test (`profile-picker.spec.ts:172`)

Error: "Target page, context or browser has been closed"

This appears to be a race condition where the app closes/crashes before the test can get a window handle. May be related to profile flag handling.

#### 3. Settings SD Management Test (`settings-sd-management.spec.ts:75`)

Error: Cannot find `h6` with text "Default"

The test expects to see an SD named "Default" in the settings dialog, but the actual default SD might have a different name (like "Test Storage").

#### 4. Tags Test (`tags.spec.ts:850`, `tags.spec.ts:742`)

Error: Tag "panel1" not found in autocomplete

This appears to be test isolation issue where tags from other tests interfere, OR the tag indexing is slower than expected.

#### 5. Cross-Instance Bugs Test (`cross-instance-bugs.spec.ts:124`)

Error: Note not syncing between instances

May be a timing issue with cross-instance sync, or a real bug.

#### 6. Markdown Export Test (`markdown-export.spec.ts:98`)

Needs investigation - likely also affected by SD ID issue.

#### 7. Auto-cleanup Test (`auto-cleanup.spec.ts:88`)

Error: noteId is undefined

The test creates a note but fails to get its ID. Likely also SD ID related.

---

## Questions for User

### 1. Scope of Fix

The proper fix requires updating ~15 test files to dynamically get the SD ID instead of hardcoding `'default'`. Options:

**A) Fix all at once** - More work upfront but ensures consistency
**B) Fix failing tests only** - Faster, but some tests might break later if they pass by chance

Which approach do you prefer?

A

### 2. Helper Function Strategy

Some test files already have good patterns (e.g., `folders.spec.ts` extracts SD ID dynamically). Should I:

**A) Create a shared test helper** in `e2e/utils/` that provides:

- `getFirstSdId()` - Get the first/active SD ID
- `getAllNotesFolderId(sdId)` - Returns `all-notes:${sdId}`
- Other common patterns

**B) Update each test file individually** with inline logic

A

### 3. Test for Real Bugs

You mentioned suspecting some tests might reveal real bugs. The tests that might indicate real issues (not just test bugs) are:

- **profile-picker.spec.ts:172** - App crashes when `--profile` flag is used
- **cross-instance-bugs.spec.ts:124** - Notes not syncing between instances
- **tags.spec.ts autocomplete issues** - May indicate real tag indexing race condition

Should I investigate these more deeply before the bulk fix, or should we fix all the test bugs first then see what still fails?

Do the fix for the stuff we know is wrong, and lets see where we end up

### 4. The "Default" SD Name

Currently tests create SDs that get named "Test Storage" or use the path as the name. Some tests expect to see "Default" as the SD name in UI assertions:

```typescript
await expect(settingsDialog.locator('h6', { hasText: 'Default' })).toBeVisible();
```

Is "Default" the intended name for the first SD? If so, we may need to ensure the SD creation gives it that name. Or should tests use a more flexible assertion?

## Default I think should be the name, but IDK if tests set it differently when they start.

## Proposed Approach

1. **Create shared test helpers** in `e2e/utils/sd-helpers.ts`
2. **Batch-fix all tests using hardcoded 'default'** with the new helpers
3. **Investigate the ~5 potentially real bugs** separately
4. **Run full test suite** to verify fixes

Does this approach sound right, or would you like to modify it?
