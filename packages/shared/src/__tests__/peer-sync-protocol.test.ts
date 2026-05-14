import { PeerSyncProtocol, MockPeerSyncSession, decodePeerMessage } from '../mpc/index.js';
import type {
  PeerSyncDependencies,
  PeerSyncSession,
  ActivityItem,
  CatalogRecord,
  ReceivedUpdate,
  PeerInfo,
  PeerSyncProgress,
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
    getCatalogRecords: jest.fn().mockResolvedValue([]),
    upsertRecord: jest.fn().mockResolvedValue(undefined),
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

  describe('onProgress callbacks', () => {
    it('calls onProgress with handshaking after handshake + trust check', async () => {
      const onProgress = jest.fn<void, [PeerSyncProgress]>();
      const depsA = makeDeps({ localSdKeys: ['sd-A'], onProgress });
      const depsB = makeDeps({ instanceId: 'remote-instance', localSdKeys: ['sd-A'] });

      await runBothSides(depsA, depsB);

      const calls = onProgress.mock.calls.map((c) => c[0]);
      expect(calls).toContainEqual({ type: 'handshaking' });
    });

    it('calls onProgress with exchangingLogs before activity log exchange', async () => {
      const onProgress = jest.fn<void, [PeerSyncProgress]>();
      const depsA = makeDeps({ localSdKeys: ['sd-A'], onProgress });
      const depsB = makeDeps({ instanceId: 'remote-instance', localSdKeys: ['sd-A'] });

      await runBothSides(depsA, depsB);

      const calls = onProgress.mock.calls.map((c) => c[0]);
      expect(calls).toContainEqual({ type: 'exchangingLogs' });
    });

    it('calls onProgress with syncing and correct candidateCount', async () => {
      const onProgress = jest.fn<void, [PeerSyncProgress]>();
      const candidates: ActivityItem[] = [
        { itemType: 'note', itemId: 'note-1', lastModified: 200, sdKey: 'sd-A' },
        { itemType: 'note', itemId: 'note-2', lastModified: 200, sdKey: 'sd-A' },
      ];
      const depsA = makeDeps({
        localSdKeys: ['sd-A'],
        onProgress,
        getRecentItems: jest.fn().mockResolvedValue(candidates),
        getStateVector: jest.fn().mockResolvedValue(new Uint8Array([1])),
      });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A'],
        getRecentItems: jest.fn().mockResolvedValue(candidates),
        getStateVector: jest.fn().mockResolvedValue(new Uint8Array([1, 2])),
      });

      await runBothSides(depsA, depsB);

      const calls = onProgress.mock.calls.map((c) => c[0]);
      const syncingCall = calls.find((c) => c.type === 'syncing');
      expect(syncingCall).toBeDefined();
      expect((syncingCall as Extract<PeerSyncProgress, { type: 'syncing' }>).candidateCount).toBe(
        2
      );
    });

    it('calls onProgress in order: handshaking → exchangingLogs → syncing', async () => {
      const onProgress = jest.fn<void, [PeerSyncProgress]>();
      const depsA = makeDeps({
        localSdKeys: ['sd-A'],
        onProgress,
        getRecentItems: jest
          .fn()
          .mockResolvedValue([
            { itemType: 'note', itemId: 'note-1', lastModified: 100, sdKey: 'sd-A' },
          ]),
        getStateVector: jest.fn().mockResolvedValue(new Uint8Array([1])),
      });
      const depsB = makeDeps({ instanceId: 'remote-instance', localSdKeys: ['sd-A'] });

      await runBothSides(depsA, depsB);

      const types = onProgress.mock.calls.map((c) => c[0].type);
      expect(types.indexOf('handshaking')).toBeLessThan(types.indexOf('exchangingLogs'));
      expect(types.indexOf('exchangingLogs')).toBeLessThan(types.indexOf('syncing'));
    });

    it('does not call onProgress when no onProgress is provided', async () => {
      const depsA = makeDeps({ localSdKeys: ['sd-A'] }); // no onProgress
      const depsB = makeDeps({ instanceId: 'remote-instance', localSdKeys: ['sd-A'] });
      // should not throw
      await expect(runBothSides(depsA, depsB)).resolves.toBeUndefined();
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

  describe('catalog record exchange (step 4.5)', () => {
    const noteRecord: CatalogRecord = {
      itemType: 'note',
      id: 'note-123',
      sdKey: 'sd-A',
      title: 'My Note',
      folderId: null,
      created: 1000,
      modified: 2000,
      deleted: false,
      pinned: false,
      contentPreview: 'preview',
      contentText: 'full text',
      listPosition: null,
      folderListPosition: null,
      headingsJson: null,
    };

    const folderRecord: CatalogRecord = {
      itemType: 'folder',
      id: 'folder-1',
      sdKey: 'sd-A',
      name: 'Work',
      parentId: null,
      order: 0,
      deleted: false,
    };

    const projectRecord: CatalogRecord = {
      itemType: 'project',
      id: 'proj-1',
      sdKey: 'sd-A',
      name: 'My Project',
      slugPrefix: 'MP',
      description: null,
      defaultFolderId: null,
      deleted: false,
      purged: false,
      created: 500,
      modified: 1500,
      sortOrder: 0,
      states: [{ id: 'todo', name: 'To Do', color: '#ccc', isTerminal: false, sortOrder: 0 }],
      types: [],
    };

    it('calls getCatalogRecords with shared SD keys and upserts received records on the other side', async () => {
      const depsA = makeDeps({
        localSdKeys: ['sd-A'],
        getCatalogRecords: jest.fn().mockResolvedValue([noteRecord, folderRecord]),
      });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A'],
        getCatalogRecords: jest.fn().mockResolvedValue([projectRecord]),
      });

      await runBothSides(depsA, depsB);

      // A's records should be upserted on B
      expect(depsB.upsertRecord).toHaveBeenCalledWith(noteRecord);
      expect(depsB.upsertRecord).toHaveBeenCalledWith(folderRecord);
      // B's records should be upserted on A
      expect(depsA.upsertRecord).toHaveBeenCalledWith(projectRecord);
    });

    it('calls getCatalogRecords only for shared SD keys (not all local keys)', async () => {
      const depsA = makeDeps({ localSdKeys: ['sd-A', 'sd-only-A'] });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A', 'sd-only-B'],
      });

      await runBothSides(depsA, depsB);

      const calledKeys = (depsA.getCatalogRecords as jest.Mock).mock.calls[0][0] as string[];
      expect(calledKeys).toEqual(['sd-A']);
      expect(calledKeys).not.toContain('sd-only-A');
    });

    it('upserts records from the peer even when local catalog is empty', async () => {
      const depsA = makeDeps({
        localSdKeys: ['sd-A'],
        getCatalogRecords: jest.fn().mockResolvedValue([]),
      });
      const depsB = makeDeps({
        instanceId: 'remote-instance',
        localSdKeys: ['sd-A'],
        getCatalogRecords: jest.fn().mockResolvedValue([noteRecord]),
      });

      await runBothSides(depsA, depsB);

      expect(depsA.upsertRecord).toHaveBeenCalledWith(noteRecord);
      expect(depsB.upsertRecord).not.toHaveBeenCalled();
    });

    it('syncs deleted records (deleted=true) across peers', async () => {
      const deletedNote: CatalogRecord = { ...noteRecord, deleted: true };
      const depsA = makeDeps({
        localSdKeys: ['sd-A'],
        getCatalogRecords: jest.fn().mockResolvedValue([deletedNote]),
      });
      const depsB = makeDeps({ instanceId: 'remote-instance', localSdKeys: ['sd-A'] });

      await runBothSides(depsA, depsB);

      expect(depsB.upsertRecord).toHaveBeenCalledWith(deletedNote);
    });

    it('catalog exchange occurs after approval succeeds', async () => {
      const callOrder: string[] = [];
      const depsA = makeDeps({
        localSdKeys: ['sd-A'],
        requestApproval: jest.fn().mockImplementation(async () => {
          callOrder.push('approval');
          return true;
        }),
        getCatalogRecords: jest.fn().mockImplementation(async () => {
          callOrder.push('getCatalogRecords');
          return [];
        }),
      });
      const depsB = makeDeps({ instanceId: 'remote-instance', localSdKeys: ['sd-A'] });

      await runBothSides(depsA, depsB);

      const approvalIdx = callOrder.indexOf('approval');
      const catalogIdx = callOrder.indexOf('getCatalogRecords');
      expect(approvalIdx).toBeGreaterThanOrEqual(0);
      expect(catalogIdx).toBeGreaterThan(approvalIdx);
    });

    it('catalog exchange does not occur when session is closed due to no shared SDs', async () => {
      const depsA = makeDeps({ localSdKeys: ['sd-A'] });
      const depsB = makeDeps({ instanceId: 'remote-instance', localSdKeys: ['sd-Z'] });

      await runBothSides(depsA, depsB);

      expect(depsA.getCatalogRecords).not.toHaveBeenCalled();
      expect(depsB.getCatalogRecords).not.toHaveBeenCalled();
    });
  });

  describe('session close race condition (step 7)', () => {
    it('treats session-closed in step 7 receive loop as success (no errors recorded)', async () => {
      // Simulate the race where the remote's transport closes before its sync_complete is
      // delivered. On real MCSession (iOS), mcSession.disconnect() fires the .notConnected
      // callback which clears the in-flight message buffer, so the waiting side never receives
      // sync_complete. The protocol should treat this as success rather than an error.
      let aClosed = false;
      let aCloseHandlers: Array<() => void> = [];
      let aMessageHandler: ((d: Uint8Array) => void) | null = null;
      let bCloseHandlers: Array<() => void> = [];
      let bMessageHandler: ((d: Uint8Array) => void) | null = null;

      const sessionA: PeerSyncSession = {
        onMessage: (h) => {
          aMessageHandler = h;
        },
        onClose: (h) => {
          aCloseHandlers.push(h);
        },
        close() {
          if (aClosed) return;
          aClosed = true;
          aCloseHandlers.forEach((h) => h());
        },
        async sendMessage(data) {
          await Promise.resolve();
          if (!aClosed) bMessageHandler?.(data);
        },
      };

      const sessionB: PeerSyncSession = {
        onMessage: (h) => {
          bMessageHandler = h;
        },
        onClose: (h) => {
          bCloseHandlers.push(h);
        },
        close() {
          bCloseHandlers.forEach((h) => h());
        },
        async sendMessage(data) {
          const decoded = decodePeerMessage(data);
          if (decoded.type === 'sync_complete') {
            // Drop sync_complete; fire A's close instead — simulates the buffer clear that
            // MCSession does on disconnect before the message is delivered to the peer.
            await Promise.resolve();
            await Promise.resolve();
            sessionA.close();
            return;
          }
          await Promise.resolve();
          aMessageHandler?.(data);
        },
      };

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
        computeMissingUpdates: jest.fn().mockResolvedValue([
          {
            senderInstanceId: 'remote-instance',
            senderSequence: 1,
            updateData: new Uint8Array([0xab]),
          },
        ]),
      });

      const protoA = new PeerSyncProtocol(depsA);
      const protoB = new PeerSyncProtocol(depsB);
      await Promise.all([protoA.run(sessionA), protoB.run(sessionB)]);

      const record = protoA.getRecentSessions()[0]!;
      expect(record.errors).toHaveLength(0);
    });
  });
});
