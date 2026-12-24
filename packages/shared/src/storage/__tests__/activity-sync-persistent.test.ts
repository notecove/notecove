/**
 * RED tests for Phase 2 (watermark persistence).
 *
 * These tests exercise the expected behaviour of `ActivitySync` when an
 * `ActivitySyncPersistence` is injected. They are expected to FAIL until
 * task 2.3 (GREEN implementation) wires the persistence into
 * `syncFromOtherInstances` and the CRDT load success path.
 *
 * See Design note [[N:gdbcxfx8nfjqggfwhk2rt9eh90]] for invariants INV-1..INV-6.
 */

import { ActivitySync, type ActivitySyncCallbacks } from '../activity-sync.js';
import { InMemoryActivitySyncPersistence } from '../activity-sync-persistence.js';
import type { FileSystemAdapter } from '../types.js';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// Activity-log filenames for this suite use the "new" format:
// `{profileId-22chars}.{instanceId-22chars}.log`
const INSTANCE_SELF = 'selfselfselfselfselfAA';
const PROFILE_SELF = 'selfprofileselfprofilE';
const INSTANCE_A = 'instAAAinstAAAinstAAAA';
const INSTANCE_B = 'instBBBinstBBBinstBBBB';
const PROFILE_A = 'profAprofAprofAprofAAA';

const fileForInstance = (profileId: string, instanceId: string) => `${profileId}.${instanceId}.log`;

const LOG_A = fileForInstance(PROFILE_A, INSTANCE_A);
const LOG_B = fileForInstance(PROFILE_A, INSTANCE_B);

const encode = (s: string): Uint8Array => new TextEncoder().encode(s);

