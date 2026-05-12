/**
 * MPC CRDT integration tests: real Yjs + real SQLite.
 *
 * Fills the gap left by peer-sync-convergence.test.ts (which mocks CRDT) and
 * peer-sync-protocol.test.ts (which mocks both CRDT and DB).
 *
 * Strategy:
 *   - Real Y.Doc instances for getStateVector / computeMissingUpdates / applyUpdate
 *   - Real BetterSqliteAdapter + PeerPendingUpdatesRepository for the holding area
 *   - Real TrustedPeersRepository for trust persistence
 *   - MockPeerSyncSession.createPair() for in-process transport
 *
 * CRDT verification levels:
 *   (a) peer_pending_updates row exists with correct bytes after sync
 *   (b) Y.Doc content on receiving side matches after applyUpdate
 *   (c) cleanup (vector-clock advance) is NOT tested here — it requires real
 *       CRDT log file delivery, which is a Phase D (Playwright) concern
 */

import * as Y from 'yjs';
import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../database/adapter';
import { SqliteDatabase } from '../database/database';
import { PeerPendingUpdatesRepository } from '../database/peer-pending-updates-repository';
import { TrustedPeersRepository } from '../database/trusted-peers-repository';
import { PeerSyncProtocol, MockPeerSyncSession } from '@notecove/shared';
import type {
  PeerSyncDependencies,
  ActivityItem,
  MissingUpdate,
  ReceivedUpdate,
} from '@notecove/shared';
import { generateBase32Id } from '@shared/utils';

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------

async function makeDb(label: string): Promise<{ adapter: BetterSqliteAdapter; path: string }> {
  const path = join(tmpdir(), `mpc-crdt-${label}-${Date.now()}-${Math.random()}.db`);
  const adapter = new BetterSqliteAdapter(path);
  const db = new SqliteDatabase(adapter);
  await db.initialize();
  return { adapter, path };
}

// ---------------------------------------------------------------------------
// Yjs peer helper
// ---------------------------------------------------------------------------

interface YjsPeer {
  doc: Y.Doc;
  instanceId: string;
  sdId: string;
  noteId: string;
  /** Sequence to report as senderSequence in computeMissingUpdates */
  senderSequence: number;
  pendingRepo: PeerPendingUpdatesRepository;
  trustedRepo: TrustedPeersRepository;
  adapter: BetterSqliteAdapter;
}

function makeYjsPeer(
  adapter: BetterSqliteAdapter,
  opts: { instanceId: string; sdId: string; noteId: string; senderSequence?: number }
): YjsPeer {
  return {
    doc: new Y.Doc(),
    instanceId: opts.instanceId,
    sdId: opts.sdId,
    noteId: opts.noteId,
    senderSequence: opts.senderSequence ?? 1,
    pendingRepo: new PeerPendingUpdatesRepository(adapter),
    trustedRepo: new TrustedPeersRepository(adapter),
    adapter,
  };
}

function makeDeps(
  peer: YjsPeer,
  opts: {
    hostname: string;
    recentItems: ActivityItem[];
    requestApproval?: () => Promise<boolean>;
  }
): PeerSyncDependencies {
  const { instanceId, sdId, noteId, doc, pendingRepo, trustedRepo } = peer;

  return {
    instanceId,
    hostname: opts.hostname,
    appVersion: '1.0.0',
    localSdKeys: [sdId],
    trustedPeers: {
      findByInstanceId: (id) => trustedRepo.findByInstanceId(id),
      add: (tp) => trustedRepo.add(tp),
    },
    peerPendingUpdates: {
      insert: (u) =>
        pendingRepo.insert({ id: generateBase32Id(), receivedAt: Date.now(), ...u }),
    },
    getRecentItems: async () => opts.recentItems,

    getStateVector: async (_itemType, itemId) => {
      if (itemId !== noteId) return null;
      return Y.encodeStateVector(doc);
    },

    computeMissingUpdates: async (_itemType, itemId, remoteStateVector) => {
      if (itemId !== noteId) return [];
      const update = Y.encodeStateAsUpdate(doc, remoteStateVector);
      if (update.length <= 2) return [];
      return [
        {
          senderInstanceId: instanceId,
          senderSequence: peer.senderSequence,
          updateData: update,
        } satisfies MissingUpdate,
      ];
    },

    applyUpdate: async (update: ReceivedUpdate) => {
      await pendingRepo.insert({
        id: generateBase32Id(),
        itemId: update.itemId,
        itemType: update.itemType as 'note' | 'task' | 'folder' | 'project',
        senderInstanceId: update.senderInstanceId,
        senderSequence: update.senderSequence,
        updateData: update.updateData,
        receivedAt: Date.now(),
      });
      Y.applyUpdate(doc, update.updateData);
    },

    getCatalogRecords: async () => [],
    upsertRecord: async () => {},
    requestApproval:
      opts.requestApproval ?? jest.fn<Promise<boolean>, []>().mockResolvedValue(true),
  };
}

