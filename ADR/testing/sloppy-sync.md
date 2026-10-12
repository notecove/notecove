---
status: active
date: 2026-02-06
tags: [testing, sync, simulation, cloud, partial-sync, e2e]
---

# Sloppy Sync (FileSyncSimulator)

Simulates unreliable cloud storage sync (like iCloud, Dropbox, Google Drive) between two storage directories. Essential for testing sync robustness under real-world conditions.

## When to Use

- Testing cross-machine sync scenarios
- Verifying handling of partial file writes
- Testing recovery from incomplete syncs
- Validating CRDT merge under delayed/out-of-order delivery
- Stress testing sync coordination

## How It Works

The `FileSyncSimulator` watches two separate storage directories and copies files between them with:

1. **Configurable delays** - 3-6 seconds default, simulating cloud upload/download time
2. **Partial sync** - 30% chance of writing incomplete file, completing later
3. **File-specific timing** - Activity logs sync faster than content
4. **Barrier mechanism** - Flush all pending syncs for deterministic testing

## Key Files

| File                                             | Description                      |
| ------------------------------------------------ | -------------------------------- |
| `e2e/utils/sync-simulator.ts`                    | FileSyncSimulator implementation |
| `e2e/utils/__tests__/sync-simulator.test.ts`     | Unit tests                       |
| `e2e/cross-machine-sync-deletion-sloppy.spec.ts` | E2E tests using sloppy sync      |
| `e2e/cross-machine-sync-file-simulator.spec.ts`  | File simulator tests             |

## Basic Usage

```typescript
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

// Create separate SD directories (simulating two machines)
const sd1 = await mkdtemp(join(tmpdir(), 'sd1-'));
const sd2 = await mkdtemp(join(tmpdir(), 'sd2-'));

// Create simulator with default config
const logger = new SimulatorLogger({ prefix: '[Sync]' });
const simulator = new FileSyncSimulator(sd1, sd2, {
  logger,
  syncDelayRange: [3000, 6000], // 3-6 second delays
  partialSyncProbability: 0.3, // 30% partial writes
});

// Start watching and syncing
await simulator.start();

// ... run tests ...

// Flush all pending syncs before assertions
await simulator.barrier();

// Stop and cleanup
await simulator.stop();
await rm(sd1, { recursive: true, force: true });
await rm(sd2, { recursive: true, force: true });
```

## Configuration Options

```typescript
interface FileSyncSimulatorConfig {
  // Delay range in milliseconds [min, max]
  syncDelayRange: [number, number]; // Default: [3000, 6000]

  // Probability of partial sync (0-1)
  partialSyncProbability: number; // Default: 0.3

  // File-specific delay overrides
  fileDelayOverrides: {
    // Activity logs sync fastest (coordination)
    activityLog: [number, number]; // Default: [200, 500]
    // CRDT logs need to arrive before ActivitySync polls
    crdtLog: [number, number]; // Default: [500, 1500]
  };

  // Logger for debugging
  logger: SimulatorLogger;
}
```

## Barrier Mechanism

The `barrier()` method ensures all pending syncs complete before continuing:

```typescript
// Create note on instance 1 (writes to sd1)
await createNote(window1, sdId, folderId, 'Test Note');

// Wait for human-like delays
await window1.waitForTimeout(2000);

// Flush all pending syncs - ensures files reach sd2
await simulator.barrier();

// Now safe to verify on instance 2
const notes = await listNotes(window2, sdId);
expect(notes.length).toBe(1);
```

### What barrier() Does

1. **Flush scheduled syncs** - Execute all pending delayed syncs immediately
2. **Complete partial syncs** - Finish any incomplete file writes
3. **Final poll** - Catch any new changes
4. **Wait for quiescence** - Ensure no more operations pending

## Partial Sync Simulation

Simulates real cloud sync behavior where files may arrive incomplete:

```typescript
// With 30% probability, a file sync will:
// 1. Write only first 50-80% of file content
// 2. Schedule completion after another delay
// 3. Complete the full write later

// This tests that the app handles:
// - Truncated CRDT logs
// - Incomplete activity logs
// - Partial metadata files
```

Caveats:

- The simulator echoes a partial copy back to the file's origin through its change detection. A
  file that is rewritten once under partial syncing and never again can stay cut short on both
  sides. Files under 2 bytes are never split. Use `setPartialSyncProbability()` to sync static
  files (keys, SD markers) whole and enable partial writes only for the edits under test.
- `e2e/encrypted-sd-sync.spec.ts` shows the pattern for encrypted SDs.

## Debugging Sync Issues

Enable verbose logging:

```typescript
const simulator = new FileSyncSimulator(sd1, sd2, {
  logger: new SimulatorLogger({
    prefix: '[Sync]',
    enabled: true,
    verbose: true, // Log every file operation
  }),
});
```

Environment variable for extra debug info:

```bash
DEBUG_SYNC=1 pnpm test:e2e cross-machine-sync-deletion-sloppy.spec.ts
```

## Inspection Utilities

The sync-simulator module also provides inspection tools:

```typescript
import { inspectSDContents, formatSDContents, waitForSDSync } from './utils/sync-simulator';

// Inspect what's in an SD directory
const contents = await inspectSDContents(sd1);
console.log(formatSDContents(contents));
// Output:
// SD: /tmp/sd1-xxx
// Total files: 15
// Notes:
//   - 5Xwulp...
//     Log files: 3 (1024 bytes)
//     Snapshots: 1

// Wait for two SDs to have matching content
await waitForSDSync(sd1, sd2, {
  timeout: 60000,
  checkFolderLogs: true,
});
```

## Test Patterns

### Deletion Sync with Sloppy Conditions

```typescript
test('note deletion syncs under sloppy conditions', async () => {
  // Create and wait for sync
  const note = await createNote(window1, sdId, folderId, 'To Delete');
  await simulator.barrier();

  // Verify exists on instance 2
  let notes = await listNotes(window2, sdId);
  expect(notes.some((n) => n.id === note.id)).toBe(true);

  // Delete on instance 1
  await deleteNote(window1, note.id);

  // Barrier ensures deletion log syncs
  await simulator.barrier();

  // Verify deleted on instance 2
  notes = await listNotes(window2, sdId);
  expect(notes.some((n) => n.id === note.id)).toBe(false);
});
```

### Content Edit Sync

```typescript
test('content edits sync through sloppy sync', async () => {
  const note = await createNote(window1, sdId, folderId, 'Edit Me');
  await simulator.barrier();

  // Type in instance 1
  await window1.locator('.ProseMirror').type('Hello from instance 1');

  // Wait for CRDT writes + sync
  await window1.waitForTimeout(2000);
  await simulator.barrier();

  // Open same note in instance 2 and verify content
  await openNote(window2, note.id);
  const content = await window2.locator('.ProseMirror').textContent();
  expect(content).toContain('Hello from instance 1');
});
```

## Limitations

- **Same machine** - Still runs locally, just with simulated delays
- **No network partitions** - Cannot simulate offline → online transitions
- **Probabilistic** - Tests with partial sync are inherently somewhat flaky
- **File-level only** - Doesn't simulate byte-level corruption

## Best Practices

1. **Always use barrier()** before assertions
2. **Add generous waits** after operations (2-5 seconds)
3. **Use deterministic seed** for reproducible partial sync behavior
4. **Log extensively** when debugging flaky tests
5. **Mark inherently flaky tests** as such in test name/description

## See Also

- [multi-instance.md](./multi-instance.md) - Two instance setup pattern
- [crdt-inspection.md](./crdt-inspection.md) - Verify CRDT file integrity after sync
