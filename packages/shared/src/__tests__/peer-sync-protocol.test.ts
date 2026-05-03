import { PeerSyncProtocol, MockPeerSyncSession } from '../mpc/index.js';
import type {
  PeerSyncDependencies,
  ActivityItem,
  ReceivedUpdate,
  PeerInfo,
  TrustedPeer,
} from '../mpc/types.js';

function makeDeps(overrides: Partial<PeerSyncDependencies> = {}): PeerSyncDependencies {
  return {
    instanceId: 'local-instance',
    hostname: 'local-host',
    appVersion: '1.0.0',
    localSdKeys: ['sd-key-A', 'sd-key-B'],
    trustedPeers: {
      findByInstanceId: jest.fn().mockResolvedValue(null),
      add: jest.fn().mockResolvedValue(undefined),
    },
    peerPendingUpdates: {
      insert: jest.fn().mockResolvedValue(undefined),
    },
    getRecentItems: jest.fn().mockResolvedValue([]),
    getStateVector: jest.fn().mockResolvedValue(null),
    computeMissingUpdates: jest.fn().mockResolvedValue([]),
    applyUpdate: jest.fn().mockResolvedValue(undefined),
    requestApproval: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function runBothSides(depsA: PeerSyncDependencies, depsB: PeerSyncDependencies): Promise<void> {
  const [sessionA, sessionB] = MockPeerSyncSession.createPair();
  const protoA = new PeerSyncProtocol(depsA);
  const protoB = new PeerSyncProtocol(depsB);
  return Promise.all([protoA.run(sessionA), protoB.run(sessionB)]).then(() => undefined);
}

describe('PeerSyncProtocol', () => {
  describe('handshake and SD key intersection', () => {
    it('completes a minimal session when SD keys overlap', async () => {
      const depsA = makeDeps({ localSdKeys: ['sd-A', 'sd-B'] });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        hostname: 'remote-host',
        localSdKeys: ['sd-B', 'sd-C'],
      });

      const [sessionA, sessionB] = MockPeerSyncSession.createPair();
      const protoA = new PeerSyncProtocol(depsA);
      const protoB = new PeerSyncProtocol(depsB);
      await Promise.all([protoA.run(sessionA), protoB.run(sessionB)]);

      expect(sessionA.closed).toBe(true);
      expect(sessionB.closed).toBe(true);
      expect(depsA.trustedPeers.findByInstanceId).toHaveBeenCalledWith('remote-instance');
    });

    it('closes session immediately when SD keys have no overlap', async () => {
      const depsA = makeDeps({ localSdKeys: ['sd-A'] });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-Z'],
        requestApproval: jest.fn(),
      });

      const [sessionA, sessionB] = MockPeerSyncSession.createPair();
      await Promise.all([
        new PeerSyncProtocol(depsA).run(sessionA),
        new PeerSyncProtocol(depsB).run(sessionB),
      ]);

      // requestApproval should never be called when no common SDs
      expect(depsA.requestApproval).not.toHaveBeenCalled();
      expect(depsB.requestApproval).not.toHaveBeenCalled();
      expect(sessionA.closed).toBe(true);
      expect(sessionB.closed).toBe(true);
    });
  });

  describe('approval flow', () => {
    it('requests approval for unknown peer', async () => {
      const depsA = makeDeps({ localSdKeys: ['sd-A'] });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A'],
      });

      await runBothSides(depsA, depsB);

      expect(depsA.requestApproval).toHaveBeenCalledWith(
        expect.objectContaining({ instanceId: 'remote-instance' })
      );
    });

    it('skips approval for already-trusted peer', async () => {
      const trustedPeer: TrustedPeer = {
        instanceId: 'remote-instance',
        deviceName: 'remote-host',
        sharedSdKeys: ['sd-A'],
        approvedAt: Date.now() - 1000,
      };
      const depsA = makeDeps({
        localSdKeys: ['sd-A'],
        trustedPeers: {
          findByInstanceId: jest.fn().mockResolvedValue(trustedPeer),
          add: jest.fn(),
        },
      });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A'],
        trustedPeers: {
          findByInstanceId: jest.fn().mockResolvedValue({
            instanceId: 'local-instance',
            deviceName: 'local-host',
            sharedSdKeys: ['sd-A'],
            approvedAt: Date.now() - 1000,
          }),
          add: jest.fn(),
        },
      });

      await runBothSides(depsA, depsB);

      expect(depsA.requestApproval).not.toHaveBeenCalled();
    });

    it('saves trust when peer is approved for the first time', async () => {
      const depsA = makeDeps({ localSdKeys: ['sd-A'] });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A'],
      });

      await runBothSides(depsA, depsB);

      expect(depsA.trustedPeers.add).toHaveBeenCalledWith(
        expect.objectContaining({ instanceId: 'remote-instance', sharedSdKeys: ['sd-A'] })
      );
    });

    it('closes session when local side declines', async () => {
      const depsA = makeDeps({
        localSdKeys: ['sd-A'],
        requestApproval: jest.fn().mockResolvedValue(false),
      });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A'],
      });

      const [sessionA, sessionB] = MockPeerSyncSession.createPair();
      await Promise.all([
        new PeerSyncProtocol(depsA).run(sessionA),
        new PeerSyncProtocol(depsB).run(sessionB),
      ]);

      expect(sessionA.closed).toBe(true);
      expect(sessionB.closed).toBe(true);
      expect(depsA.trustedPeers.add).not.toHaveBeenCalled();
    });

    it('closes session when remote side declines', async () => {
      const depsA = makeDeps({ localSdKeys: ['sd-A'] });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A'],
        requestApproval: jest.fn().mockResolvedValue(false),
      });

      const [sessionA, sessionB] = MockPeerSyncSession.createPair();
      await Promise.all([
        new PeerSyncProtocol(depsA).run(sessionA),
        new PeerSyncProtocol(depsB).run(sessionB),
      ]);

      expect(sessionA.closed).toBe(true);
      expect(sessionB.closed).toBe(true);
    });
  });

  describe('activity log exchange', () => {
    it('only syncs items in shared SDs', async () => {
      const localItem: ActivityItem = {
        itemType: 'note',
        itemId: 'note-1',
        lastModified: 1000,
        sdKey: 'sd-A',
      };
      const depsA = makeDeps({
        localSdKeys: ['sd-A', 'sd-B'],
        getRecentItems: jest.fn().mockResolvedValue([localItem]),
      });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A', 'sd-C'],
        getRecentItems: jest.fn().mockResolvedValue([]),
        getStateVector: jest.fn().mockResolvedValue(new Uint8Array([1, 2, 3])),
      });

      await runBothSides(depsA, depsB);

      // Side A should call getRecentItems with only the shared key 'sd-A'
      expect(depsA.getRecentItems).toHaveBeenCalledWith(
        expect.arrayContaining(['sd-A']),
        expect.any(Number)
      );
      const calledWith = (depsA.getRecentItems as jest.Mock).mock.calls[0][0] as string[];
      expect(calledWith).not.toContain('sd-B');
    });
  });

  describe('update transfer', () => {
    it('applies received updates via applyUpdate', async () => {
      const remoteUpdate = new Uint8Array([0xab, 0xcd]);
      const depsA = makeDeps({
        localSdKeys: ['sd-A'],
        getRecentItems: jest
          .fn()
          .mockResolvedValue([
            { itemType: 'note', itemId: 'note-1', lastModified: 100, sdKey: 'sd-A' },
          ]),
        getStateVector: jest.fn().mockResolvedValue(new Uint8Array([1])),
        computeMissingUpdates: jest.fn().mockResolvedValue([]),
      });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A'],
        getRecentItems: jest
          .fn()
          .mockResolvedValue([
            { itemType: 'note', itemId: 'note-1', lastModified: 200, sdKey: 'sd-A' },
          ]),
        getStateVector: jest.fn().mockResolvedValue(new Uint8Array([1, 2])),
        computeMissingUpdates: jest
          .fn()
          .mockResolvedValue([
            { senderInstanceId: 'remote-instance', senderSequence: 1, updateData: remoteUpdate },
          ]),
      });

      await runBothSides(depsA, depsB);

      expect(depsA.applyUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          itemType: 'note',
          itemId: 'note-1',
          senderInstanceId: 'remote-instance',
          senderSequence: 1,
          updateData: remoteUpdate,
        })
      );
    });
  });

  describe('ring buffer', () => {
    it('records completed sessions in the ring buffer', async () => {
      const depsA = makeDeps({ localSdKeys: ['sd-A'] });
      const depsB = makeDeps({ instanceId: 'remote-instance', localSdKeys: ['sd-A'] });

      const protoA = new PeerSyncProtocol(depsA);
      const [sessionA, sessionB] = MockPeerSyncSession.createPair();
      await Promise.all([protoA.run(sessionA), new PeerSyncProtocol(depsB).run(sessionB)]);

      const sessions = protoA.getRecentSessions();
      expect(sessions).toHaveLength(1);
      expect(sessions[0]!.peerInstanceId).toBe('remote-instance');
    });

    it('caps the ring buffer at 5 sessions', async () => {
      const protoA = new PeerSyncProtocol(makeDeps({ localSdKeys: ['sd-A'] }));

      for (let i = 0; i < 7; i++) {
        const depsB = makeDeps({ instanceId: `remote-${i}`, localSdKeys: ['sd-A'] });
        const [a, b] = MockPeerSyncSession.createPair();
        await Promise.all([protoA.run(a), new PeerSyncProtocol(depsB).run(b)]);
      }

      expect(protoA.getRecentSessions()).toHaveLength(5);
    });
  });

  describe('approval info shown to user', () => {
    it('passes the correct shared SD keys and peer info to requestApproval', async () => {
      const depsA = makeDeps({ localSdKeys: ['sd-A', 'sd-B'] });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        hostname: 'remote-host',
        localSdKeys: ['sd-B', 'sd-C'],
      });

      await runBothSides(depsA, depsB);

      const callArg = (depsA.requestApproval as jest.Mock).mock.calls[0][0] as PeerInfo;
      expect(callArg.instanceId).toBe('remote-instance');
      expect(callArg.hostname).toBe('remote-host');
      expect(callArg.sharedSdKeys).toEqual(['sd-B']); // only the intersection
    });
  });
});
