/**
 * Sloppy-sync integration tests for ActivitySync persistence (Phase 2, task 2.6).
 *
 * Scenarios A-D from the design note [[N:gdbcxfx8nfjqggfwhk2rt9eh90]].
 *
 * These are integration tests (not Playwright e2e) because:
 * - They need direct SQL inspection of pending_item_sync
 * - They test ActivitySync + SqliteActivitySyncPersistence in isolation
 * - CRDT delivery is simulated via removePendingRowIfCaughtUp
 *
 * "Sloppy" here means the activity-log files arrive in chunks (partial delivery),
 * mirroring iCloud behaviour where files sync incrementally.
 */

import { mkdtempSync, writeFileSync, rmSync, readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import BetterSqlite3 from 'better-sqlite3';
import { ActivitySync, type ActivitySyncCallbacks } from '@notecove/shared';
import { SqliteActivitySyncPersistence } from '../database/activity-sync-persistence-repository.js';

// ── Constants ──────────────────────────────────────────────────────────────

const SD_ID = 'sd-sloppy-test-00000001';
const INSTANCE_SELF = 'selfSLOPselfSLOPself1';
const PROFILE_SELF = 'profSLOPprofSLOPprof1';
const INSTANCE_A = 'srcSloppyAAAsrcSloppyA';
const INSTANCE_B = 'srcSloppyBBBsrcSloppyB';
const PROFILE_A = 'profSloppyAAAAAAAAAAAA';

// ── Helpers ────────────────────────────────────────────────────────────────

function createDb(): BetterSqlite3.Database {
  const db = new BetterSqlite3(':memory:');
  db.exec(`
    CREATE TABLE IF NOT EXISTS activity_sync_watermark (
      sd_id      TEXT NOT NULL,
      file       TEXT NOT NULL,
      line_count INTEGER NOT NULL,
      file_size  INTEGER NOT NULL,
      updated_ts INTEGER NOT NULL,
      PRIMARY KEY (sd_id, file)
    );
    CREATE TABLE IF NOT EXISTS pending_item_sync (
      sd_id               TEXT NOT NULL,
      item_id             TEXT NOT NULL,
      item_type           TEXT NOT NULL
                            CHECK (item_type IN
                              ('note','task','folder','project','virtual-folder','reference','chat-channel')),
      source_instance_id  TEXT NOT NULL,
      expected_sequence   INTEGER NOT NULL,
      expected_profile_seq TEXT NOT NULL DEFAULT '',
      first_seen_ts       INTEGER NOT NULL,
      last_attempt_ts     INTEGER,
      attempt_count       INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (sd_id, item_id, source_instance_id)
    );
    CREATE INDEX IF NOT EXISTS idx_pending_item_sync_sd ON pending_item_sync(sd_id);
  `);
  return db;
}

interface ActivityDir {
  path: string;
  cleanup: () => void;
}

function createActivityDir(): ActivityDir {
  const path = mkdtempSync(join(tmpdir(), 'nc-sloppy-act-'));
  return {
    path,
    cleanup: () => rmSync(path, { recursive: true, force: true }),
  };
}

/** Write N activity-log lines to a file, returning the filename */
function writeActivityLog(
  dir: string,
  profileId: string,
  instanceId: string,
  lines: Array<{ type: string; id: string; seq: number }>
): string {
  const filename = `${profileId}.${instanceId}.log`;
  const content = lines.map((l) => `${l.type}|${l.id}|${l.seq}`).join('\n') + '\n';
  writeFileSync(join(dir, filename), content);
  return filename;
}

function makeFs(activityDir: string) {
  return {
    readFile: (path: string) => {
      try {
        return Promise.resolve(readFileSync(path));
      } catch {
        return Promise.reject(new Error(`ENOENT: ${path}`));
      }
    },
    writeFile: jest.fn().mockResolvedValue(undefined),
    listFiles: jest.fn(() => {
      try {
        return Promise.resolve(readdirSync(activityDir));
      } catch {
        return Promise.resolve([]);
      }
    }),
    mkdir: jest.fn().mockResolvedValue(undefined),
    exists: jest.fn().mockResolvedValue(true),
    joinPath: (...parts: string[]) => join(...parts),
    stat: (path: string) => {
      try {
        const s = statSync(path);
        return Promise.resolve({ size: s.size, mtimeMs: s.mtimeMs, ctimeMs: s.ctimeMs });
      } catch {
        return Promise.resolve({ size: 0, mtimeMs: 0, ctimeMs: 0 });
      }
    },
  };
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
  activityDir: string,
  db: BetterSqlite3.Database,
  callbacks: ActivitySyncCallbacks
): ActivitySync {
  const persistence = new SqliteActivitySyncPersistence(db, SD_ID);
  const fs = makeFs(activityDir);
  const sync = new ActivitySync(
    fs as any,
    INSTANCE_SELF,
    activityDir,
    SD_ID,
    callbacks,
    persistence
  );
  sync.setProfileId(PROFILE_SELF);
  return sync;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ── Scenario A: staggered delivery ─────────────────────────────────────────

describe('Scenario A: staggered delivery — 100 notes across restart cycles', () => {
  let dir: ActivityDir;
  let db: BetterSqlite3.Database;

  beforeEach(() => {
    dir = createActivityDir();
    db = createDb();
  });

  afterEach(() => {
    dir.cleanup();
    db.close();
  });

  it('A.1: all 100 notes reach pending after staggered file delivery', async () => {
    // Write 100 note entries in 3 chunks (simulating iCloud delivering file incrementally)
    const allNotes = Array.from({ length: 100 }, (_, i) => ({
      type: 'note' as const,
      id: `note${String(i).padStart(4, '0')}aaaaaa`,
      seq: i + 1,
    }));

    // Chunk 1 (33 notes) — first delivery
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, allNotes.slice(0, 33));

    const sync1 = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync1.syncFromOtherInstances();
    await sleep(10);

    const after33 = db
      .prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?')
      .get(SD_ID) as { n: number };
    expect(after33.n).toBe(33);

    // Chunk 2 (33 more) — file grows, simulate restart
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, allNotes.slice(0, 66));
    const sync2 = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync2.syncFromOtherInstances();
    await sleep(10);

    const after66 = db
      .prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?')
      .get(SD_ID) as { n: number };
    expect(after66.n).toBe(66);

    // Chunk 3 (remaining 34) — final delivery, second restart
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, allNotes);
    const sync3 = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync3.syncFromOtherInstances();
    await sleep(10);

    const after100 = db
      .prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?')
      .get(SD_ID) as { n: number };
    expect(after100.n).toBe(100);
  });

  it('A.2: pending_item_sync empty after all CRDTs delivered', async () => {
    const allNotes = Array.from({ length: 100 }, (_, i) => ({
      type: 'note' as const,
      id: `note${String(i).padStart(4, '0')}bbbbbb`,
      seq: i + 1,
    }));
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, allNotes);

    const sync = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync.syncFromOtherInstances();
    await sleep(10);

    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(100);

    // Simulate CRDT delivery for all 100 notes
    const persistence = new SqliteActivitySyncPersistence(db, SD_ID);
    for (const note of allNotes) {
      persistence.removePendingRowIfCaughtUp(note.id, INSTANCE_A, note.seq);
    }

    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(0);
  });

  it('A.3: third restart after full delivery makes no new SQL writes', async () => {
    const allNotes = Array.from({ length: 20 }, (_, i) => ({
      type: 'note' as const,
      id: `note${String(i).padStart(4, '0')}cccccc`,
      seq: i + 1,
    }));
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, allNotes);

    // First launch
    const sync1 = makeSync(dir.path, db, makeCallbacks());
    await sync1.syncFromOtherInstances();
    await sleep(10);

    // Deliver all
    const persistence = new SqliteActivitySyncPersistence(db, SD_ID);
    for (const note of allNotes) {
      persistence.removePendingRowIfCaughtUp(note.id, INSTANCE_A, note.seq);
    }
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(0);

    // Second launch (forInitialSync=true) — should not re-add rows, file unchanged
    const watermarkBefore = db
      .prepare('SELECT line_count FROM activity_sync_watermark WHERE sd_id = ? AND file = ?')
      .get(SD_ID, `${PROFILE_A}.${INSTANCE_A}.log`) as { line_count: number } | undefined;

    const sync2 = makeSync(dir.path, db, makeCallbacks());
    await sync2.syncFromOtherInstances(true);
    await sleep(10);

    const watermarkAfter = db
      .prepare('SELECT line_count FROM activity_sync_watermark WHERE sd_id = ? AND file = ?')
      .get(SD_ID, `${PROFILE_A}.${INSTANCE_A}.log`) as { line_count: number } | undefined;

    // Watermark unchanged (file hasn't changed)
    expect(watermarkAfter?.line_count).toBe(watermarkBefore?.line_count ?? 20);
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(0);
  });
});

