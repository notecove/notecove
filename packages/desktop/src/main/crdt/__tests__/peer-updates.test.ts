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
    loadFolderTree: jest.fn().mockResolvedValue({ doc: new Y.Doc() }),
    writeFolderUpdate: jest.fn().mockResolvedValue(1),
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
});
