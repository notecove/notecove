---
status: active
date: 2026-02-06
tags: [testing, playwright, e2e, multi-instance, sync, conflict]
---

# Multi-Instance Testing

Testing with two Electron instances sharing the same storage directory. Essential for verifying sync behavior, conflict resolution, and cross-instance coordination.

## When to Use

- Testing sync behavior between instances
- Verifying conflict resolution (concurrent edits)
- Testing cross-instance coordination (activity logs)
- Validating CRDT merge behavior
- Testing "same machine, different instances" scenarios

## How It Works

1. Create a shared storage directory
2. Launch two Electron instances with separate user data but same storage
3. Perform operations on both instances
4. Verify changes sync correctly

## Key Test Files

| File                                   | Description                         |
| -------------------------------------- | ----------------------------------- |
| `e2e/cross-instance-bugs.spec.ts`      | Bug reproduction with two instances |
| `e2e/multi-sd-cross-instance.spec.ts`  | Multi-SD cross-instance scenarios   |
| `e2e/task-cross-instance-sync.spec.ts` | Task sync between instances         |

## Pattern: Two Instance Setup

```typescript
import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

test.describe.serial('cross-instance sync', () => {
  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();

    // Shared storage, separate user data
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-shared-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-user1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-user2-${testId}-`));

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    // Launch first instance
    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'instance-01',
      },
      timeout: 120000,
    });

    // Launch second instance
    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'instance-02',
      },
      timeout: 120000,
    });

    window1 = await instance1.firstWindow({ timeout: 120000 });
    window2 = await instance2.firstWindow({ timeout: 120000 });

    // Wait for both to be ready
    await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window2.waitForSelector('.ProseMirror', { timeout: 30000 });
  });

  test.afterEach(async () => {
    // Close with timeout to prevent hanging
    const closeWithTimeout = async (instance, name) => {
      if (!instance) return;
      try {
        await Promise.race([
          instance.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
        ]);
      } catch (err) {
        console.error(`Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    // Clean up temp directories
    await rm(sharedStorageDir, { recursive: true, force: true });
    await rm(userDataDir1, { recursive: true, force: true });
    await rm(userDataDir2, { recursive: true, force: true });
  });

  test('note created in instance 1 appears in instance 2', async () => {
    // Create note in instance 1
    const note = await createNote(window1, sdId, folderId, 'Test Note');

    // Wait for sync (activity log polling)
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Verify in instance 2
    const notes = await listNotes(window2, sdId);
    expect(notes.some((n) => n.id === note.id)).toBe(true);
  });
});
```

## Key Considerations

### Sync Timing

Both instances poll for changes via activity logs. Default polling interval is ~1-2 seconds. Add appropriate waits:

```typescript
// Wait for ActivitySync to detect and process changes
await window1.waitForTimeout(5000);
await window2.waitForTimeout(5000);
```

### Instance Identification

Each instance needs a unique `INSTANCE_ID` environment variable for proper activity log separation:

```typescript
env: {
  INSTANCE_ID: 'instance-01',  // Unique per instance
}
```

### Console Logging

Attach console handlers to debug sync issues:

```typescript
instance1.on('console', (msg) => {
  console.log('[Instance1]:', msg.text());
});

window1.on('console', (msg) => {
  console.log('[Instance1 Renderer]:', msg.text());
});
```

## Use With Sloppy Sync

For more realistic cross-machine simulation, combine with FileSyncSimulator:

```typescript
import { FileSyncSimulator } from './utils/sync-simulator';

// Use separate SD directories with simulated sync
const sd1 = await mkdtemp(join(tmpdir(), 'sd1-'));
const sd2 = await mkdtemp(join(tmpdir(), 'sd2-'));

const simulator = new FileSyncSimulator(sd1, sd2, {
  syncDelayRange: [3000, 6000], // 3-6 second delays
  partialSyncProbability: 0.3, // 30% partial writes
});

await simulator.start();

// Instance 1 uses sd1, Instance 2 uses sd2
// Simulator syncs files between them with realistic delays
```

See [sloppy-sync.md](./sloppy-sync.md) for details.

## Limitations

- Still runs on same machine (no network partition simulation)
- File system operations are immediate (no cloud latency)
- Cannot test true offline scenarios

## See Also

- [sloppy-sync.md](./sloppy-sync.md) - Add realistic sync delays
- [crdt-inspection.md](./crdt-inspection.md) - Verify CRDT file integrity