// ── Scenario B: hole that never fills ─────────────────────────────────────

describe('Scenario B: hole that never fills — 1 of 10 items never arrives', () => {
  let dir: ActivityDir;
  let db: BetterSqlite3.Database;

  beforeEach(() => {
    dir = createActivityDir();
    db = createDb();
  });

  afterEach(() => {
    dir.cleanup();
    db.close();
  });

  it('B.1: pending_item_sync has exactly 1 row after all restarts when 1 CRDT never delivers', async () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      type: 'note' as const,
      id: `notehole${String(i).padStart(3, '0')}ddddd`,
      seq: i + 1,
    }));
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, items);

    // Initial sync — fastPathMaxDelayMs: 0 prevents pollAndReload from clearing rows
    const sync1 = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync1.syncFromOtherInstances();
    await sleep(10);

    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(10);

    // Deliver 9 out of 10 (item[5] never arrives)
    const persistence = new SqliteActivitySyncPersistence(db, SD_ID);
    for (let i = 0; i < 10; i++) {
      if (i !== 5) {
        persistence.removePendingRowIfCaughtUp(items[i]!.id, INSTANCE_A, items[i]!.seq);
      }
    }

    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(1);

    // 5 restart cycles — pending row must persist each time (fastPathMaxDelayMs: 0 keeps it)
    for (let cycle = 0; cycle < 5; cycle++) {
      const sync = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
      await sync.syncFromOtherInstances(cycle === 0);
      await sleep(10);

      const count = (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n;
      expect(count).toBe(1);
    }

    // The remaining row is for item[5]
    const row = db.prepare('SELECT item_id FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as
      { item_id: string } | undefined;
    expect(row?.item_id).toBe(items[5]!.id);
  });

  it('B.2: the 9 delivered items trigger reloadItem; the missing one stays pending', async () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      type: 'note' as const,
      id: `notehole${String(i).padStart(3, '0')}eeeee`,
      seq: i + 1,
    }));
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, items);

    const missingIdx = 3;
    const callbacks = makeCallbacks();
    // reloadItem throws for items[missingIdx] — pollAndReload returns false, row stays in DB
    (callbacks.reloadItem as jest.Mock).mockImplementation(async (_type: string, id: string) => {
      if (id === items[missingIdx]!.id) throw new Error('CRDT not ready');
    });
    const sync = makeSync(dir.path, db, callbacks);
    await sync.syncFromOtherInstances();
    await sleep(20);

    // All 10 were enqueued for reload (9 succeeded and cleared their rows; 1 failed and row persists)
    expect(callbacks.reloadItem).toHaveBeenCalledTimes(10);

    // Rows for the 9 delivered items were already cleared by pollAndReload on success;
    // these removePendingRowIfCaughtUp calls are no-ops (idempotent).
    const persistence = new SqliteActivitySyncPersistence(db, SD_ID);
    for (let i = 0; i < 10; i++) {
      if (i !== missingIdx) {
        persistence.removePendingRowIfCaughtUp(items[i]!.id, INSTANCE_A, items[i]!.seq);
      }
    }

    // Restart: re-seeds from SQL, re-enqueues the 1 pending row
    const callbacks2 = makeCallbacks();
    const sync2 = makeSync(dir.path, db, callbacks2);
    await sync2.syncFromOtherInstances(true);
    await sleep(20);

    // Only the missing item re-enqueued
    expect(callbacks2.reloadItem).toHaveBeenCalledTimes(1);
    expect(callbacks2.reloadItem).toHaveBeenCalledWith('note', items[missingIdx]!.id, SD_ID, true);
  });

  it('B.3: late arrival of the missing CRDT empties the pending table', async () => {
    const items = Array.from({ length: 5 }, (_, i) => ({
      type: 'note' as const,
      id: `notehole${String(i).padStart(3, '0')}fffff`,
      seq: i + 1,
    }));
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, items);

    const sync = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync.syncFromOtherInstances();
    await sleep(10);

    const persistence = new SqliteActivitySyncPersistence(db, SD_ID);
    // Deliver all but item[2]
    for (let i = 0; i < 5; i++) {
      if (i !== 2) persistence.removePendingRowIfCaughtUp(items[i]!.id, INSTANCE_A, items[i]!.seq);
    }
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(1);

    // Late arrival
    persistence.removePendingRowIfCaughtUp(items[2]!.id, INSTANCE_A, items[2]!.seq);
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(0);
  });
});