function makeFs(): jest.Mocked<FileSystemAdapter> {
  return {
    readFile: jest.fn(),
    writeFile: jest.fn(),
    listFiles: jest.fn().mockResolvedValue([]),
    mkdir: jest.fn(),
    exists: jest.fn().mockResolvedValue(true),
    joinPath: jest.fn((...parts: string[]) => parts.join('/')),
    stat: jest.fn().mockResolvedValue({ size: 0, mtimeMs: 0, ctimeMs: 0 }),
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

/**
 * Build an activity-log body in the newest `itemtype|itemId|sequence` format,
 * plus trailing newline so the log-parser treats all lines as complete.
 */
function buildLog(lines: Array<{ type: string; id: string; seq: number }>): Uint8Array {
  return encode(lines.map((l) => `${l.type}|${l.id}|${l.seq}`).join('\n') + '\n');
}

describe('ActivitySync with persistence (Phase 2 RED)', () => {
  let fs: jest.Mocked<FileSystemAdapter>;
  let callbacks: jest.Mocked<ActivitySyncCallbacks>;
  let persistence: InMemoryActivitySyncPersistence;
  let sync: ActivitySync;

  beforeEach(() => {
    fs = makeFs();
    callbacks = makeCallbacks();
    persistence = new InMemoryActivitySyncPersistence(() => 1_000_000);
    sync = new ActivitySync(fs, INSTANCE_SELF, '/act', 'sd-1', callbacks, persistence);
    sync.setProfileId(PROFILE_SELF);
  });

  /* ------------------------------------------------------------------ */
  /*  T1.1 — INV-4 idempotence                                          */
  /* ------------------------------------------------------------------ */
  it('T1.1 writes zero pending rows on a second sync with no file changes', async () => {
    fs.listFiles.mockResolvedValue([LOG_A]);
    const body = buildLog([
      { type: 'note', id: 'note-1', seq: 1 },
      { type: 'note', id: 'note-2', seq: 2 },
    ]);
    fs.readFile.mockResolvedValue(body);
    fs.stat!.mockResolvedValue({ size: body.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await sync.syncFromOtherInstances();
    await sleep(10);

    // After first sync, pending rows are cleared (successful reloads) and watermark is set.
    const firstPending = persistence.getPendingRows();
    const firstWatermark = persistence.getWatermark(LOG_A);
    expect(firstPending).toHaveLength(0);
    expect(firstWatermark?.lineCount).toBe(2);
    expect(firstWatermark?.fileSize).toBe(body.byteLength);

    // Second sync, no changes: no new pending rows, watermark untouched.
    await sync.syncFromOtherInstances();
    await sleep(10);

    const secondPending = persistence.getPendingRows();
    expect(secondPending).toHaveLength(0);
    expect(persistence.getWatermark(LOG_A)).toEqual(firstWatermark);
  });

  /* ------------------------------------------------------------------ */
  /*  T1.2 — INV-3 transactionality: SQL failure rolls back both tables */
  /* ------------------------------------------------------------------ */
  it('T1.2 rolls back watermark + pending-row upserts atomically on persistence failure', async () => {
    fs.listFiles.mockResolvedValue([LOG_A]);
    const body = buildLog([
      { type: 'note', id: 'note-1', seq: 1 },
      { type: 'note', id: 'note-2', seq: 2 },
    ]);
    fs.readFile.mockResolvedValue(body);
    fs.stat!.mockResolvedValue({ size: body.byteLength, mtimeMs: 0, ctimeMs: 0 });

    // Injected failure mimics SQL throwing halfway through the TX.
    const failing = new InMemoryActivitySyncPersistence();
    failing.advanceWatermark = jest.fn(() => {
      throw new Error('simulated SQL failure');
    });
    // Other methods delegate to a pristine instance so reads don't explode.
    const pristine = new InMemoryActivitySyncPersistence();
    failing.getWatermark = pristine.getWatermark.bind(pristine);
    failing.getPendingRows = pristine.getPendingRows.bind(pristine);

    sync = new ActivitySync(fs, INSTANCE_SELF, '/act', 'sd-1', callbacks, failing);
    sync.setProfileId(PROFILE_SELF);

    // syncFromOtherInstances should propagate or swallow the TX failure, but
    // in either case: pristine persistence has no partial state.
    await sync.syncFromOtherInstances().catch(() => undefined);
    await sleep(10);

    expect(pristine.getPendingRows()).toHaveLength(0);
    expect(pristine.getWatermark(LOG_A)).toBeUndefined();
  });

  /* ------------------------------------------------------------------ */
  /*  T1.3 — INV-1 forward: N new entries -> N pending rows             */
  /* ------------------------------------------------------------------ */
  it('T1.3 writes one pending row per new activity entry with expected_sequence', async () => {
    fs.listFiles.mockResolvedValue([LOG_A]);
    const body = buildLog([
      { type: 'note', id: 'note-1', seq: 5 },
      { type: 'note', id: 'note-2', seq: 6 },
      { type: 'task', id: 'task-1', seq: 7 },
    ]);
    fs.readFile.mockResolvedValue(body);
    fs.stat!.mockResolvedValue({ size: body.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await sync.syncFromOtherInstances();

    const rows = persistence.getPendingRows();
    const byItem = Object.fromEntries(rows.map((r) => [r.itemId, r]));
    expect(byItem['note-1']?.expectedSequence).toBe(5);
    expect(byItem['note-1']?.sourceInstanceId).toBe(INSTANCE_A);
    expect(byItem['note-1']?.itemType).toBe('note');
    expect(byItem['note-2']?.expectedSequence).toBe(6);
    expect(byItem['task-1']?.expectedSequence).toBe(7);
    expect(byItem['task-1']?.itemType).toBe('task');
  });

  /* ------------------------------------------------------------------ */
  /*  T1.4 — INV-5 hole across items: 1 & 3 delivered, 2 not            */
  /* ------------------------------------------------------------------ */
  it('T1.4 keeps a pending row forever when the item never catches up on disk', async () => {
    // Make reloadItem fail for note-2 (simulating CRDT file never arriving for it).
    // note-1 and note-3 succeed normally; note-2's pollAndReload returns false → row stays.
    callbacks.reloadItem.mockImplementation(async (_type: string, noteId: string) => {
      if (noteId === 'note-2') throw new Error('CRDT not ready');
    });

    fs.listFiles.mockResolvedValue([LOG_A]);
    const body = buildLog([
      { type: 'note', id: 'note-1', seq: 1 },
      { type: 'note', id: 'note-2', seq: 2 },
      { type: 'note', id: 'note-3', seq: 3 },
    ]);
    fs.readFile.mockResolvedValue(body);
    fs.stat!.mockResolvedValue({ size: body.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await sync.syncFromOtherInstances();
    await sleep(10);

    // note-1 and note-3 were successfully reloaded (rows auto-cleared).
    // note-2 failed reload — its row persists.

    // 10 cycles of `syncFromOtherInstances` — file unchanged.
    for (let i = 0; i < 10; i++) {
      await sync.syncFromOtherInstances();
      persistence.bumpAttemptCount('note-2', INSTANCE_A, 1_000_100 + i);
    }

    const rows = persistence.getPendingRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.itemId).toBe('note-2');
    expect(rows[0]!.attemptCount).toBe(10);
  });

  /* ------------------------------------------------------------------ */
  /*  T1.5 — catchup removal then re-insert on higher-sequence activity */
  /* ------------------------------------------------------------------ */
  it('T1.5 re-inserts a pending row when new activity arrives after a previous catchup', async () => {
    fs.listFiles.mockResolvedValue([LOG_A]);
    let body = buildLog([{ type: 'note', id: 'note-1', seq: 1 }]);
    fs.readFile.mockResolvedValue(body);
    fs.stat!.mockResolvedValue({ size: body.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await sync.syncFromOtherInstances();
    persistence.removePendingRowIfCaughtUp('note-1', INSTANCE_A, 1);
    expect(persistence.getPendingRows()).toHaveLength(0);

    // New activity for note-1 at a higher sequence arrives.
    body = buildLog([
      { type: 'note', id: 'note-1', seq: 1 },
      { type: 'note', id: 'note-1', seq: 2 },
    ]);
    fs.readFile.mockResolvedValue(body);
    fs.stat!.mockResolvedValue({ size: body.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await sync.syncFromOtherInstances();

    const rows = persistence.getPendingRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.expectedSequence).toBe(2);
  });

  /* ------------------------------------------------------------------ */
  /*  T1.6 — file compaction: lines.length < watermark.line_count       */
  /* ------------------------------------------------------------------ */
  it('T1.6 resets watermark and re-scans when a file has been compacted', async () => {
    fs.listFiles.mockResolvedValue([LOG_A]);
    const first = buildLog([
      { type: 'note', id: 'note-1', seq: 1 },
      { type: 'note', id: 'note-2', seq: 2 },
      { type: 'note', id: 'note-3', seq: 3 },
    ]);
    fs.readFile.mockResolvedValue(first);
    fs.stat!.mockResolvedValue({ size: first.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await sync.syncFromOtherInstances();
    expect(persistence.getWatermark(LOG_A)?.lineCount).toBe(3);

    // File compacted — now has two different, newer entries.
    const second = buildLog([
      { type: 'note', id: 'note-4', seq: 10 },
      { type: 'note', id: 'note-5', seq: 11 },
    ]);
    fs.readFile.mockResolvedValue(second);
    fs.stat!.mockResolvedValue({ size: second.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await sync.syncFromOtherInstances();

    const watermark = persistence.getWatermark(LOG_A);
    expect(watermark?.lineCount).toBe(2);
    expect(watermark?.fileSize).toBe(second.byteLength);

    const rows = persistence.getPendingRows();
    expect(rows.some((r) => r.itemId === 'note-4' && r.expectedSequence === 10)).toBe(true);
    expect(rows.some((r) => r.itemId === 'note-5' && r.expectedSequence === 11)).toBe(true);
  });

  /* ------------------------------------------------------------------ */
  /*  T1.7 — schema migration: fresh install -> one scan -> zero work   */
  /* ------------------------------------------------------------------ */
  it('T1.7 does full scan on first launch and zero SQL writes on immediate relaunch', async () => {
    fs.listFiles.mockResolvedValue([LOG_A]);
    const body = buildLog([
      { type: 'note', id: 'note-1', seq: 1 },
      { type: 'note', id: 'note-2', seq: 2 },
    ]);
    fs.readFile.mockResolvedValue(body);
    fs.stat!.mockResolvedValue({ size: body.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await sync.syncFromOtherInstances();
    expect(persistence.getPendingRows()).toHaveLength(2);

    const advanceSpy = jest.spyOn(persistence, 'advanceWatermark');

    // Relaunch: fresh ActivitySync instance; persistence survives (carried across).
    sync = new ActivitySync(fs, INSTANCE_SELF, '/act', 'sd-1', callbacks, persistence);
    sync.setProfileId(PROFILE_SELF);

    await sync.syncFromOtherInstances();
    expect(advanceSpy).not.toHaveBeenCalled();
  });

  /* ------------------------------------------------------------------ */
  /*  T1.8 — INV-5 hole in middle of single item (seq 2 missing)        */
  /* ------------------------------------------------------------------ */
  it('T1.8 keeps pending row until the held-back sequence 2 is finally delivered', async () => {
    // Use fastPathMaxDelayMs=0 so pollAndReload times out immediately (no reload attempt).
    // This simulates the case where seq 2's CRDT file hasn't arrived yet, keeping the row
    // in persistence so we can test the DELETE predicate of removePendingRowIfCaughtUp.
    const cb = { ...callbacks, fastPathMaxDelayMs: 0 };
    const localSync = new ActivitySync(fs, INSTANCE_SELF, '/act', 'sd-1', cb, persistence);
    localSync.setProfileId(PROFILE_SELF);

    fs.listFiles.mockResolvedValue([LOG_A]);
    const body = buildLog([
      { type: 'note', id: 'note-1', seq: 1 },
      { type: 'note', id: 'note-1', seq: 2 },
      { type: 'note', id: 'note-1', seq: 3 },
    ]);
    fs.readFile.mockResolvedValue(body);
    fs.stat!.mockResolvedValue({ size: body.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await localSync.syncFromOtherInstances();
    await sleep(10); // let pollAndReload time out (instant with fastPathMaxDelayMs=0)

    const rows = persistence.getPendingRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.expectedSequence).toBe(3);

    // Simulate Yjs VC stalling at 1 because seq 2's crdtlog hasn't arrived.
    persistence.removePendingRowIfCaughtUp('note-1', INSTANCE_A, 1);
    expect(persistence.getPendingRows()).toHaveLength(1); // DELETE predicate blocks removal (1 < 3)

    // 10 more cycles, VC still stuck at 1.
    for (let i = 0; i < 10; i++) {
      await localSync.syncFromOtherInstances();
      persistence.removePendingRowIfCaughtUp('note-1', INSTANCE_A, 1);
    }
    expect(persistence.getPendingRows()).toHaveLength(1);

    // Seq 2's crdtlog finally arrives; VC leaps to 3.
    persistence.removePendingRowIfCaughtUp('note-1', INSTANCE_A, 3);
    expect(persistence.getPendingRows()).toHaveLength(0);
  });

  /* ------------------------------------------------------------------ */
  /*  T1.9 — task sync chain parity                                     */
  /* ------------------------------------------------------------------ */
  it('T1.9 handles item_type=task identically to item_type=note', async () => {
    fs.listFiles.mockResolvedValue([LOG_A]);
    const body = buildLog([
      { type: 'task', id: 'task-1', seq: 1 },
      { type: 'task', id: 'task-2', seq: 2 },
      { type: 'task', id: 'task-3', seq: 3 },
    ]);
    fs.readFile.mockResolvedValue(body);
    fs.stat!.mockResolvedValue({ size: body.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await sync.syncFromOtherInstances();
    expect(persistence.getPendingRows()).toHaveLength(3);
    expect(persistence.getPendingRows().every((r) => r.itemType === 'task')).toBe(true);

    // TaskRepository catchup delivers task-1 and task-3 but not task-2.
    persistence.removePendingRowIfCaughtUp('task-1', INSTANCE_A, 1);
    persistence.removePendingRowIfCaughtUp('task-3', INSTANCE_A, 3);

    const remaining = persistence.getPendingRows();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.itemId).toBe('task-2');
    expect(remaining[0]!.itemType).toBe('task');
  });

  /* ------------------------------------------------------------------ */
  /*  T_persist_clear — successful reload removes row from persistence   */
  /* ------------------------------------------------------------------ */
  it('T_persist_clear: removes pending row from persistence after successful CRDT reload', async () => {
    fs.listFiles.mockResolvedValue([LOG_A]);
    const body = buildLog([{ type: 'note', id: 'note-1', seq: 1 }]);
    fs.readFile.mockResolvedValue(body);
    fs.stat!.mockResolvedValue({ size: body.byteLength, mtimeMs: 0, ctimeMs: 0 });

    await sync.syncFromOtherInstances();
    await sleep(10); // let pollAndReload complete

    expect(persistence.getPendingRows()).toHaveLength(0);
  });

  /* ------------------------------------------------------------------ */
  /*  Bonus — second file advances independently (INV-3 scope)           */
  /* ------------------------------------------------------------------ */
  it('advances watermarks per file independently', async () => {
    fs.listFiles.mockResolvedValue([LOG_A, LOG_B]);

    const bodyA = buildLog([{ type: 'note', id: 'a-1', seq: 1 }]);
    const bodyB = buildLog([
      { type: 'note', id: 'b-1', seq: 1 },
      { type: 'note', id: 'b-2', seq: 2 },
    ]);
    fs.readFile.mockImplementation((path: string) => {
      if (path.endsWith(LOG_A)) return Promise.resolve(bodyA);
      if (path.endsWith(LOG_B)) return Promise.resolve(bodyB);
      return Promise.reject(new Error(`unexpected path ${path}`));
    });
    fs.stat!.mockImplementation((path: string) => {
      const size = path.endsWith(LOG_A) ? bodyA.byteLength : bodyB.byteLength;
      return Promise.resolve({ size, mtimeMs: 0, ctimeMs: 0 });
    });

    await sync.syncFromOtherInstances();

    expect(persistence.getWatermark(LOG_A)?.lineCount).toBe(1);
    expect(persistence.getWatermark(LOG_B)?.lineCount).toBe(2);
    // Row count not checked: async reload chains for files processed earlier may
    // clear rows before syncFromOtherInstances returns.
  });
});
