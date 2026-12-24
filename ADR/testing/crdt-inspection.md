---
status: active
date: 2026-02-06
tags: [testing, crdt, yjs, inspection, storage, validation]
---

# CRDT Inspection

Direct inspection and validation of CRDT files on disk. Essential for verifying storage format correctness, debugging sync issues, and validating CRDT integrity.

## When to Use

- Verifying CRDT files contain expected data after operations
- Validating storage format compliance
- Debugging sync issues by inspecting file state
- Testing that CRDT merge produces expected results
- Verifying sequence numbers are monotonically increasing

## Existing Utilities

These utilities are in `packages/desktop/e2e/utils/sync-simulator.ts`:

### SD Contents Inspection

```typescript
import { inspectSDContents, formatSDContents } from './utils/sync-simulator';

// Get structured view of SD contents
const contents = await inspectSDContents(sdPath);
// {
//   path: '/tmp/test-sd-xxx',
//   notes: [{ id: '5Xwulp...', logFiles: [...], snapshotFiles: [...], totalLogSize: 1024 }],
//   activityLogs: ['instance-1.log', 'instance-2.log'],
//   folderLogs: ['profile1.log'],
//   totalFiles: 15
// }

// Format for display
console.log(formatSDContents(contents));
```

### CRDT Log Parsing

```typescript
import {
  parseCRDTLogSequences,
  validateSequenceOrder,
  validateAllSequences,
} from './utils/sync-simulator';

// Parse individual log file
const records = await parseCRDTLogSequences(logPath);
// [{ timestamp: 1707235200000, sequence: 1, dataSize: 128 }, ...]

// Validate sequence order in one file
const result = await validateSequenceOrder(logPath);
// { valid: true, records: [...], errors: [] }

// Validate all sequences in an SD
const validation = await validateAllSequences(sdPath);
// { valid: true, noteResults: Map<noteId, { valid, records, errors }> }
```

## CRDTInspector Utility

The `CRDTInspector` class provides higher-level inspection capabilities.

**Location**: `packages/desktop/e2e/utils/crdt-inspector.ts`

### API Design

```typescript
import { CRDTInspector } from './utils/crdt-inspector';

// Create inspector for an SD
const inspector = new CRDTInspector(sdPath);

// Find item by ID (handles sharded directory structure)
const notePath = await inspector.findNote(noteId);
// '/tmp/sd/notes/5/X/5Xwulp.../logs/'

const taskPath = await inspector.findTask(taskId);
// '/tmp/sd/tasks/a/B/aBcd.../logs/'

// List all items
const noteIds = await inspector.listNotes();
const taskIds = await inspector.listTasks();

// Get CRDT log files for an item
const logFiles = await inspector.getLogFiles(noteId, 'note');
// ['profile1.instance1.1707235200000.crdtlog', ...]

// Read and decode Yjs document (returns null if item not found)
const doc = await inspector.loadDocument(noteId, 'note');
// Y.Doc | null — merged state from all logs

// Get document state as JSON (returns null if item not found)
const state = await inspector.getDocumentState(noteId, 'note');
// { metadata: { id, title, deleted, ... }, content: '<paragraph>...</paragraph>', ... } | null
// Map types are serialized as plain objects, XmlFragment types as XML strings

// Validate item integrity
const validation = await inspector.validateItem(noteId, 'note');
// { valid: true, logCount: 3, totalSize: 2048, sequenceErrors: [] }
```

### Implementation Notes

1. **Sharded Directory Navigation**: Notes and tasks use two-level sharding (`first/second/id`). The inspector handles this transparently.

2. **Yjs Integration**: Uses `yjs` library to decode CRDT updates and reconstruct document state. CRDT log parsing is provided by the shared `crdt-log-parser.ts` module (also used by `ios-simulator.ts`).

3. **Multiple Log Merge**: When multiple log files exist, merges them chronologically to get final state.

4. **Error Handling**: Gracefully handles missing files, corrupted data, partial syncs. Methods return `null` when the requested item doesn't exist.

## Encrypted SD Plaintext Scanner

For storage directories with encryption enabled, the scan verifies that nothing but the allowlist
(`SD_ID`, `SD_VERSION`, `MIGRATED_TO`, `keys/KEYINFO`, `keys/*.slot`) is readable on disk. It reads
raw bytes (never the decrypting adapter), so it sees exactly what a thief of the directory would,
and needs no key: for each file it checks the NCE1 header and then walks the frame chain using the
plaintext length fields, so bytes appended after a valid header or frame are caught. Only headers
and 4-byte length fields are read from encrypted files.

- Core: `packages/shared/src/crypto/sd-plaintext-scan.ts` (`scanSdForPlaintext`, `assertNoPlaintext`
  over an injected read-only `SdScanDisk`; no Node imports).
- Jest / e2e helper: `packages/desktop/e2e/utils/sd-plaintext-scanner.ts`, a Node wrapper that takes
  a path.
