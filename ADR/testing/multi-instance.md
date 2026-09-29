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

## Pattern: Two Instance Setup (using shared fixtures)

Use the `launchInstance` fixture from `./fixtures` — it handles Electron launch, user-data-dir creation, close-with-timeout, and cleanup automatically.

### Shared Storage (same-machine sync)

```typescript
import { test, expect } from './fixtures';

test('note created in instance 1 appears in instance 2', async ({ launchInstance, storageDir }) => {
  // Both instances share the same storage directory
  const inst1 = await launchInstance({ name: 'inst1', storageDir });
  const inst2 = await launchInstance({ name: 'inst2', storageDir });

  // Create note in instance 1
  const note = await createNote(inst1.window, sdId, folderId, 'Test Note');

  // Verify in instance 2 using retrying assertion (handles sync wait)
  await expect(() => {
    return listNotes(inst2.window, sdId).then((notes) =>
      expect(notes.some((n) => n.id === note.id)).toBe(true)
    );
  }).toPass({ timeout: 15000 });
});
```

### Separate Storage with FileSyncSimulator (cross-machine sync)

```typescript
import { test, expect } from './fixtures';
import { mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { FileSyncSimulator } from './utils/sync-simulator';

test('syncs across machines', async ({ launchInstance }) => {
  const sd1 = mkdtempSync(join(tmpdir(), 'sd1-'));
  const sd2 = mkdtempSync(join(tmpdir(), 'sd2-'));

  const inst1 = await launchInstance({ name: 'inst1', storageDir: sd1 });
  const inst2 = await launchInstance({ name: 'inst2', storageDir: sd2 });

  const simulator = new FileSyncSimulator(sd1, sd2);
  await simulator.start();

  try {
    // ... test logic
  } finally {
    await simulator.stop();
    rmSync(sd1, { recursive: true, force: true });
    rmSync(sd2, { recursive: true, force: true });
  }
});
```

### What `launchInstance` handles for you

- Creates a temp `userDataDir` (cleaned up automatically)
- Sets `NODE_ENV: 'test'`, `E2E_HEADLESS: '1'`
- Sets `INSTANCE_ID` from `options.name`
- Sets `TEST_STORAGE_DIR` from `options.storageDir`
- Launches Electron with `MAIN_PATH` and `--user-data-dir=...`
- Returns `{ app: ElectronApplication, window: Page, userDataDir: string }`
- Closes app with timeout on test teardown
- Clears macOS saved state

### What you still handle

- SD directory creation/cleanup for multi-SD tests
- FileSyncSimulator lifecycle
- Test data setup (creating notes, folders, etc.)
- App-ready waits (`waitForEditorReady`, etc.)

## Key Considerations

### Sync Timing

Both instances poll for changes via activity logs. Default polling interval is ~1-2 seconds. **Use retrying assertions instead of fixed waits:**

```typescript
// GOOD: Retrying assertion handles sync timing
await expect(() => {
  return listNotes(inst2.window, sdId).then((notes) =>
    expect(notes.some((n) => n.id === note.id)).toBe(true)
  );
}).toPass({ timeout: 15000 });

// BAD: Fixed delay
await inst2.window.waitForTimeout(5000);
const notes = await listNotes(inst2.window, sdId);
expect(notes.some((n) => n.id === note.id)).toBe(true);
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

## Known Issues

### Same-kernel concurrent native-API race (macOS 26.x / Tahoe)

When two Electron instances on the **same machine** both invoke a real native
OS API (e.g. MultipeerConnectivity discovery/sync in `e2e/nearby-sync.spec.ts`)
at the **exact same instant** via `Promise.all`, macOS 26.x (Tahoe) has been
observed to deterministically SIGKILL one of the two Electron processes with
no crash report. Confirmed via bisection:

- Two plain Electron instances with no native calls → never triggers it
- Only one instance making the native call → never triggers it
- Both instances making the native call, staggered by a few seconds instead
  of concurrently → never triggers it
- `--disable-gpu` does not help

This matches the unresolved upstream issue
[electron/electron#49261](https://github.com/electron/electron/issues/49261)
(closed for lack of a minimal repro, no fix or workaround identified).

**This is a test-harness artifact, not a production risk.** Real-world usage
of any feature built on cross-device native APIs (e.g. Nearby Sync) is always
between two _separate_ physical Macs — separate kernels — which cannot
exhibit a same-kernel concurrent-syscall race regardless of timing. Only our
test harness runs "two devices" as two processes on one kernel.

**If you write a two-instance test that calls a real native OS API on both
instances**, stagger the calls (call instance 1, wait ~3s, then call
instance 2) instead of `Promise.all`. See the `startStaggered` helper and the
top-of-describe comment in `e2e/nearby-sync.spec.ts` for a worked example.
This also better reflects real (unsynchronized, cross-machine) usage than an
artificial simultaneous worst case.

## See Also

- [sloppy-sync.md](./sloppy-sync.md) - Add realistic sync delays
- [crdt-inspection.md](./crdt-inspection.md) - Verify CRDT file integrity
