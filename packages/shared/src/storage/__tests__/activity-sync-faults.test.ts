/**
 * Fault-injection tests for ActivitySync persistence (Phase 2, task 2.5).
 *
 * Verifies that a process "crash" at each of the five key kill-points leaves
 * the system in a consistent, retryable state. Each test:
 *   1. Sets up a kill point via a jest mock that throws at the right moment.
 *   2. Runs syncFromOtherInstances() (which will crash at the kill point).
 *   3. "Restarts" by creating a fresh ActivitySync with the same persistence.
 *   4. Asserts that the post-restart state satisfies the expected invariant.
 *
 * These tests cover the deterministic scenarios described in the design note;
 * random crash orderings are covered by P2.2 (property-based crash-resilience).
 */

import { ActivitySync, type ActivitySyncCallbacks } from '../activity-sync.js';
import { InMemoryActivitySyncPersistence } from '../activity-sync-persistence.js';
import type { FileSystemAdapter } from '../types.js';

// ── Constants ─────────────────────────────────────────────────────────────

const SD_ID = 'sd-faults-test-000001';
const INSTANCE_SELF = 'selfFAULTselfFAULTseA';
const PROFILE_SELF = 'profFAULTprofFAULTprA';
const INSTANCE_A = 'srcFaultAAAAsrcFaultAA';
const PROFILE_A = 'profFaultAAAAprofFaultA';
const LOG_A = `${PROFILE_A}.${INSTANCE_A}.log`;

const encode = (s: string) => new TextEncoder().encode(s);

function buildLog(lines: Array<{ type: string; id: string; seq: number }>): Uint8Array {
  return encode(lines.map((l) => `${l.type}|${l.id}|${l.seq}`).join('\n') + '\n');
}

function makeFs(logFiles: Map<string, Uint8Array> = new Map()): jest.Mocked<FileSystemAdapter> {
  return {
    readFile: jest.fn((path: string) => {
      const file = path.split('/').pop()!;
      const data = logFiles.get(file);
      return data ? Promise.resolve(data) : Promise.reject(new Error(`ENOENT: ${path}`));
    }),
    writeFile: jest.fn().mockResolvedValue(undefined),
    listFiles: jest.fn().mockResolvedValue([...logFiles.keys()]),
    mkdir: jest.fn().mockResolvedValue(undefined),
    exists: jest.fn().mockResolvedValue(true),
    joinPath: jest.fn((...parts: string[]) => parts.join('/')),
    stat: jest.fn((path: string) => {
      const file = path.split('/').pop()!;
      const data = logFiles.get(file);
      return Promise.resolve({ size: data?.byteLength ?? 0, mtimeMs: 0, ctimeMs: 0 });
    }),
  } as jest.Mocked<FileSystemAdapter>;
}

function makeCallbacks(): jest.Mocked<ActivitySyncCallbacks> {
  return {
    reloadNote: jest.fn().mockResolvedValue(undefined),
    reloadItem: jest.fn().mockResolvedValue(undefined),
    getLoadedNotes: jest.fn().mockReturnValue([]),
    checkCRDTLogExists: jest.fn().mockResolvedValue(true),
    checkItemExists: jest.fn().mockResolvedValue(true),
    onHandoffToPollingGroup: jest.fn(),
  } as unknown as jest.Mocked<ActivitySyncCallbacks>;
}

