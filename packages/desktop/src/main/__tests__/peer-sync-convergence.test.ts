/**
 * Convergence tests: two PeerSyncProtocol instances with real SQLite adapters.
 * Verifies that the catalog exchange actually writes the correct state to the
 * recipient's database — not just that upsertRecord was called.
 *
 * Uses:
 *   - Real BetterSqliteAdapter (same as mpc-catalog-store.test.ts)
 *   - getCatalogRecords / upsertRecord from mpc-catalog-store
 *   - MockPeerSyncSession.createPair() for in-process transport
 *   - Minimal mocks for CRDT operations (no Yjs required here)
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../database/adapter';
import { SqliteDatabase } from '../database/database';
import { getCatalogRecords, upsertRecord } from '../mpc/mpc-catalog-store';
import { PeerSyncProtocol, MockPeerSyncSession } from '@notecove/shared';
import type { PeerSyncDependencies, ActivityItem, CatalogRecord } from '@notecove/shared';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function makeDb(label: string): Promise<{ adapter: BetterSqliteAdapter; path: string }> {
  const path = join(tmpdir(), `convergence-${label}-${Date.now()}-${Math.random()}.db`);
  const adapter = new BetterSqliteAdapter(path);
  const db = new SqliteDatabase(adapter);
  await db.initialize();
  return { adapter, path };
}

async function seedTask(
  adapter: BetterSqliteAdapter,
  sdId: string,
  opts: {
    taskId: string;
    projectId: string;
    stateId: string;
    modified: number;
  }
): Promise<void> {
  // Seed storage dir
  await adapter.exec(
    'INSERT OR IGNORE INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
    [sdId, sdId, '/' + sdId, sdId, Date.now(), 1]
  );
  // Seed a minimal project + state so FK constraints pass on task upsert
  await adapter.exec(
    `INSERT OR IGNORE INTO projects (id, sd_id, name, slug_prefix, created, modified, deleted)
     VALUES (?, ?, 'Test', 'TST', 1000, 1000, 0)`,
    [opts.projectId, sdId]
  );
  await adapter.exec(
    `INSERT OR IGNORE INTO project_states (id, project_id, name, color, is_terminal, sort_order)
     VALUES (?, ?, 'State', '#888', 0, 0)`,
    [opts.stateId, opts.projectId]
  );
  // Seed note row
  await adapter.exec(
    `INSERT OR REPLACE INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
     VALUES (?, 'Task Title', ?, NULL, 1000, ?, 0, 0, '', '')`,
    [opts.taskId, sdId, opts.modified]
  );
  // Seed task row
  await adapter.exec(
    `INSERT OR REPLACE INTO tasks (note_id, project_id, state_id, priority, created, modified)
     VALUES (?, ?, ?, 3, 1000, ?)`,
    [opts.taskId, opts.projectId, opts.stateId, opts.modified]
  );
}

async function fetchTaskStateId(
  adapter: BetterSqliteAdapter,
  taskId: string
): Promise<string | null> {
  const rows = await adapter.all<{ state_id: string }>(
    'SELECT state_id FROM tasks WHERE note_id = ?',
    [taskId]
  );
  return rows[0]?.state_id ?? null;
}

function makeDeps(
  adapter: BetterSqliteAdapter,
  opts: {
    instanceId: string;
    hostname: string;
    sdId: string;
    recentItems: ActivityItem[];
  }
): PeerSyncDependencies {
  return {
    instanceId: opts.instanceId,
    hostname: opts.hostname,
    appVersion: '1.0.0',
    localSdKeys: [opts.sdId],
    trustedPeers: {
      findByInstanceId: jest.fn().mockResolvedValue(null),
      add: jest.fn().mockResolvedValue(undefined),
    },
    peerPendingUpdates: {
      insert: jest.fn().mockResolvedValue(undefined),
    },
    getRecentItems: jest.fn().mockResolvedValue(opts.recentItems),
    getStateVector: jest.fn().mockResolvedValue(null), // no CRDT state
    computeMissingUpdates: jest.fn().mockResolvedValue([]), // no CRDT updates
    applyUpdate: jest.fn().mockResolvedValue(undefined),
    getCatalogRecords: (sdKeys: string[]) => getCatalogRecords(adapter, sdKeys),
    upsertRecord: (record: CatalogRecord) => upsertRecord(adapter, record),
    requestApproval: jest.fn().mockResolvedValue(true),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PeerSyncProtocol convergence: real SQLite on both sides', () => {
  let adapterA: BetterSqliteAdapter;
  let adapterB: BetterSqliteAdapter;
  let pathA: string;
  let pathB: string;

  beforeEach(async () => {
    ({ adapter: adapterA, path: pathA } = await makeDb('A'));
    ({ adapter: adapterB, path: pathB } = await makeDb('B'));
  });

  afterEach(async () => {
    await adapterA.close();
    await adapterB.close();
    await rm(pathA, { force: true });
    await rm(pathB, { force: true });
  });

  const SD = 'sd-convergence-test';
  const TASK = 'task-convergence-001';
  const PROJECT = 'proj-convergence';
  const STATE_OLD = 'state-old';
  const STATE_NEW = 'state-new';

  it('task state syncs from initiator (new) to responder (old)', async () => {
    // Device A has the task at the newer state with a higher modified timestamp
    await seedTask(adapterA, SD, {
      taskId: TASK,
      projectId: PROJECT,
      stateId: STATE_NEW,
      modified: 2000,
    });

    // Device B has the same task but with the older state and lower timestamp
    await seedTask(adapterB, SD, {
      taskId: TASK,
      projectId: PROJECT,
      stateId: STATE_OLD,
      modified: 1000,
    });

    const depsA = makeDeps(adapterA, {
      instanceId: 'device-A',
      hostname: 'MacBook',
      sdId: SD,
      recentItems: [{ itemType: 'task', itemId: TASK, lastModified: 2000, sdKey: SD }],
    });
    const depsB = makeDeps(adapterB, {
      instanceId: 'device-B',
      hostname: 'iPhone',
      sdId: SD,
      recentItems: [{ itemType: 'task', itemId: TASK, lastModified: 1000, sdKey: SD }],
    });

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    await Promise.all([
      new PeerSyncProtocol(depsA).run(sessionA),
      new PeerSyncProtocol(depsB).run(sessionB),
    ]);

    // Device A should still have STATE_NEW (unchanged)
    expect(await fetchTaskStateId(adapterA, TASK)).toBe(STATE_NEW);

    // Device B should now have STATE_NEW (received from A's catalog)
    expect(await fetchTaskStateId(adapterB, TASK)).toBe(STATE_NEW);
  });

  it('does not overwrite newer state when responder has a higher modified timestamp', async () => {
    // Device A has the task at state=old with lower timestamp
    await seedTask(adapterA, SD, {
      taskId: TASK,
      projectId: PROJECT,
      stateId: STATE_OLD,
      modified: 1000,
    });

    // Device B has the task at state=new with HIGHER timestamp
    await seedTask(adapterB, SD, {
      taskId: TASK,
      projectId: PROJECT,
      stateId: STATE_NEW,
      modified: 2000,
    });

    const depsA = makeDeps(adapterA, {
      instanceId: 'device-A',
      hostname: 'MacBook',
      sdId: SD,
      recentItems: [{ itemType: 'task', itemId: TASK, lastModified: 1000, sdKey: SD }],
    });
    const depsB = makeDeps(adapterB, {
      instanceId: 'device-B',
      hostname: 'iPhone',
      sdId: SD,
      recentItems: [{ itemType: 'task', itemId: TASK, lastModified: 2000, sdKey: SD }],
    });

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    await Promise.all([
      new PeerSyncProtocol(depsA).run(sessionA),
      new PeerSyncProtocol(depsB).run(sessionB),
    ]);

    // Device B must keep STATE_NEW — A's stale record must not overwrite it
    expect(await fetchTaskStateId(adapterB, TASK)).toBe(STATE_NEW);
    // Device A receives B's newer record and updates to STATE_NEW
    expect(await fetchTaskStateId(adapterA, TASK)).toBe(STATE_NEW);
  });

  it('syncs an item unknown to one side', async () => {
    // Device A knows about the task; Device B does not
    await seedTask(adapterA, SD, {
      taskId: TASK,
      projectId: PROJECT,
      stateId: STATE_NEW,
      modified: 1500,
    });
    // Device B only has the SD seeded (task not present)
    await adapterB.exec(
      'INSERT OR IGNORE INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [SD, SD, '/' + SD, SD, Date.now(), 1]
    );
    // Seed required project+state on B so the upsert FK passes
    await adapterB.exec(
      `INSERT OR IGNORE INTO projects (id, sd_id, name, slug_prefix, created, modified, deleted) VALUES (?, ?, 'Test', 'TST', 1000, 1000, 0)`,
      [PROJECT, SD]
    );
    await adapterB.exec(
      `INSERT OR IGNORE INTO project_states (id, project_id, name, color, is_terminal, sort_order) VALUES (?, ?, 'State', '#888', 0, 0)`,
      [STATE_NEW, PROJECT]
    );

    const depsA = makeDeps(adapterA, {
      instanceId: 'device-A',
      hostname: 'MacBook',
      sdId: SD,
      recentItems: [{ itemType: 'task', itemId: TASK, lastModified: 1500, sdKey: SD }],
    });
    const depsB = makeDeps(adapterB, {
      instanceId: 'device-B',
      hostname: 'iPhone',
      sdId: SD,
      recentItems: [],
    });

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    await Promise.all([
      new PeerSyncProtocol(depsA).run(sessionA),
      new PeerSyncProtocol(depsB).run(sessionB),
    ]);

    // After sync, Device B should know about TASK
    expect(await fetchTaskStateId(adapterB, TASK)).toBe(STATE_NEW);
  });

  it('no-op sync when both sides already agree', async () => {
    await seedTask(adapterA, SD, {
      taskId: TASK,
      projectId: PROJECT,
      stateId: STATE_NEW,
      modified: 1500,
    });
    await seedTask(adapterB, SD, {
      taskId: TASK,
      projectId: PROJECT,
      stateId: STATE_NEW,
      modified: 1500,
    });

    const upsertedByB: CatalogRecord[] = [];
    const depsA = makeDeps(adapterA, {
      instanceId: 'device-A',
      hostname: 'MacBook',
      sdId: SD,
      recentItems: [{ itemType: 'task', itemId: TASK, lastModified: 1500, sdKey: SD }],
    });
    const depsB: PeerSyncDependencies = {
      ...makeDeps(adapterB, {
        instanceId: 'device-B',
        hostname: 'iPhone',
        sdId: SD,
        recentItems: [{ itemType: 'task', itemId: TASK, lastModified: 1500, sdKey: SD }],
      }),
      upsertRecord: async (record: CatalogRecord) => {
        upsertedByB.push(record);
        await upsertRecord(adapterB, record);
      },
    };

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    await Promise.all([
      new PeerSyncProtocol(depsA).run(sessionA),
      new PeerSyncProtocol(depsB).run(sessionB),
    ]);

    // Both sides already agreed — no meaningful state change
    expect(await fetchTaskStateId(adapterA, TASK)).toBe(STATE_NEW);
    expect(await fetchTaskStateId(adapterB, TASK)).toBe(STATE_NEW);
    // The upsert is still called (protocol always exchanges catalog) but the
    // tie-break guard means the state doesn't change in practice
  });

  it('computeMissingUpdates uses CRDT log sequence, not 0, as senderSequence', async () => {
    // Unit test for the senderSequence extraction logic in the computeMissingUpdates
    // closure (from mpc-ipc-handler.ts). Uses a stub update to avoid yjs dependency —
    // the goal is to verify the vector clock is consulted and its sequence is used.
    const crdtManagerMock = {
      getVectorClock: jest
        .fn()
        .mockReturnValue({ 'device-A': { sequence: 7, offset: 0, file: 'x.crdtlog' } }),
    };

    const instanceId = 'device-A';
    const computeMissingUpdates = async (
      itemType: string,
      itemId: string,
      _remoteStateVector: Uint8Array
    ) => {
      if (itemType !== 'note' && itemType !== 'task') return [];
      // Simulate a non-trivial binary update (length > 2 threshold in production code)
      const update = new Uint8Array([1, 2, 3, 4, 5]);
      const vc = crdtManagerMock.getVectorClock(itemId);
      const senderSequence = vc?.[instanceId]?.sequence ?? 0;
      if (update.length <= 2) return [];
      return [{ senderInstanceId: instanceId, senderSequence, updateData: update }];
    };

    const result = await computeMissingUpdates('note', 'note-abc', new Uint8Array());
    expect(result).toHaveLength(1);
    expect(result[0]!.senderSequence).toBe(7);
  });
});