// ── Scenario C: upgrade boundary ──────────────────────────────────────────

describe('Scenario C: upgrade boundary — no persistence → persistence mid-session', () => {
  let dir: ActivityDir;
  let db: BetterSqlite3.Database;

  beforeEach(() => {
    dir = createActivityDir();
    db = createDb();
  });

  afterEach(() => {
    dir.cleanup();
    db.close();
  });

  it('C.1: running without persistence then restarting with persistence loses no items', async () => {
    const items = Array.from({ length: 15 }, (_, i) => ({
      type: 'note' as const,
      id: `noteugrade${String(i).padStart(2, '0')}ggg`,
      seq: i + 1,
    }));
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, items);

    // Old launch: no persistence
    const callbacksOld = makeCallbacks();
    const fs = makeFs(dir.path);
    const syncOld = new ActivitySync(
      fs as any,
      INSTANCE_SELF,
      dir.path,
      SD_ID,
      callbacksOld
      // no persistence
    );
    syncOld.setProfileId(PROFILE_SELF);
    await syncOld.syncFromOtherInstances();
    await sleep(10);

    // Old run enqueued items in-memory only; no SQL written
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(0);

    // "Upgrade": new launch with persistence — full rescan from watermark=0.
    // reloadItem throws so pollAndReload returns false → rows stay in pending_item_sync,
    // while still recording that reloadItem was called for each item.
    const callbacksNew = makeCallbacks();
    (callbacksNew.reloadItem as jest.Mock).mockRejectedValue(new Error('CRDT not ready'));
    const syncNew = makeSync(dir.path, db, callbacksNew);
    await syncNew.syncFromOtherInstances();
    await sleep(10);

    // All items captured in SQL
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(15);
    expect(callbacksNew.reloadItem).toHaveBeenCalledTimes(15);
  });

  it('C.2: second launch with persistence skips already-watermarked file', async () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      type: 'note' as const,
      id: `noteugrade${String(i).padStart(2, '0')}hhh`,
      seq: i + 1,
    }));
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, items);

    // First persistent launch
    const sync1 = makeSync(dir.path, db, makeCallbacks());
    await sync1.syncFromOtherInstances();
    await sleep(10);

    const watermarkBefore = db
      .prepare(
        'SELECT line_count, file_size FROM activity_sync_watermark WHERE sd_id = ? AND file = ?'
      )
      .get(SD_ID, `${PROFILE_A}.${INSTANCE_A}.log`) as
      { line_count: number; file_size: number } | undefined;
    expect(watermarkBefore?.line_count).toBe(10);

    // Deliver all items
    const persistence = new SqliteActivitySyncPersistence(db, SD_ID);
    for (const item of items) {
      persistence.removePendingRowIfCaughtUp(item.id, INSTANCE_A, item.seq);
    }

    // Second launch — file unchanged, must skip (no new pending rows)
    const callbacks2 = makeCallbacks();
    const sync2 = makeSync(dir.path, db, callbacks2);
    await sync2.syncFromOtherInstances(true);
    await sleep(10);

    expect(callbacks2.reloadItem).not.toHaveBeenCalled();
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(0);
  });
});

