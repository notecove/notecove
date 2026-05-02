/**
 * Peer Update Tests for CRDTManagerImpl
 *
 * Tests for the 'peer' origin behavior:
 * - 'peer' origin in doc.on('update') broadcasts but does NOT write to disk
 * - applyPeerUpdateIfLoaded() applies update to loaded doc with 'peer' origin, no-op if unloaded
 * - applyPendingPeerUpdates() applies DB rows to a freshly loaded note doc
 */

import * as Y from 'yjs';
import { CRDTManagerImpl } from '../crdt-manager';
import { PeerPendingUpdatesRepository } from '../../database/peer-pending-updates-repository';
import type { AppendLogManager } from '@shared/storage';
import type { SqliteDatabase } from '../../database/database';

// Mock the shared dependencies (same pattern as crdt-manager.test.ts)
jest.mock('@shared/storage', () => {
  const actual = jest.requireActual('@shared/storage');
  return {
    ...actual,
    DocumentSnapshot: {
      ...actual.DocumentSnapshot,
      createEmpty: jest.fn(() => {
        const doc = new (jest.requireActual('yjs').Doc)() as Y.Doc;
        let vectorClock: Record<string, { sequence: number; offset: number; file: string }> = {};
        return {
          getDoc: jest.fn(() => doc),
          destroy: jest.fn(),
          applyUpdate: jest.fn(
            (
              update: Uint8Array,
              _instanceId: string,
              _sequence: number,
              _offset: number,
              _file: string,
              origin?: unknown
            ) => {
              Y.applyUpdate(doc, update, origin);
            }
          ),
          getSnapshot: jest.fn().mockResolvedValue({ state: new Uint8Array(), vectorClock: {} }),
          getVectorClock: jest.fn(() => ({ ...vectorClock })),
          updateVectorClock: jest.fn(
            (
              newVectorClock: Record<string, { sequence: number; offset: number; file: string }>
            ) => {
              vectorClock = { ...newVectorClock };
            }
          ),
          replaceWith: jest.fn(
            (
              _state: Uint8Array,
              newVectorClock: Record<string, { sequence: number; offset: number; file: string }>
            ) => {
              vectorClock = { ...newVectorClock };
            }
          ),
        };
      }),
      fromStorage: jest.fn((state: Uint8Array, initialVectorClock: Record<string, unknown>) => {
        const doc = new (jest.requireActual('yjs').Doc)() as Y.Doc;
        Y.applyUpdate(doc, state);
        let vectorClock: Record<string, unknown> = { ...initialVectorClock };
        return {
          getDoc: jest.fn(() => doc),
          destroy: jest.fn(),
          applyUpdate: jest.fn(
            (
              update: Uint8Array,
              _instanceId: string,
              _sequence: number,
              _offset: number,
              _file: string,
              origin?: unknown
            ) => {
              Y.applyUpdate(doc, update, origin);
            }
          ),
          getSnapshot: jest.fn().mockResolvedValue({ state: new Uint8Array(), vectorClock: {} }),
          getVectorClock: jest.fn(() => ({ ...vectorClock })),
          updateVectorClock: jest.fn((newVectorClock: Record<string, unknown>) => {
            vectorClock = { ...newVectorClock };
          }),
          replaceWith: jest.fn((_state: Uint8Array, newVectorClock: Record<string, unknown>) => {
            vectorClock = { ...newVectorClock };
          }),
        };
      }),
    },
  };
});