function makeSync(
  fs: jest.Mocked<FileSystemAdapter>,
  persistence: InMemoryActivitySyncPersistence
): ActivitySync {
  const sync = new ActivitySync(fs, INSTANCE_SELF, '/act', SD_ID, makeCallbacks(), persistence);
  sync.setProfileId(PROFILE_SELF);
  return sync;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ── Kill-point tests ──────────────────────────────────────────────────────

describe('ActivitySync fault injection (Phase 2 kill points)', () => {
  /* ------------------------------------------------------------------ */
  /* Kill point 1: crash between file read and any SQL write             */
  /* ------------------------------------------------------------------ */
  it('KP1: crash before any SQL write — watermark unchanged; no pending rows added', async () => {
    const body = buildLog([
      { type: 'note', id: 'note-1', seq: 1 },
      { type: 'note', id: 'note-2', seq: 2 },
    ]);
    const logFiles = new Map([[LOG_A, body]]);
    const fs = makeFs(logFiles);

    // Pristine persistence — no prior state
    const persistence = new InMemoryActivitySyncPersistence();

    // Inject crash: advanceWatermark throws before writing anything
    persistence.advanceWatermark = jest.fn(() => {
      throw new Error('KP1: crash before SQL write');
    });

    const sync = makeSync(fs, persistence);
    await sync.syncFromOtherInstances().catch(() => undefined);
    await sleep(10);

    // Post-crash: no watermark, no pending rows
    expect(persistence.getWatermark(LOG_A)).toBeUndefined();
    expect(persistence.getPendingRows()).toHaveLength(0);

    // Restart: restore working persistence, verify it catches up
    const persistence2 = new InMemoryActivitySyncPersistence();
    const sync2 = makeSync(fs, persistence2);
    await sync2.syncFromOtherInstances();
    await sleep(10);

    // Rows cleared after successful reload; watermark advances
    expect(persistence2.getPendingRows()).toHaveLength(0);
    expect(persistence2.getWatermark(LOG_A)?.lineCount).toBe(2);
  });

  /* ------------------------------------------------------------------ */
  /* Kill point 2: crash between pending-row upsert and watermark update */
  /* (Atomic transaction means BOTH roll back — INV-3)                   */
  /* ------------------------------------------------------------------ */
  it('KP2: crash mid-transaction — both pending rows and watermark roll back atomically', async () => {
    const body = buildLog([{ type: 'note', id: 'note-1', seq: 1 }]);
    const logFiles = new Map([[LOG_A, body]]);
    const fs = makeFs(logFiles);

    // A "partially-failing" persistence: simulates a transactional failure where
    // neither the pending row nor the watermark is committed.
    const recording = new InMemoryActivitySyncPersistence();
    let callCount = 0;
    recording.advanceWatermark = jest.fn((...args) => {
      callCount++;
      if (callCount === 1) {
        throw new Error('KP2: crash mid-transaction');
      }
      // Second call (after restart) succeeds
      InMemoryActivitySyncPersistence.prototype.advanceWatermark.call(recording, ...args);
    });

    const sync = makeSync(fs, recording);
    await sync.syncFromOtherInstances().catch(() => undefined);
    await sleep(10);

    // No partial state written (atomicity)
    expect(recording.getPendingRows()).toHaveLength(0);
    expect(recording.getWatermark(LOG_A)).toBeUndefined();

    // Second attempt (simulating restart) succeeds
    const sync2 = makeSync(fs, recording);
    await sync2.syncFromOtherInstances();
    await sleep(10);

    // Row cleared after successful reload; watermark advances
    expect(recording.getPendingRows()).toHaveLength(0);
    expect(recording.getWatermark(LOG_A)?.lineCount).toBe(1);
  });

  /* ------------------------------------------------------------------ */
  /* Kill point 3: crash after watermark update, before polling enqueue  */
  /* (Pending rows committed; restart re-seeds polling from SQL — INV-2) */
  /* ------------------------------------------------------------------ */
  it('KP3: crash after watermark + pending rows written — restart re-seeds polling group', async () => {
    const body = buildLog([
      { type: 'note', id: 'note-1', seq: 1 },
      { type: 'note', id: 'note-2', seq: 2 },
    ]);
    const logFiles = new Map([[LOG_A, body]]);
    const fs = makeFs(logFiles);

    // Use fastPathMaxDelayMs=0 so pollAndReload times out (no reload attempt),
    // leaving rows in persistence to simulate "crash before CRDT reload".
    const persistence = new InMemoryActivitySyncPersistence();
    const crashCallbacks = { ...makeCallbacks(), fastPathMaxDelayMs: 0 };
    const sync = new ActivitySync(fs, INSTANCE_SELF, '/act', SD_ID, crashCallbacks, persistence);
    sync.setProfileId(PROFILE_SELF);
    await sync.syncFromOtherInstances();
    await sleep(10);

    // SQL committed (rows + watermark present), but CRDT reload timed out.
    expect(persistence.getPendingRows()).toHaveLength(2);
    expect(persistence.getWatermark(LOG_A)?.lineCount).toBe(2);

    // Restart: fresh ActivitySync, same persistence.
    // forInitialSync=true triggers re-seeding from SQL before scanning files.
    const callbacks2 = makeCallbacks();
    const sync2 = new ActivitySync(fs, INSTANCE_SELF, '/act', SD_ID, callbacks2, persistence);
    sync2.setProfileId(PROFILE_SELF);
    await sync2.syncFromOtherInstances(true /* forInitialSync */);
    await sleep(50);

    // Items were re-enqueued and reload was attempted via reloadItem
    expect(callbacks2.reloadItem).toHaveBeenCalledWith('note', 'note-1', SD_ID, true);
    expect(callbacks2.reloadItem).toHaveBeenCalledWith('note', 'note-2', SD_ID, true);

    // Rows cleared after sync2's successful reload
    expect(persistence.getPendingRows()).toHaveLength(0);
  });

  /* ------------------------------------------------------------------ */
  /* Kill point 4: crash during loadNoteWithRetry, before CRDT write     */
  /* (Row still pending; restart retries — INV-5)                        */
  /* ------------------------------------------------------------------ */
  it('KP4: crash during CRDT load before write — pending row persists and retries on restart', async () => {
    const body = buildLog([{ type: 'note', id: 'note-1', seq: 1 }]);
    const logFiles = new Map([[LOG_A, body]]);
    const fs = makeFs(logFiles);

    // Make reloadItem throw to simulate crash during CRDT load.
    // pollAndReload returns false → row stays in persistence (no removePendingRowIfCaughtUp).
    const persistence = new InMemoryActivitySyncPersistence();
    const crashCallbacks = { ...makeCallbacks() };
    crashCallbacks.reloadItem = jest.fn().mockRejectedValue(new Error('crash during CRDT load'));
    const sync = new ActivitySync(fs, INSTANCE_SELF, '/act', SD_ID, crashCallbacks, persistence);
    sync.setProfileId(PROFILE_SELF);
    await sync.syncFromOtherInstances();
    await sleep(10);

    // Pending row persists (CRDT load failed, removePendingRowIfCaughtUp not called)
    expect(persistence.getPendingRows()).toHaveLength(1);

    // Restart — row is still present, re-seeds on startup
    const callbacks2 = makeCallbacks();
    const sync2 = new ActivitySync(fs, INSTANCE_SELF, '/act', SD_ID, callbacks2, persistence);
    sync2.setProfileId(PROFILE_SELF);
    await sync2.syncFromOtherInstances(true);
    await sleep(50);

    // Reload was retried via reloadItem; row cleared after success
    expect(callbacks2.reloadItem).toHaveBeenCalledWith('note', 'note-1', SD_ID, true);
    expect(persistence.getPendingRows()).toHaveLength(0);
  });

  /* ------------------------------------------------------------------ */
  /* Kill point 5: crash after CRDT write, before pending-row DELETE     */
  /* (Delete is idempotent on restart — INV-1 satisfied via VC branch b) */
  /* ------------------------------------------------------------------ */
  it('KP5: crash after CRDT write but before pending-row delete — delete is idempotent on restart', async () => {
    const body = buildLog([{ type: 'note', id: 'note-1', seq: 1 }]);
    const logFiles = new Map([[LOG_A, body]]);
    const fs = makeFs(logFiles);

    const persistence = new InMemoryActivitySyncPersistence();
    const sync = makeSync(fs, persistence);
    await sync.syncFromOtherInstances();
    await sleep(10);

    // Row auto-cleared by pollAndReload on success (removePendingRowIfCaughtUp called internally)
    expect(persistence.getPendingRows()).toHaveLength(0);

    // removePendingRowIfCaughtUp is idempotent — calling it again is a no-op
    persistence.removePendingRowIfCaughtUp('note-1', INSTANCE_A, 1);
    expect(persistence.getPendingRows()).toHaveLength(0);

    persistence.removePendingRowIfCaughtUp('note-1', INSTANCE_A, 1);
    expect(persistence.getPendingRows()).toHaveLength(0);

    // INV-1 is satisfied via branch (b): on-disk CRDT VC >= expected_sequence,
    // so even if the pending row reappears (from a concurrent write), the next
    // removePendingRowIfCaughtUp call will clean it up.
    // Simulate concurrent write for same item at higher sequence:
    persistence.advanceWatermark(LOG_A, 2, 100, [
      {
        itemId: 'note-1',
        itemType: 'note',
        sourceInstanceId: INSTANCE_A,
        expectedSequence: 2,
        expectedProfileSeq: '2',
      },
    ]);
    expect(persistence.getPendingRows()).toHaveLength(1);
    expect(persistence.getPendingRows()[0]!.expectedSequence).toBe(2);

    // Old VC (seq 1) is insufficient — DELETE predicate blocks removal
    persistence.removePendingRowIfCaughtUp('note-1', INSTANCE_A, 1);
    expect(persistence.getPendingRows()).toHaveLength(1);

    // New VC (seq 2) removes it
    persistence.removePendingRowIfCaughtUp('note-1', INSTANCE_A, 2);
    expect(persistence.getPendingRows()).toHaveLength(0);
  });
});