- CLI: `admin-cli sd-scan-plaintext <sd-path> [--known <text>]... [--allow-plain] [--json]`.
  Exit 0 when clean, 1 on any violation. No secret needed.

```typescript
import { assertNoPlaintext, scanSdForPlaintext } from './utils/sd-plaintext-scanner';

// After an e2e scenario: throws a readable report if anything leaked
await assertNoPlaintext(sdPath, { knownPlaintext: ['my secret note title'] });

// Or inspect the result
const { ok, violations, encryptedFiles, allowlistedFiles, tornTails } =
  await scanSdForPlaintext(sdPath);
```

Violations: `not-encrypted` (no NCE1 magic, or a symlink / other non-regular entry), `bad-header`
(truncated or unsupported version), `bad-frames` (bytes after the header do not form a valid frame
chain), `known-plaintext` (a supplied string found in an allowlisted or non-NCE1 file),
`known-plaintext-in-name` (in a file or directory name), `sd-not-encrypted` (`SD_VERSION` is not 2,
or `SD_VERSION` / `keys/KEYINFO` is missing; waived with `expectEncrypted: false` / `--allow-plain`).

Ignored: empty files (they cannot leak) and `.DS_Store`. A final incomplete frame (crash mid-append)
is tolerated and listed in `tornTails`. Temp files left by temp+rename are reported, correctly,
as `not-encrypted`. Run it after every encrypted e2e scenario.

## Common Patterns

### Verify Note Content After Sync

```typescript
test('note content syncs correctly', async () => {
  // Create note and add content
  const note = await createNote(window1, sdId, folderId, 'Test');
  await window1.locator('.ProseMirror').type('Hello World');
  await simulator.barrier();

  // Inspect CRDT files directly
  const inspector = new CRDTInspector(sd2);
  const state = await inspector.getDocumentState(note.id, 'note');

  expect(state).not.toBeNull();
  expect(state!.content).toContain('Hello World');
});
```

### Verify Task Metadata in CRDT

```typescript
test('task priority stored in CRDT', async () => {
  const task = await createTask(window1, projectId, 'High Priority Task');
  await updateTask(window1, task.id, { priority: 5 });
  await window1.waitForTimeout(3000);

  const inspector = new CRDTInspector(sharedStorageDir);
  const state = await inspector.getDocumentState(task.id, 'task');

  expect(state).not.toBeNull();
  expect((state!.metadata as Record<string, unknown>).priority).toBe(5);
});
```

### Validate CRDT Integrity After Operations

```typescript
test('CRDT maintains integrity after concurrent edits', async () => {
  // Perform concurrent operations on both instances
  await Promise.all([
    window1.locator('.ProseMirror').type('From A'),
    window2.locator('.ProseMirror').type('From B'),
  ]);
  await simulator.barrier();

  // Validate both SDs have valid CRDT structures
  const inspector1 = new CRDTInspector(sd1);
  const inspector2 = new CRDTInspector(sd2);

  const validation1 = await inspector1.validateItem(noteId, 'note');
  const validation2 = await inspector2.validateItem(noteId, 'note');

  expect(validation1.valid).toBe(true);
  expect(validation2.valid).toBe(true);

  // Both should have same final state (CRDT convergence)
  const state1 = await inspector1.getDocumentState(noteId, 'note');
  const state2 = await inspector2.getDocumentState(noteId, 'note');
  expect(state1).not.toBeNull();
  expect(state1).toEqual(state2);
});
```

### Find Items by Pattern

```typescript
// Find all notes matching a pattern
const inspector = new CRDTInspector(sdPath);
const allNotes = await inspector.listNotes();
const matchingNotes = allNotes.filter((id) => id.startsWith('5X'));

for (const noteId of matchingNotes) {
  const validation = await inspector.validateItem(noteId, 'note');
  console.log(`${noteId}: ${validation.valid ? 'OK' : 'FAILED'}`);
}
```

## Storage Format Reference

The inspector understands NoteCove's storage format. See `ADR/storage/format-design.md` for full specification.

### Directory Layout

```
{SD_ROOT}/
├── notes/{first}/{second}/{noteId}/
│   ├── logs/*.crdtlog
│   └── snapshots/*.snapshot.zst
├── tasks/{first}/{second}/{taskId}/
│   ├── logs/*.crdtlog
│   └── snapshots/*.snapshot.zst
├── folders/logs/*.crdtlog
└── activity/*.log
```

### CRDT Log Format

- Magic: `NCLG` (4 bytes)
- Version: `0x01` (1 byte)
- Records: `[length:varint, timestamp:8bytes, sequence:varint, data:bytes]*`

## Limitations

- **Read-only** - Inspector only reads, never modifies files
- **Point-in-time** - Shows state at inspection time, not live updates
- **No encryption** - Assumes files are unencrypted (test environment)

## See Also

- [ADR/storage/format-design.md](../storage/format-design.md) - Storage format specification
- [sloppy-sync.md](./sloppy-sync.md) - Uses inspection for validation
- [multi-instance.md](./multi-instance.md) - Common testing context
