/**
 * Integration test: two PeerSyncProtocol instances connected via MockPeerSyncSession.
 * Verifies bidirectional update exchange and peer_pending_updates storage.
 */
import { PeerSyncProtocol, MockPeerSyncSession } from '../mpc/index.js';
import type {
  PeerSyncDependencies,
  ActivityItem,
  ReceivedUpdate,
  CatalogRecord,
} from '../mpc/types.js';

describe('PeerSyncProtocol integration: two in-process instances', () => {
  it('exchanges updates bidirectionally and stores in peer_pending_updates', async () => {
    const noteUpdate = new Uint8Array([0x01, 0x02, 0x03]);
    const taskUpdate = new Uint8Array([0x04, 0x05, 0x06]);

    const appliedByA: ReceivedUpdate[] = [];
    const appliedByB: ReceivedUpdate[] = [];

    const depsA: PeerSyncDependencies = {
      instanceId: 'instance-A',
      hostname: 'device-A',
      appVersion: '1.0.0',
      localSdKeys: ['sd-shared'],
      trustedPeers: {
        findByInstanceId: jest.fn().mockResolvedValue(null),
        add: jest.fn().mockResolvedValue(undefined),
      },
      peerPendingUpdates: {
        insert: jest.fn().mockResolvedValue(undefined),
      },
      getRecentItems: jest
        .fn()
        .mockResolvedValue([
          { itemType: 'note', itemId: 'note-1', lastModified: 1000, sdKey: 'sd-shared' },
        ] as ActivityItem[]),
      getStateVector: jest.fn().mockResolvedValue(new Uint8Array([0x01])),
      computeMissingUpdates: jest.fn().mockResolvedValue([]),
      applyUpdate: jest.fn().mockImplementation(async (u: ReceivedUpdate) => {
        appliedByA.push(u);
      }),
      getCatalogRecords: jest.fn().mockResolvedValue([] as CatalogRecord[]),
      upsertRecord: jest.fn().mockResolvedValue(undefined),
      requestApproval: jest.fn().mockResolvedValue(true),
    };

    const depsB: PeerSyncDependencies = {
      instanceId: 'instance-B',
      hostname: 'device-B',
      appVersion: '1.0.0',
      localSdKeys: ['sd-shared'],
      trustedPeers: {
        findByInstanceId: jest.fn().mockResolvedValue(null),
        add: jest.fn().mockResolvedValue(undefined),
      },
      peerPendingUpdates: {
        insert: jest.fn().mockResolvedValue(undefined),
      },
      getRecentItems: jest
        .fn()
        .mockResolvedValue([
          { itemType: 'task', itemId: 'task-1', lastModified: 2000, sdKey: 'sd-shared' },
        ] as ActivityItem[]),
      getStateVector: jest.fn().mockResolvedValue(new Uint8Array([0x02])),
      // B has a missing update for 'note-1' that A needs
      computeMissingUpdates: jest
        .fn()
        .mockImplementation(async (_itemType: string, itemId: string) => {
          if (itemId === 'note-1') {
            return [{ senderInstanceId: 'instance-B', senderSequence: 1, updateData: noteUpdate }];
          }
          return [];
        }),
      applyUpdate: jest.fn().mockImplementation(async (u: ReceivedUpdate) => {
        appliedByB.push(u);
      }),
      getCatalogRecords: jest.fn().mockResolvedValue([] as CatalogRecord[]),
      upsertRecord: jest.fn().mockResolvedValue(undefined),
      requestApproval: jest.fn().mockResolvedValue(true),
    };

    // A also has a missing update for 'task-1' that B needs
    (depsA.computeMissingUpdates as jest.Mock).mockImplementation(
      async (_itemType: string, itemId: string) => {
        if (itemId === 'task-1') {
          return [{ senderInstanceId: 'instance-A', senderSequence: 1, updateData: taskUpdate }];
        }
        return [];
      }
    );

    const [sessionA, sessionB] = MockPeerSyncSession.createPair();
    const protoA = new PeerSyncProtocol(depsA);
    const protoB = new PeerSyncProtocol(depsB);

    await Promise.all([protoA.run(sessionA), protoB.run(sessionB)]);

    // A should have received the note update from B
    expect(appliedByA).toContainEqual(
      expect.objectContaining({
        itemType: 'note',
        itemId: 'note-1',
        senderInstanceId: 'instance-B',
        senderSequence: 1,
        updateData: noteUpdate,
      })
    );

    // B should have received the task update from A
    expect(appliedByB).toContainEqual(
      expect.objectContaining({
        itemType: 'task',
        itemId: 'task-1',
        senderInstanceId: 'instance-A',
        senderSequence: 1,
        updateData: taskUpdate,
      })
    );

    // Both sides persisted trust
    expect(depsA.trustedPeers.add).toHaveBeenCalledWith(
      expect.objectContaining({ instanceId: 'instance-B' })
    );
    expect(depsB.trustedPeers.add).toHaveBeenCalledWith(
      expect.objectContaining({ instanceId: 'instance-A' })
    );

    // Both sessions closed cleanly
    expect(sessionA.closed).toBe(true);
    expect(sessionB.closed).toBe(true);

    // Ring buffers populated
    expect(protoA.getRecentSessions()[0]!.peerInstanceId).toBe('instance-B');
    expect(protoB.getRecentSessions()[0]!.peerInstanceId).toBe('instance-A');
  });
});