// ── Scenario D: task partial delivery ─────────────────────────────────────

describe('Scenario D: task sync chain — partial task CRDT delivery', () => {
  let dir: ActivityDir;
  let db: BetterSqlite3.Database;

  beforeEach(() => {
    dir = createActivityDir();
    db = createDb();
  });

  afterEach(() => {
    dir.cleanup();
    db.close();
  });

  it('D.1: task entries written to pending_item_sync with item_type=task', async () => {
    const tasks = Array.from({ length: 20 }, (_, i) => ({
      type: 'task' as const,
      id: `task${String(i).padStart(4, '0')}iiiiii`,
      seq: i + 1,
    }));
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, tasks);

    const sync = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync.syncFromOtherInstances();
    await sleep(10);

    const rows = db
      .prepare('SELECT item_type FROM pending_item_sync WHERE sd_id = ?')
      .all(SD_ID) as Array<{ item_type: string }>;
    expect(rows).toHaveLength(20);
    expect(rows.every((r) => r.item_type === 'task')).toBe(true);
  });

  it('D.2: mixed note+task log — both types land in pending with correct item_type', async () => {
    const entries: Array<{ type: 'note' | 'task'; id: string; seq: number }> = [
      ...Array.from({ length: 10 }, (_, i) => ({
        type: 'note' as const,
        id: `note${String(i).padStart(4, '0')}jjjjjj`,
        seq: i + 1,
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        type: 'task' as const,
        id: `task${String(i).padStart(4, '0')}kkkkkk`,
        seq: i + 1,
      })),
    ];
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, entries);

    const sync = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync.syncFromOtherInstances();
    await sleep(10);

    const noteCount = (
      db
        .prepare("SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ? AND item_type='note'")
        .get(SD_ID) as { n: number }
    ).n;
    const taskCount = (
      db
        .prepare("SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ? AND item_type='task'")
        .get(SD_ID) as { n: number }
    ).n;
    expect(noteCount).toBe(10);
    expect(taskCount).toBe(10);
  });

  it('D.3: tasks with staggered delivery reach pending and clear on CRDT delivery', async () => {
    const tasks = Array.from({ length: 50 }, (_, i) => ({
      type: 'task' as const,
      id: `task${String(i).padStart(4, '0')}llllll`,
      seq: i + 1,
    }));

    // Deliver in 2 chunks across restarts
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, tasks.slice(0, 25));

    const sync1 = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync1.syncFromOtherInstances();
    await sleep(10);
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(25);

    // Grow file, restart
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, tasks);
    const sync2 = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync2.syncFromOtherInstances();
    await sleep(10);
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(50);

    // Deliver all tasks
    const persistence = new SqliteActivitySyncPersistence(db, SD_ID);
    for (const task of tasks) {
      persistence.removePendingRowIfCaughtUp(task.id, INSTANCE_A, task.seq);
    }

    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(0);
  });

  it('D.4: tasks from two source instances tracked independently', async () => {
    const tasksA = Array.from({ length: 5 }, (_, i) => ({
      type: 'task' as const,
      id: `taskshared${String(i)}mmm`,
      seq: i + 1,
    }));
    const tasksB = Array.from({ length: 5 }, (_, i) => ({
      type: 'task' as const,
      id: `taskshared${String(i)}mmm`, // same item IDs as A!
      seq: i + 10, // but higher sequences from instance B
    }));

    writeActivityLog(dir.path, PROFILE_A, INSTANCE_A, tasksA);
    writeActivityLog(dir.path, PROFILE_A, INSTANCE_B, tasksB);

    const sync = makeSync(dir.path, db, { ...makeCallbacks(), fastPathMaxDelayMs: 0 });
    await sync.syncFromOtherInstances();
    await sleep(10);

    // 5 items × 2 source instances = 10 rows
    const rows = db
      .prepare(
        'SELECT item_id, source_instance_id, expected_sequence FROM pending_item_sync WHERE sd_id = ?'
      )
      .all(SD_ID) as Array<{
      item_id: string;
      source_instance_id: string;
      expected_sequence: number;
    }>;
    expect(rows).toHaveLength(10);

    // Deliver instance A — 5 rows remain (B still pending)
    const persistence = new SqliteActivitySyncPersistence(db, SD_ID);
    for (const t of tasksA) {
      persistence.removePendingRowIfCaughtUp(t.id, INSTANCE_A, t.seq);
    }
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(5);

    // Deliver instance B — 0 rows remain
    for (const t of tasksB) {
      persistence.removePendingRowIfCaughtUp(t.id, INSTANCE_B, t.seq);
    }
    expect(
      (
        db.prepare('SELECT COUNT(*) as n FROM pending_item_sync WHERE sd_id = ?').get(SD_ID) as {
          n: number;
        }
      ).n
    ).toBe(0);
  });
});
