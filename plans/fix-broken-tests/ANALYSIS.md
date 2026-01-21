# Test Failure Analysis

## Summary

43 tests are failing, with a common pattern: editor content is empty when it should contain text.

## Key Findings

### 1. Recent CRDT Persistence Bug (Fixed but Tests Still Failing)

- **Commit 73eef8aa** (Jan 18): Introduced bug - added dropUpdateCountRef mechanism to prevent timestamp updates when opening notes
- **Commit de1a06cd** (Jan 19): Fixed the bug - reverted dropUpdateCountRef mechanism and restored CRDT persistence
- **Commit 127cdc1b** (Jan 19): Added debug tests to track CRDT persistence issues

The persistence bug was fixed, but many tests are still failing with empty editors.

### 2. Common Failure Pattern

Most failing tests show:

- Test creates or opens a note with content
- Test expects to find that content in the editor
- Editor `.textContent()` returns empty string `""`
- This happens across many test types:
  - Note sync tests
  - Duplicate note tests
  - Recently deleted tests
  - Tag persistence tests
  - Task list tests
  - Cross-instance sync tests

### 3. Console Errors Seen

**Missing deletions directory** (logged but not fatal):

```
[discoverNewNotes] Cannot read deletions directory for SD test-sd-XXX:
Error: ENOENT: no such file or directory, scandir '/path/to/storage/deletions'
```

**Truncated records** (expected during sync):

```
Error: Truncated record: expected 4033 bytes, have 3202
Error: Truncated record: expected 178 bytes, have 69
```

These truncated record errors suggest CRDT log files are being read while still being written/synced.

### 4. Timing Theory

The failures may be timing-related:

- Tests create notes and immediately try to read them
- CRDT persistence is asynchronous (debounced, activity logging, etc.)
- Tests may not be waiting long enough for content to be fully persisted and reloaded
- Cross-instance tests especially affected since they involve file system sync

### 5. Recent Storage Changes

Many storage-related commits in the last week:

- Two-level sharding implementation
- Activity log format changes
- Task storage separation
- Base32 ID migration
- CRDT log file appending optimizations

These changes may have introduced subtle timing issues or broken assumptions in tests.

## Test Categories Affected

1. **Note content persistence** - Editor shows empty after navigating away/back
2. **Cross-instance sync** - Content doesn't sync between instances
3. **Note duplication** - Duplicated notes have empty content
4. **Recently deleted** - Content empty when viewing deleted notes
5. **Tag persistence** - Tags missing after restart
6. **Task persistence** - Task items missing after navigation

## Questions for User

1. Were these tests passing before the recent storage refactor work?
2. When was the last time a full test run passed?
3. Should I run one of the failing tests with verbose logging to see the actual sequence of events?