function createMockStorageManager(): jest.Mocked<AppendLogManager> {
  return {
    getInstanceId: jest.fn().mockReturnValue('test-instance'),
    getSDPath: jest.fn((sdId: string) => `/mock/storage/${sdId}`),
    loadNote: jest.fn().mockResolvedValue({ doc: new Y.Doc(), vectorClock: {} }),
    loadTask: jest.fn().mockResolvedValue({ doc: new Y.Doc(), vectorClock: {} }),
    writeNoteUpdate: jest.fn().mockResolvedValue({ sequence: 1, offset: 0, file: 'test.crdtlog' }),
    loadFolderTree: jest.fn().mockResolvedValue({ doc: new Y.Doc(), vectorClock: {} }),
    writeFolderUpdate: jest.fn().mockResolvedValue(1),
    loadProjects: jest.fn().mockResolvedValue({ doc: new Y.Doc(), vectorClock: {} }),
    writeProjectsUpdate: jest.fn().mockResolvedValue(1),
    saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<AppendLogManager>;
}

function createMockDatabase(): jest.Mocked<SqliteDatabase> {
  return {
    getNote: jest.fn().mockResolvedValue({ sdId: 'default' }),
    getNotes: jest.fn().mockResolvedValue([]),
    getTaskRepository: jest.fn().mockReturnValue({
      getTask: jest.fn().mockResolvedValue(null),
    }),
  } as unknown as jest.Mocked<SqliteDatabase>;
}

describe('CRDTManagerImpl peer update handling', () => {
  let manager: CRDTManagerImpl;
  let mockStorageManager: jest.Mocked<AppendLogManager>;
  let mockDatabase: jest.Mocked<SqliteDatabase>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockStorageManager = createMockStorageManager();
    mockDatabase = createMockDatabase();
    manager = new CRDTManagerImpl(mockStorageManager, mockDatabase);
  });

  afterEach(() => {
    manager.destroy();
  });

  describe("'peer' origin in doc.on('update')", () => {
    it('should broadcast the update but NOT write to disk', async () => {
      const broadcastCallback = jest.fn();
      manager.setBroadcastCallback(broadcastCallback);

      await manager.loadNote('test-note', 'test-sd');
      const doc = manager.getDocument('test-note')!;

      // Apply an update with 'peer' origin directly on the Y.Doc
      const peerDoc = new Y.Doc();
      peerDoc.getText('content').insert(0, 'hello from peer');
      const peerUpdate = Y.encodeStateAsUpdate(peerDoc);

      Y.applyUpdate(doc, peerUpdate, 'peer');

      // Give async handlers time to run
      await new Promise((r) => setTimeout(r, 10));

      // Should broadcast the update
      expect(broadcastCallback).toHaveBeenCalledWith('test-note', expect.any(Uint8Array));

      // Should NOT write to disk (handleUpdate → writeNoteUpdate should not be called)
      expect(mockStorageManager.writeNoteUpdate).not.toHaveBeenCalled();
    });
  });

  describe('applyPeerUpdateIfLoaded', () => {
    it('should apply update with peer origin to a loaded note', async () => {
      await manager.loadNote('test-note', 'test-sd');
      const doc = manager.getDocument('test-note')!;

      // Use a Y.Map key that does not conflict with NoteDoc's built-in types
      const peerDoc = new Y.Doc();
      peerDoc.getMap('peer-meta').set('flag', true);
      const peerUpdate = Y.encodeStateAsUpdate(peerDoc);

      await manager.applyPeerUpdateIfLoaded('test-note', peerUpdate);

      expect(doc.getMap('peer-meta').get('flag')).toBe(true);
    });

    it('should NOT write to disk when applying peer update', async () => {
      await manager.loadNote('test-note', 'test-sd');

      const peerDoc = new Y.Doc();
      peerDoc.getText('content').insert(0, 'peer content');
      const peerUpdate = Y.encodeStateAsUpdate(peerDoc);

      await manager.applyPeerUpdateIfLoaded('test-note', peerUpdate);
      await new Promise((r) => setTimeout(r, 10));

      expect(mockStorageManager.writeNoteUpdate).not.toHaveBeenCalled();
    });

    it('should be a no-op when the note is not loaded', async () => {
      const peerDoc = new Y.Doc();
      peerDoc.getText('content').insert(0, 'peer content');
      const peerUpdate = Y.encodeStateAsUpdate(peerDoc);

      // Should not throw
      await expect(
        manager.applyPeerUpdateIfLoaded('not-loaded-note', peerUpdate)
      ).resolves.toBeUndefined();

      expect(mockStorageManager.writeNoteUpdate).not.toHaveBeenCalled();
    });

    it('should broadcast when applying peer update to loaded note', async () => {
      const broadcastCallback = jest.fn();
      manager.setBroadcastCallback(broadcastCallback);

      await manager.loadNote('test-note', 'test-sd');

      const peerDoc = new Y.Doc();
      peerDoc.getText('content').insert(0, 'peer content');
      const peerUpdate = Y.encodeStateAsUpdate(peerDoc);

      await manager.applyPeerUpdateIfLoaded('test-note', peerUpdate);
      await new Promise((r) => setTimeout(r, 10));

      expect(broadcastCallback).toHaveBeenCalledWith('test-note', expect.any(Uint8Array));
    });
  });

  describe('peer_pending_updates cleanup on iCloud delivery', () => {
    let mockPeerRepo: jest.Mocked<PeerPendingUpdatesRepository>;

    beforeEach(() => {
      mockPeerRepo = {
        insert: jest.fn().mockResolvedValue(undefined),
        getByItem: jest.fn().mockResolvedValue([]),
        deleteUpToSequence: jest.fn().mockResolvedValue(undefined),
        getAllPendingGroups: jest.fn().mockResolvedValue([]),
      } as unknown as jest.Mocked<PeerPendingUpdatesRepository>;

      manager.setPeerPendingUpdatesRepository(mockPeerRepo);
    });

    describe('reloadNote', () => {
      it('calls deleteUpToSequence for each remote instance after reload', async () => {
        await manager.loadNote('note-abc', 'sd-1');

        mockStorageManager.loadNote = jest.fn().mockResolvedValue({
          doc: new Y.Doc(),
          vectorClock: {
            'remote-inst-1': { sequence: 7, offset: 100, file: 'a.crdtlog' },
            'remote-inst-2': { sequence: 3, offset: 50, file: 'b.crdtlog' },
          },
        });

        await manager.reloadNote('note-abc');

        expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
          'note-abc',
          'note',
          'remote-inst-1',
          7
        );
        expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
          'note-abc',
          'note',
          'remote-inst-2',
          3
        );
      });

      it('does NOT call deleteUpToSequence for the local instance', async () => {
        await manager.loadNote('note-abc', 'sd-1');

        mockStorageManager.loadNote = jest.fn().mockResolvedValue({
          doc: new Y.Doc(),
          vectorClock: {
            'test-instance': { sequence: 5, offset: 100, file: 'local.crdtlog' },
            'remote-inst-1': { sequence: 2, offset: 50, file: 'remote.crdtlog' },
          },
        });

        await manager.reloadNote('note-abc');

        expect(mockPeerRepo.deleteUpToSequence).not.toHaveBeenCalledWith(
          'note-abc',
          'note',
          'test-instance',
          expect.any(Number)
        );
        expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
          'note-abc',
          'note',
          'remote-inst-1',
          2
        );
      });

      it('uses item type task for task notes', async () => {
        mockDatabase.getTaskRepository = jest.fn().mockReturnValue({
          getTask: jest.fn().mockResolvedValue({ noteId: 'task-xyz', projectId: 'proj-1' }),
        });
        await manager.loadNote('task-xyz', 'sd-1', true);

        mockStorageManager.loadTask = jest.fn().mockResolvedValue({
          doc: new Y.Doc(),
          vectorClock: {
            'remote-inst-1': { sequence: 4, offset: 80, file: 'task.crdtlog' },
          },
        });
        mockStorageManager.loadNote = jest.fn().mockResolvedValue({
          doc: new Y.Doc(),
          vectorClock: {
            'remote-inst-1': { sequence: 4, offset: 80, file: 'task.crdtlog' },
          },
        });

        await manager.reloadNote('task-xyz');

        expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
          'task-xyz',
          'task',
          'remote-inst-1',
          4
        );
      });

      it('does not call deleteUpToSequence when no peerPendingUpdatesRepo is set', async () => {
        const freshManager = new CRDTManagerImpl(mockStorageManager, mockDatabase);
        await freshManager.loadNote('note-def', 'sd-1');

        mockStorageManager.loadNote = jest.fn().mockResolvedValue({
          doc: new Y.Doc(),
          vectorClock: {
            'remote-inst-1': { sequence: 5, offset: 100, file: 'x.crdtlog' },
          },
        });

        await expect(freshManager.reloadNote('note-def')).resolves.toBeUndefined();
        freshManager.destroy();
      });
    });

    describe('syncFromOtherInstances', () => {
      it('calls deleteUpToSequence for each remote instance after sync', async () => {
        await manager.loadNote('note-sync', 'sd-1');

        mockStorageManager.loadNote = jest.fn().mockResolvedValue({
          doc: new Y.Doc(),
          vectorClock: {
            'remote-inst-a': { sequence: 10, offset: 200, file: 'a.crdtlog' },
            'remote-inst-b': { sequence: 6, offset: 150, file: 'b.crdtlog' },
          },
        });

        await manager.syncFromOtherInstances('note-sync', 'sd-1');

        expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
          'note-sync',
          'note',
          'remote-inst-a',
          10
        );
        expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
          'note-sync',
          'note',
          'remote-inst-b',
          6
        );
      });

      it('does NOT call deleteUpToSequence for the local instance in syncFromOtherInstances', async () => {
        await manager.loadNote('note-sync', 'sd-1');

        mockStorageManager.loadNote = jest.fn().mockResolvedValue({
          doc: new Y.Doc(),
          vectorClock: {
            'test-instance': { sequence: 9, offset: 300, file: 'local.crdtlog' },
            'remote-inst-a': { sequence: 4, offset: 100, file: 'remote.crdtlog' },
          },
        });

        await manager.syncFromOtherInstances('note-sync', 'sd-1');

        expect(mockPeerRepo.deleteUpToSequence).not.toHaveBeenCalledWith(
          'note-sync',
          'note',
          'test-instance',
          expect.any(Number)
        );
        expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
          'note-sync',
          'note',
          'remote-inst-a',
          4
        );
      });

      it('uses item type task when syncing a task note', async () => {
        mockDatabase.getTaskRepository = jest.fn().mockReturnValue({
          getTask: jest.fn().mockResolvedValue({ noteId: 'task-sync', projectId: 'proj-2' }),
        });
        await manager.loadNote('task-sync', 'sd-1', true);

        mockStorageManager.loadTask = jest.fn().mockResolvedValue({
          doc: new Y.Doc(),
          vectorClock: {
            'remote-inst-a': { sequence: 8, offset: 120, file: 'task.crdtlog' },
          },
        });

        await manager.syncFromOtherInstances('task-sync', 'sd-1');

        expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
          'task-sync',
          'task',
          'remote-inst-a',
          8
        );
      });
    });
  });

  describe('applyPendingPeerUpdates on loadNote', () => {
    let mockPeerRepo: jest.Mocked<PeerPendingUpdatesRepository>;

    beforeEach(() => {
      mockPeerRepo = {
        insert: jest.fn().mockResolvedValue(undefined),
        getByItem: jest.fn().mockResolvedValue([]),
        deleteUpToSequence: jest.fn().mockResolvedValue(undefined),
      } as unknown as jest.Mocked<PeerPendingUpdatesRepository>;

      manager.setPeerPendingUpdatesRepository(mockPeerRepo);
    });

    it('should query peer_pending_updates for note on load', async () => {
      await manager.loadNote('test-note', 'test-sd');

      expect(mockPeerRepo.getByItem).toHaveBeenCalledWith('test-note', 'note');
    });

    it('should apply pending peer updates to the Y.Doc on load', async () => {
      const peerDoc = new Y.Doc();
      peerDoc.getMap('peer-meta').set('loaded-flag', 42);
      const peerUpdate = Y.encodeStateAsUpdate(peerDoc);

      mockPeerRepo.getByItem.mockResolvedValueOnce([
        {
          id: 'row1',
          itemId: 'test-note',
          itemType: 'note',
          senderInstanceId: 'peer-inst',
          senderSequence: 3,
          updateData: peerUpdate,
          receivedAt: Date.now(),
        },
      ]);

      await manager.loadNote('test-note', 'test-sd');
      const doc = manager.getDocument('test-note')!;

      expect(doc.getMap('peer-meta').get('loaded-flag')).toBe(42);
    });

    it('should NOT write to disk when applying pending peer updates on load', async () => {
      const peerDoc = new Y.Doc();
      peerDoc.getText('content').insert(0, 'pending');
      const peerUpdate = Y.encodeStateAsUpdate(peerDoc);

      mockPeerRepo.getByItem.mockResolvedValueOnce([
        {
          id: 'row1',
          itemId: 'test-note',
          itemType: 'note',
          senderInstanceId: 'peer-inst',
          senderSequence: 1,
          updateData: peerUpdate,
          receivedAt: Date.now(),
        },
      ]);

      await manager.loadNote('test-note', 'test-sd');
      await new Promise((r) => setTimeout(r, 10));

      expect(mockStorageManager.writeNoteUpdate).not.toHaveBeenCalled();
    });

    it('should query with item type task for task notes', async () => {
      // isTask = true
      mockDatabase.getTaskRepository = jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue({ noteId: 'test-task', projectId: 'proj-1' }),
      });

      await manager.loadNote('test-task', 'test-sd', true);

      expect(mockPeerRepo.getByItem).toHaveBeenCalledWith('test-task', 'task');
    });
  });

  describe('runStartupSweep', () => {
    let mockPeerRepo: jest.Mocked<PeerPendingUpdatesRepository>;

    beforeEach(() => {
      mockPeerRepo = {
        insert: jest.fn().mockResolvedValue(undefined),
        getByItem: jest.fn().mockResolvedValue([]),
        deleteUpToSequence: jest.fn().mockResolvedValue(undefined),
        getAllPendingGroups: jest.fn().mockResolvedValue([]),
      } as unknown as jest.Mocked<PeerPendingUpdatesRepository>;
      manager.setPeerPendingUpdatesRepository(mockPeerRepo);
    });

    it('is a no-op when peerPendingUpdatesRepo is not set', async () => {
      // Create a manager without a repo
      const freshManager = new CRDTManagerImpl(mockStorageManager, mockDatabase);
      await freshManager.runStartupSweep();
      expect(mockPeerRepo.getAllPendingGroups).not.toHaveBeenCalled();
      freshManager.destroy();
    });

    it('is a no-op when getAllPendingGroups returns empty', async () => {
      mockPeerRepo.getAllPendingGroups.mockResolvedValue([]);
      await manager.runStartupSweep();
      expect(mockPeerRepo.deleteUpToSequence).not.toHaveBeenCalled();
    });

    it('cleans up a note entry using the vector clock from disk', async () => {
      mockPeerRepo.getAllPendingGroups.mockResolvedValue([
        { itemId: 'note-abc', itemType: 'note', senderInstanceId: 'remote-inst' },
      ]);
      mockDatabase.getNote = jest.fn().mockResolvedValue({ sdId: 'sd-123' });
      mockStorageManager.loadNote.mockResolvedValueOnce({
        doc: new Y.Doc(),
        vectorClock: { 'remote-inst': { sequence: 7, offset: 100, file: 'a.crdtlog' } },
      });

      await manager.runStartupSweep();

      expect(mockStorageManager.loadNote).toHaveBeenCalledWith('sd-123', 'note-abc');
      expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
        'note-abc',
        'note',
        'remote-inst',
        7
      );
    });

    it('cleans up a task entry using the vector clock from disk', async () => {
      mockPeerRepo.getAllPendingGroups.mockResolvedValue([
        { itemId: 'task-xyz', itemType: 'task', senderInstanceId: 'remote-inst' },
      ]);
      mockDatabase.getTaskRepository = jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue({ sdId: 'sd-456' }),
      });
      mockStorageManager.loadTask.mockResolvedValueOnce({
        doc: new Y.Doc(),
        vectorClock: { 'remote-inst': { sequence: 3, offset: 50, file: 'task.crdtlog' } },
      });

      await manager.runStartupSweep();

      expect(mockStorageManager.loadTask).toHaveBeenCalledWith('sd-456', 'task-xyz');
      expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
        'task-xyz',
        'task',
        'remote-inst',
        3
      );
    });

    it('cleans up a folder entry using sdId = itemId', async () => {
      mockPeerRepo.getAllPendingGroups.mockResolvedValue([
        { itemId: 'sd-folder', itemType: 'folder', senderInstanceId: 'remote-inst' },
      ]);
      mockStorageManager.loadFolderTree.mockResolvedValueOnce({
        doc: new Y.Doc(),
        vectorClock: { 'remote-inst': { sequence: 9, offset: 200, file: 'folder.crdtlog' } },
      });

      await manager.runStartupSweep();

      expect(mockStorageManager.loadFolderTree).toHaveBeenCalledWith('sd-folder');
      expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
        'sd-folder',
        'folder',
        'remote-inst',
        9
      );
    });

    it('cleans up a project entry using sdId = itemId', async () => {
      mockPeerRepo.getAllPendingGroups.mockResolvedValue([
        { itemId: 'sd-proj', itemType: 'project', senderInstanceId: 'remote-inst' },
      ]);
      mockStorageManager.loadProjects.mockResolvedValueOnce({
        doc: new Y.Doc(),
        vectorClock: { 'remote-inst': { sequence: 11, offset: 300, file: 'proj.crdtlog' } },
      });

      await manager.runStartupSweep();

      expect(mockStorageManager.loadProjects).toHaveBeenCalledWith('sd-proj');
      expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
        'sd-proj',
        'project',
        'remote-inst',
        11
      );
    });

    it('skips a note when the sender is not in the vector clock', async () => {
      mockPeerRepo.getAllPendingGroups.mockResolvedValue([
        { itemId: 'note-abc', itemType: 'note', senderInstanceId: 'unknown-inst' },
      ]);
      mockDatabase.getNote = jest.fn().mockResolvedValue({ sdId: 'sd-123' });
      mockStorageManager.loadNote.mockResolvedValueOnce({
        doc: new Y.Doc(),
        vectorClock: { 'other-inst': { sequence: 5, offset: 0, file: 'a.crdtlog' } },
      });

      await manager.runStartupSweep();

      expect(mockPeerRepo.deleteUpToSequence).not.toHaveBeenCalled();
    });

    it('skips a note when the DB has no record for it', async () => {
      mockPeerRepo.getAllPendingGroups.mockResolvedValue([
        { itemId: 'note-gone', itemType: 'note', senderInstanceId: 'remote-inst' },
      ]);
      mockDatabase.getNote = jest.fn().mockResolvedValue(null);

      await manager.runStartupSweep();

      expect(mockStorageManager.loadNote).not.toHaveBeenCalled();
      expect(mockPeerRepo.deleteUpToSequence).not.toHaveBeenCalled();
    });

    it('loads each item once even when multiple senders have rows', async () => {
      mockPeerRepo.getAllPendingGroups.mockResolvedValue([
        { itemId: 'note-abc', itemType: 'note', senderInstanceId: 'remote-A' },
        { itemId: 'note-abc', itemType: 'note', senderInstanceId: 'remote-B' },
      ]);
      mockDatabase.getNote = jest.fn().mockResolvedValue({ sdId: 'sd-123' });
      mockStorageManager.loadNote.mockResolvedValueOnce({
        doc: new Y.Doc(),
        vectorClock: {
          'remote-A': { sequence: 4, offset: 0, file: 'a.crdtlog' },
          'remote-B': { sequence: 6, offset: 0, file: 'b.crdtlog' },
        },
      });

      await manager.runStartupSweep();

      // Loaded only once despite two groups
      expect(mockStorageManager.loadNote).toHaveBeenCalledTimes(1);
      expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
        'note-abc',
        'note',
        'remote-A',
        4
      );
      expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
        'note-abc',
        'note',
        'remote-B',
        6
      );
    });
  });
});