/** Close both sessions when either is closed — mirrors real MCSession disconnect behaviour. */
function createMutualClosePair(): [MockPeerSyncSession, MockPeerSyncSession] {
  const [a, b] = MockPeerSyncSession.createPair();
  const aClose = a.close.bind(a);
  const bClose = b.close.bind(b);
  a.close = () => {
    aClose();
    bClose();
  };
  b.close = () => {
    bClose();
    aClose();
  };
  return [a, b];
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('PeerSyncProtocol CRDT integration: real Yjs + real SQLite', () => {
  const SD = 'sd-crdt-test';
  const NOTE = 'note-crdt-001';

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

  // ─── Scenario 1: happy path with real CRDT update ───────────────────────

  it('stores CRDT update in peer_pending_updates and applies it to the receiving doc (Q5a + Q5b)', async () => {
    const peerA = makeYjsPeer(adapterA, { instanceId: 'device-A', sdId: SD, noteId: NOTE });
    const peerB = makeYjsPeer(adapterB, { instanceId: 'device-B', sdId: SD, noteId: NOTE });

    // A writes content to its doc
    peerA.doc.getMap('data').set('greeting', 'hello from A');

    const depsA = makeDeps(peerA, {
      hostname: 'MacBook',
      recentItems: [{ itemType: 'note', itemId: NOTE, lastModified: 2000, sdKey: SD }],
    });
    const depsB = makeDeps(peerB, {
      hostname: 'iPhone',
      recentItems: [{ itemType: 'note', itemId: NOTE, lastModified: 1000, sdKey: SD }],
    });

    // Pre-trust A on B (and B on A) so the protocol skips approval
    await peerB.trustedRepo.add({
      instanceId: 'device-A',
      deviceName: 'MacBook',
      sharedSdKeys: [SD],
      approvedAt: Date.now(),
    });
    await peerA.trustedRepo.add({
      instanceId: 'device-B',
      deviceName: 'iPhone',
      sharedSdKeys: [SD],
      approvedAt: Date.now(),
    });

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    await Promise.all([
      new PeerSyncProtocol(depsA).run(sessionA),
      new PeerSyncProtocol(depsB).run(sessionB),
    ]);

    // Q5(a): peer_pending_updates row exists on B
    const rows = await peerB.pendingRepo.getByItem(NOTE, 'note');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]!.senderInstanceId).toBe('device-A');

    // Q5(b): B's doc now has A's content
    expect(peerB.doc.getMap('data').get('greeting')).toBe('hello from A');
  });

  // ─── Scenario 2: first-time approval accepted ───────────────────────────

  it('saves trust on both sides when an unknown peer is approved for the first time', async () => {
    const peerA = makeYjsPeer(adapterA, { instanceId: 'device-A', sdId: SD, noteId: NOTE });
    const peerB = makeYjsPeer(adapterB, { instanceId: 'device-B', sdId: SD, noteId: NOTE });

    const depsA = makeDeps(peerA, {
      hostname: 'MacBook',
      recentItems: [],
      requestApproval: jest.fn<Promise<boolean>, []>().mockResolvedValue(true),
    });
    const depsB = makeDeps(peerB, {
      hostname: 'iPhone',
      recentItems: [],
      requestApproval: jest.fn<Promise<boolean>, []>().mockResolvedValue(true),
    });

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    await Promise.all([
      new PeerSyncProtocol(depsA).run(sessionA),
      new PeerSyncProtocol(depsB).run(sessionB),
    ]);

    // Both sides should have persisted trust for each other
    const trustAseenByB = await peerB.trustedRepo.findByInstanceId('device-A');
    expect(trustAseenByB).not.toBeNull();
    expect(trustAseenByB!.sharedSdKeys).toContain(SD);

    const trustBseenByA = await peerA.trustedRepo.findByInstanceId('device-B');
    expect(trustBseenByA).not.toBeNull();
    expect(trustBseenByA!.sharedSdKeys).toContain(SD);
  });

  // ─── Scenario 3: approval declined ─────────────────────────────────────

  it('does not transfer data or save trust when approval is declined', async () => {
    const peerA = makeYjsPeer(adapterA, { instanceId: 'device-A', sdId: SD, noteId: NOTE });
    const peerB = makeYjsPeer(adapterB, { instanceId: 'device-B', sdId: SD, noteId: NOTE });

    peerA.doc.getMap('data').set('secret', 'do not send');

    const depsA = makeDeps(peerA, {
      hostname: 'MacBook',
      recentItems: [{ itemType: 'note', itemId: NOTE, lastModified: 1000, sdKey: SD }],
      requestApproval: jest.fn<Promise<boolean>, []>().mockResolvedValue(false),
    });
    const depsB = makeDeps(peerB, {
      hostname: 'iPhone',
      recentItems: [],
      requestApproval: jest.fn<Promise<boolean>, []>().mockResolvedValue(false),
    });

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    await Promise.all([
      new PeerSyncProtocol(depsA).run(sessionA),
      new PeerSyncProtocol(depsB).run(sessionB),
    ]);

    // No CRDT updates received by B
    const rows = await peerB.pendingRepo.getByItem(NOTE, 'note');
    expect(rows).toHaveLength(0);

    // No trust saved on either side
    expect(await peerB.trustedRepo.findByInstanceId('device-A')).toBeNull();
    expect(await peerA.trustedRepo.findByInstanceId('device-B')).toBeNull();

    // B's doc should not have A's data
    expect(peerB.doc.getMap('data').get('secret')).toBeUndefined();
  });

  // ─── Scenario 4: no shared SDs ─────────────────────────────────────────

  it('closes session immediately when SD keys do not overlap', async () => {
    const peerA = makeYjsPeer(adapterA, {
      instanceId: 'device-A',
      sdId: 'sd-only-on-A',
      noteId: NOTE,
    });
    const peerB = makeYjsPeer(adapterB, {
      instanceId: 'device-B',
      sdId: 'sd-only-on-B',
      noteId: NOTE,
    });

    peerA.doc.getMap('data').set('key', 'value');

    const depsA = makeDeps(peerA, {
      hostname: 'MacBook',
      recentItems: [{ itemType: 'note', itemId: NOTE, lastModified: 1000, sdKey: 'sd-only-on-A' }],
    });
    const depsB = makeDeps(peerB, {
      hostname: 'iPhone',
      recentItems: [],
    });

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    await Promise.all([
      new PeerSyncProtocol(depsA).run(sessionA),
      new PeerSyncProtocol(depsB).run(sessionB),
    ]);

    // Both sessions should be closed
    expect(sessionA.closed).toBe(true);
    expect(sessionB.closed).toBe(true);

    // No data exchanged
    const rows = await peerB.pendingRepo.getByItem(NOTE, 'note');
    expect(rows).toHaveLength(0);
  });

  // ─── Scenario 5: CRDT merge conflict ───────────────────────────────────

  it('converges Y.Doc on both sides when each peer has different changes to the same note', async () => {
    const peerA = makeYjsPeer(adapterA, { instanceId: 'device-A', sdId: SD, noteId: NOTE });
    const peerB = makeYjsPeer(adapterB, { instanceId: 'device-B', sdId: SD, noteId: NOTE });

    // Each side has a unique key — merge should produce both keys on both sides
    peerA.doc.getMap('data').set('from-a', 'alpha');
    peerB.doc.getMap('data').set('from-b', 'beta');

    const depsA = makeDeps(peerA, {
      hostname: 'MacBook',
      recentItems: [{ itemType: 'note', itemId: NOTE, lastModified: 2000, sdKey: SD }],
    });
    const depsB = makeDeps(peerB, {
      hostname: 'iPhone',
      recentItems: [{ itemType: 'note', itemId: NOTE, lastModified: 1500, sdKey: SD }],
    });

    await peerA.trustedRepo.add({
      instanceId: 'device-B',
      deviceName: 'iPhone',
      sharedSdKeys: [SD],
      approvedAt: Date.now(),
    });
    await peerB.trustedRepo.add({
      instanceId: 'device-A',
      deviceName: 'MacBook',
      sharedSdKeys: [SD],
      approvedAt: Date.now(),
    });

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    await Promise.all([
      new PeerSyncProtocol(depsA).run(sessionA),
      new PeerSyncProtocol(depsB).run(sessionB),
    ]);

    // Both docs should converge to include both keys
    expect(peerA.doc.getMap('data').get('from-a')).toBe('alpha');
    expect(peerA.doc.getMap('data').get('from-b')).toBe('beta');
    expect(peerB.doc.getMap('data').get('from-a')).toBe('alpha');
    expect(peerB.doc.getMap('data').get('from-b')).toBe('beta');
  });

  // ─── Scenario 6: disconnect mid-sync ───────────────────────────────────

  it('terminates both protocol runs without hanging when connection is lost mid-sync', async () => {
    const peerA = makeYjsPeer(adapterA, { instanceId: 'device-A', sdId: SD, noteId: NOTE });
    const peerB = makeYjsPeer(adapterB, { instanceId: 'device-B', sdId: SD, noteId: NOTE });

    peerA.doc.getMap('data').set('key', 'value');

    const depsA = makeDeps(peerA, {
      hostname: 'MacBook',
      recentItems: [{ itemType: 'note', itemId: NOTE, lastModified: 1000, sdKey: SD }],
    });
    const depsB = makeDeps(peerB, {
      hostname: 'iPhone',
      recentItems: [{ itemType: 'note', itemId: NOTE, lastModified: 1000, sdKey: SD }],
    });

    await peerA.trustedRepo.add({
      instanceId: 'device-B',
      deviceName: 'iPhone',
      sharedSdKeys: [SD],
      approvedAt: Date.now(),
    });
    await peerB.trustedRepo.add({
      instanceId: 'device-A',
      deviceName: 'MacBook',
      sharedSdKeys: [SD],
      approvedAt: Date.now(),
    });

    const [sessionA, sessionB] = createMutualClosePair();
    const runA = new PeerSyncProtocol(depsA).run(sessionA);
    const runB = new PeerSyncProtocol(depsB).run(sessionB);

    // Simulate disconnect: let both start, then close A's side
    await Promise.resolve();
    await Promise.resolve();
    sessionA.close(); // also closes B via mutual-close pair

    // Both runs should resolve/reject without hanging
    const results = await Promise.allSettled([runA, runB]);
    expect(results).toHaveLength(2);
    expect(sessionA.closed).toBe(true);
    expect(sessionB.closed).toBe(true);
  });

  // ─── Scenario 7: sender_sequence through full protocol ─────────────────

  it('stores the current vector-clock senderSequence (not 0) in peer_pending_updates', async () => {
    const SEQUENCE = 7; // non-zero sequence to verify zero-defaulting is not happening
    const peerA = makeYjsPeer(adapterA, {
      instanceId: 'device-A',
      sdId: SD,
      noteId: NOTE,
      senderSequence: SEQUENCE,
    });
    const peerB = makeYjsPeer(adapterB, { instanceId: 'device-B', sdId: SD, noteId: NOTE });

    peerA.doc.getMap('data').set('key', 'value');

    // Use A's lastModified > B's so the candidate diffing selects note-1 for exchange
    const depsA = makeDeps(peerA, {
      hostname: 'MacBook',
      recentItems: [{ itemType: 'note', itemId: NOTE, lastModified: 2000, sdKey: SD }],
    });
    const depsB = makeDeps(peerB, {
      hostname: 'iPhone',
      recentItems: [{ itemType: 'note', itemId: NOTE, lastModified: 1000, sdKey: SD }],
    });

    await peerA.trustedRepo.add({
      instanceId: 'device-B',
      deviceName: 'iPhone',
      sharedSdKeys: [SD],
      approvedAt: Date.now(),
    });
    await peerB.trustedRepo.add({
      instanceId: 'device-A',
      deviceName: 'MacBook',
      sharedSdKeys: [SD],
      approvedAt: Date.now(),
    });

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    await Promise.all([
      new PeerSyncProtocol(depsA).run(sessionA),
      new PeerSyncProtocol(depsB).run(sessionB),
    ]);

    const rows = await peerB.pendingRepo.getByItem(NOTE, 'note');
    expect(rows.length).toBeGreaterThan(0);
    // Per ADR/storage/peer-received-updates.md: sender_sequence must be the
    // vector-clock value, not 0, to prevent premature row deletion when iCloud
    // has partially delivered the CRDT log before the MPC session ran.
    expect(rows[0]!.senderSequence).toBe(SEQUENCE);
  });
});
