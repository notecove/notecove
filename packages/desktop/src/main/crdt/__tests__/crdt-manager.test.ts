/**
 * Tests for CRDTManagerImpl
 *
 * Tests the CRDT document management functionality including:
 * - Note loading/unloading
 * - Update application
 * - Folder tree management
 * - Activity logging
 * - Snapshot management
 */

import * as Y from 'yjs';
import { CRDTManagerImpl } from '../crdt-manager';
import type { AppendLogManager, ActivityLogger, NoteVectorClock } from '@shared/storage';
import type { SqliteDatabase } from '../../database/database';

// Mock the shared dependencies
jest.mock('@shared/storage', () => {
  const actual = jest.requireActual('@shared/storage');
  return {
    ...actual,
    DocumentSnapshot: {
      ...actual.DocumentSnapshot,
      createEmpty: jest.fn(() => {
        // Create one doc that persists for this snapshot instance
        const doc = new (jest.requireActual('yjs').Doc)() as Y.Doc;
        let vectorClock: Record<string, { sequence: number; offset: number; file: string }> = {};
        return {
          getDoc: jest.fn(() => doc),
          destroy: jest.fn(),
          applyUpdate: jest.fn(
            (
              update: Uint8Array,
              instanceId: string,
              sequence: number,
              offset: number,
              file: string,
              origin?: unknown
            ) => {
              // Actually apply the update to the doc with origin
              Y.applyUpdate(doc, update, origin);
              // Update vector clock to match real DocumentSnapshot behavior
              vectorClock[instanceId] = { sequence, offset, file };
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
          recordExternalUpdate: jest.fn(
            (instanceId: string, sequence: number, offset: number, file: string) => {
              vectorClock[instanceId] = { sequence, offset, file };
            }
          ),
        };
      }),
      fromStorage: jest.fn((state: Uint8Array, initialVectorClock: NoteVectorClock) => {
        // Create one doc that persists for this snapshot instance
        const doc = new (jest.requireActual('yjs').Doc)() as Y.Doc;
        Y.applyUpdate(doc, state);
        let vectorClock: Record<string, { sequence: number; offset: number; file: string }> = {
          ...initialVectorClock,
        };
        return {
          getDoc: jest.fn(() => doc),
          destroy: jest.fn(),
          applyUpdate: jest.fn(
            (
              update: Uint8Array,
              instanceId: string,
              sequence: number,
              offset: number,
              file: string,
              origin?: unknown
            ) => {
              // Actually apply the update to the doc with origin
              Y.applyUpdate(doc, update, origin);
              // Update vector clock to match real DocumentSnapshot behavior
              vectorClock[instanceId] = { sequence, offset, file };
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
          recordExternalUpdate: jest.fn(
            (instanceId: string, sequence: number, offset: number, file: string) => {
              vectorClock[instanceId] = { sequence, offset, file };
            }
          ),
        };
      }),
    },
  };
});

// Create mock storage manager factory
function createMockStorageManager(): jest.Mocked<AppendLogManager> {
  return {
    getInstanceId: jest.fn().mockReturnValue('test-instance'),
    getSDPath: jest.fn((sdId: string) => `/mock/storage/${sdId}`),
    loadNote: jest.fn().mockResolvedValue({
      doc: new Y.Doc(),
      vectorClock: {},
    }),
    writeNoteUpdate: jest.fn().mockResolvedValue({
      sequence: 1,
      offset: 0,
      file: 'test.crdtlog',
    }),
    loadFolderTree: jest.fn().mockResolvedValue({
      doc: new Y.Doc(),
    }),
    writeFolderUpdate: jest.fn().mockResolvedValue(1),
    saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<AppendLogManager>;
}

// Create mock database factory
function createMockDatabase(): jest.Mocked<SqliteDatabase> {
  return {
    getNote: jest.fn().mockResolvedValue({ sdId: 'default' }),
    getNotes: jest.fn().mockResolvedValue([]),
    getTaskRepository: jest.fn().mockReturnValue({
      getTask: jest.fn().mockResolvedValue(null),
    }),
  } as unknown as jest.Mocked<SqliteDatabase>;
}

// Create mock activity logger factory
function createMockActivityLogger(): jest.Mocked<ActivityLogger> {
  return {
    recordActivity: jest.fn().mockResolvedValue(undefined),
    recordActivityWithRetry: jest.fn().mockResolvedValue(undefined),
    recordNoteActivity: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<ActivityLogger>;
}

describe('CRDTManagerImpl', () => {
  let manager: CRDTManagerImpl;
  let mockStorageManager: jest.Mocked<AppendLogManager>;
  let mockDatabase: jest.Mocked<SqliteDatabase>;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockStorageManager = createMockStorageManager();
    mockDatabase = createMockDatabase();
    manager = new CRDTManagerImpl(mockStorageManager, mockDatabase);
  });

  afterEach(() => {
    manager.destroy();
    jest.useRealTimers();
  });

  describe('setBroadcastCallback', () => {
    it('should store the broadcast callback', () => {
      const callback = jest.fn();
      manager.setBroadcastCallback(callback);
      // The callback is stored internally, we can verify it's called when updates occur
      expect(callback).not.toHaveBeenCalled(); // Just setting doesn't call it
    });
  });

  describe('getDocument', () => {
    it('should return undefined for non-loaded notes', () => {
      const doc = manager.getDocument('non-existent-note');
      expect(doc).toBeUndefined();
    });
  });

  describe('getNoteDoc', () => {
    it('should return undefined for non-loaded notes', () => {
      const noteDoc = manager.getNoteDoc('non-existent-note');
      expect(noteDoc).toBeUndefined();
    });
  });

  describe('getLoadedNotes', () => {
    it('should return empty array when no notes loaded', () => {
      const notes = manager.getLoadedNotes();
      expect(notes).toEqual([]);
    });
  });

  describe('getFolderTree', () => {
    it('should return undefined for non-loaded folder trees', () => {
      const folderTree = manager.getFolderTree('non-existent-sd');
      expect(folderTree).toBeUndefined();
    });
  });

  describe('setActivityLogger', () => {
    it('should register an activity logger for an SD', () => {
      const mockLogger = createMockActivityLogger();
      manager.setActivityLogger('test-sd', mockLogger);
      // Activity logger is stored internally - we verify by using recordMoveActivity
    });
  });

  describe('recordMoveActivity', () => {
    it('should record activity when logger is registered', async () => {
      const mockLogger = createMockActivityLogger();
      manager.setActivityLogger('test-sd', mockLogger);

      await manager.recordMoveActivity('note-123', 'test-sd');

      expect(mockLogger.recordNoteActivity).toHaveBeenCalledWith('note-123', 1);
    });

    it('should not throw when logger is not registered', async () => {
      // No logger registered for 'unknown-sd'
      await expect(manager.recordMoveActivity('note-123', 'unknown-sd')).resolves.toBeUndefined();
    });

    it('should not throw when logger.recordNoteActivity fails', async () => {
      const mockLogger = createMockActivityLogger();
      mockLogger.recordNoteActivity.mockRejectedValueOnce(new Error('Activity logging failed'));
      manager.setActivityLogger('test-sd', mockLogger);

      await expect(manager.recordMoveActivity('note-123', 'test-sd')).resolves.toBeUndefined();
    });
  });

  describe('flush', () => {
    it('should resolve immediately when no pending updates', async () => {
      await expect(manager.flush()).resolves.toBeUndefined();
    });
  });

  describe('getPendingSnapshotCount', () => {
    it('should return 0 when no notes loaded', () => {
      const count = manager.getPendingSnapshotCount();
      expect(count).toBe(0);
    });
  });

  describe('flushSnapshots', () => {
    it('should resolve immediately when no notes need snapshots', async () => {
      const onProgress = jest.fn();
      await manager.flushSnapshots(onProgress);
      expect(onProgress).not.toHaveBeenCalled();
    });
  });

  describe('destroy', () => {
    it('should clean up resources', () => {
      // Just verify it doesn't throw
      manager.destroy();
    });

    it('should be callable multiple times', () => {
      manager.destroy();
      manager.destroy(); // Should not throw
    });

    it('should destroy loaded reference docs (gh#131 fix-now item)', async () => {
      await manager.loadReferenceDoc('sd-1', 'ref-1');
      const refDoc = manager.getReferenceDoc('ref-1');
      expect(refDoc).toBeDefined();

      manager.destroy();

      expect(refDoc!.doc.isDestroyed).toBe(true);
    });
  });

  describe('unloadNote', () => {
    it('should not throw for non-existent notes', async () => {
      await expect(manager.unloadNote('non-existent')).resolves.toBeUndefined();
    });

    it('should only decrement refCount when refCount > 1', async () => {
      // Load note twice to get refCount = 2
      await manager.loadNote('test-note', 'test-sd');
      await manager.loadNote('test-note', 'test-sd');

      // Note should still be loaded
      expect(manager.getLoadedNotes()).toContain('test-note');

      // First unload - decrements refCount to 1, note stays loaded
      await manager.unloadNote('test-note');
      expect(manager.getLoadedNotes()).toContain('test-note');

      // Second unload - decrements refCount to 0, note is removed
      await manager.unloadNote('test-note');
      expect(manager.getLoadedNotes()).not.toContain('test-note');
    });

    // Use real timers: this test relies on real microtask ordering between the
    // in-flight unloadNote() and a concurrent loadNote() landing while it awaits.
    it('should not evict a note that was reloaded while unload was waiting on pending updates', async () => {
      jest.useRealTimers();

      // Control exactly when the disk write backing the pending update resolves,
      // so unloadNote's `await Promise.all(this.pendingUpdates)` stays pending
      // long enough for a concurrent loadNote() to race in.
      let resolveWrite!: () => void;
      mockStorageManager.writeNoteUpdate = jest.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveWrite = () => resolve({ sequence: 1, offset: 0, file: 'test.crdtlog' });
          })
      );

      await manager.loadNote('race-note', 'test-sd');
      const doc = manager.getDocument('race-note');
      expect(doc).toBeDefined();

      // Produce a local update so unloadNote has a pending write to wait on.
      doc!.getMap('race-test-map').set('key', 'value');

      // refCount drops to 0, but unloadNote must wait for the pending write above
      // before it's allowed to actually evict the document.
      const unloadPromise = manager.unloadNote('race-note');

      // While unloadNote is still waiting, a second consumer (e.g. another window)
      // reloads the same note - this is a legitimate cache hit since the document
      // has not been deleted yet, and should bump refCount back up to 1.
      await manager.loadNote('race-note', 'test-sd');

      // Now let the pending write complete, unblocking unloadNote's wait.
      resolveWrite();
      await unloadPromise;

      // The note must still be loaded: a new consumer claimed it before the
      // original unload finished, so the original unload must not evict it.
      expect(manager.getLoadedNotes()).toContain('race-note');
      expect(manager.getDocument('race-note')).toBeDefined();

      jest.useFakeTimers();
    });
  });

  describe('forceUnloadNote', () => {
    it('should not throw for non-existent notes', () => {
      expect(() => manager.forceUnloadNote('non-existent')).not.toThrow();
    });

    it('should unload note even when refCount > 1', async () => {
      // Load note twice to get refCount = 2
      await manager.loadNote('test-note', 'test-sd');
      await manager.loadNote('test-note', 'test-sd');

      // Note should be loaded
      expect(manager.getLoadedNotes()).toContain('test-note');

      // Force unload should remove it regardless of refCount
      manager.forceUnloadNote('test-note');
      expect(manager.getLoadedNotes()).not.toContain('test-note');
    });

    it('should allow fresh reload after force unload', async () => {
      // Load note multiple times
      await manager.loadNote('test-note', 'test-sd');
      await manager.loadNote('test-note', 'test-sd');
      await manager.loadNote('test-note', 'test-sd');

      // Force unload
      manager.forceUnloadNote('test-note');

      // Verify note is not loaded
      expect(manager.getDocument('test-note')).toBeUndefined();

      // Should be able to load it fresh
      await manager.loadNote('test-note', 'test-sd');
      expect(manager.getDocument('test-note')).toBeDefined();
    });
  });

  describe('loadNote', () => {
    // Use real timers for these tests since they involve real async operations
    beforeEach(() => {
      jest.useRealTimers();
    });

    afterEach(() => {
      jest.useFakeTimers();
    });

    it('should deduplicate concurrent loads of the same note', async () => {
      // Track how many times loadNote is called on the storage manager
      let loadCallCount = 0;
      mockStorageManager.loadNote = jest.fn().mockImplementation(async () => {
        loadCallCount++;
        // Simulate async disk read with a delay
        await new Promise((resolve) => setTimeout(resolve, 10));
        const doc = new Y.Doc();
        return {
          doc,
          vectorClock: {},
        };
      });

      // Call loadNote 5 times concurrently for the same note
      const loadPromises = [
        manager.loadNote('concurrent-note', 'test-sd'),
        manager.loadNote('concurrent-note', 'test-sd'),
        manager.loadNote('concurrent-note', 'test-sd'),
        manager.loadNote('concurrent-note', 'test-sd'),
        manager.loadNote('concurrent-note', 'test-sd'),
      ];

      // Wait for all loads to complete
      const docs = await Promise.all(loadPromises);

      // All 5 calls should return the same Y.Doc instance
      expect(docs[0]).toBe(docs[1]);
      expect(docs[1]).toBe(docs[2]);
      expect(docs[2]).toBe(docs[3]);
      expect(docs[3]).toBe(docs[4]);

      // Storage manager should only be called ONCE (not 5 times)
      expect(loadCallCount).toBe(1);
      expect(mockStorageManager.loadNote).toHaveBeenCalledTimes(1);

      // Note should have refCount of 5 (all 5 loads registered)
      expect(manager.getLoadedNotes()).toContain('concurrent-note');
    });

    it('should handle concurrent loads of different notes independently', async () => {
      let loadCallCount = 0;
      mockStorageManager.loadNote = jest.fn().mockImplementation(async (_sdId, _noteId) => {
        loadCallCount++;
        await new Promise((resolve) => setTimeout(resolve, 10));
        const doc = new Y.Doc();
        return {
          doc,
          vectorClock: {},
        };
      });

      // Load 3 different notes concurrently
      const loadPromises = [
        manager.loadNote('note-1', 'test-sd'),
        manager.loadNote('note-2', 'test-sd'),
        manager.loadNote('note-3', 'test-sd'),
      ];

      const docs = await Promise.all(loadPromises);

      // Each note should get its own Y.Doc instance
      expect(docs[0]).not.toBe(docs[1]);
      expect(docs[1]).not.toBe(docs[2]);
      expect(docs[0]).not.toBe(docs[2]);

      // Storage manager should be called 3 times (once per unique note)
      expect(loadCallCount).toBe(3);
      expect(mockStorageManager.loadNote).toHaveBeenCalledTimes(3);

      // All 3 notes should be loaded
      expect(manager.getLoadedNotes()).toContain('note-1');
      expect(manager.getLoadedNotes()).toContain('note-2');
      expect(manager.getLoadedNotes()).toContain('note-3');
    });
  });

  describe('applyUpdate', () => {
    it('should throw for non-loaded notes', async () => {
      const update = Y.encodeStateAsUpdate(new Y.Doc());
      await expect(manager.applyUpdate('non-existent', update)).rejects.toThrow(
        'Note non-existent not loaded'
      );
    });
  });

  describe('reloadNote', () => {
    it('should not throw for non-loaded notes', async () => {
      await expect(manager.reloadNote('non-existent')).resolves.toBeUndefined();
    });

    // gh#95: a corrupted (non-truncated) log record used to be silently swallowed
    // by applyLogRecords, which let loadNote() return a partial/regressed
    // reconstruction that reloadNote() would then blindly adopt via replaceWith(),
    // reverting the live document and corrupting its vector clock. Now that
    // applyLogRecords hard-fails on genuine corruption, loadNote() rejects, and
    // reloadNote() must propagate that rejection WITHOUT touching the live snapshot.
    it('should preserve the live document and vector clock when loadNote fails', async () => {
      const noteId = 'test-note-corrupt-reload';
      const sdId = 'test-sd';
      await manager.loadNote(noteId, sdId);

      const state = (manager as any).documents.get(noteId);
      const liveState = state.snapshot.getVectorClock();
      const replaceWithSpy = state.snapshot.replaceWith as jest.Mock;
      replaceWithSpy.mockClear();

      mockStorageManager.loadNote = jest
        .fn()
        .mockRejectedValue(new Error('Undecodable log file: TypeError: invalid utf-8'));

      await expect(manager.reloadNote(noteId)).rejects.toThrow('Undecodable log file');

      // The live in-memory snapshot must be untouched by the failed reload.
      expect(replaceWithSpy).not.toHaveBeenCalled();
      expect(state.snapshot.getVectorClock()).toEqual(liveState);
      expect((manager as any).documents.get(noteId)).toBe(state);
    });

    // 1.4 (gh#95 residual TOCTOU): loadNote() reconstructs from the on-disk snapshot +
    // log files, entirely independent of the live in-memory snapshot. If a log file is
    // genuinely truncated (not corrupt — still swallowed-and-continue by applyLogRecords,
    // per Storage Tenets) at the exact moment a concurrent writer (sync-agent-bridge's
    // applyFileChunk) is mid-append, loadNote() can legitimately return a vectorClock
    // whose sequence for some instance is LOWER than what the live snapshot already has
    // (e.g. a local edit recorded via recordExternalUpdate that hasn't been snapshotted to
    // disk yet, or a remote update whose tail hasn't landed). reloadNote() currently adopts
    // this via a destructive replaceWith(), regressing the live doc and vector clock.
    it('should not regress the live vector clock when a reload result is behind it for some instance (gh#95 TOCTOU)', async () => {
      const noteId = 'test-note-regression-reload';
      const sdId = 'test-sd';
      await manager.loadNote(noteId, sdId);

      const state = (manager as any).documents.get(noteId);
      const liveDoc = state.snapshot.getDoc() as Y.Doc;
      const liveText = liveDoc.getXmlFragment('content');
      const liveEl = new Y.XmlElement('paragraph');
      liveText.insert(0, [liveEl]);

      // Live snapshot is ahead: instance-1 at sequence 5 (e.g. a local edit already
      // recorded via recordExternalUpdate, not yet reflected in any on-disk snapshot).
      state.snapshot.replaceWith(Y.encodeStateAsUpdate(liveDoc), {
        'instance-1': { sequence: 5, offset: 1000, file: 'current.crdtlog' },
      });
      const liveVectorClockBefore = state.snapshot.getVectorClock();

      // Simulate loadNote() racing a truncated write: it reconstructs from disk and only
      // sees instance-1 up through sequence 3 (swallowed-and-continue truncation, per
      // applyLogRecords' truncation branch), with no knowledge of the live doc's content.
      mockStorageManager.loadNote = jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
        vectorClock: {
          'instance-1': { sequence: 3, offset: 400, file: 'current.crdtlog' },
        },
      });

      await manager.reloadNote(noteId);

      const vectorClockAfter = state.snapshot.getVectorClock();
      expect(vectorClockAfter['instance-1'].sequence).toBeGreaterThanOrEqual(
        liveVectorClockBefore['instance-1'].sequence
      );

      // The live doc's content (inserted before the regressed reload) must not be lost.
      const afterDoc = state.snapshot.getDoc();
      expect(afterDoc.getXmlFragment('content').length).toBeGreaterThanOrEqual(1);
    });

    // gh#92: two concurrent resolveLiveDocForEdit() calls for the same note (e.g. two
    // overlapping CLI edit requests) can each independently decide the live doc is stale
    // and call reloadNote(). Without coalescing, both would race through loadNote() +
    // replaceWith() against the same mutable state.snapshot concurrently, risking a lost
    // update or a destroyed-doc access. Concurrent calls must share a single in-flight
    // reload instead of racing separate ones.
    it('coalesces concurrent reloadNote() calls for the same note into a single in-flight reload', async () => {
      const noteId = 'test-note-concurrent-reload';
      const sdId = 'test-sd';
      await manager.loadNote(noteId, sdId);

      let loadNoteCalls = 0;
      let resolveLoad!: (value: {
        doc: Y.Doc;
        vectorClock: Record<string, { sequence: number; offset: number; file: string }>;
      }) => void;
      mockStorageManager.loadNote = jest.fn().mockImplementation(() => {
        loadNoteCalls++;
        return new Promise((resolve) => {
          resolveLoad = resolve;
        });
      });

      const first = manager.reloadNote(noteId);
      const second = manager.reloadNote(noteId);

      resolveLoad({ doc: new Y.Doc(), vectorClock: {} });
      await expect(Promise.all([first, second])).resolves.toBeDefined();

      expect(loadNoteCalls).toBe(1);
    });
  });

  describe('syncFromOtherInstances', () => {
    it('should skip if note is not loaded', async () => {
      const result = await manager.syncFromOtherInstances('non-existent-note', 'test-sd');
      expect(result).toBeUndefined();
      expect(mockStorageManager.loadNote).not.toHaveBeenCalled();
    });

    it('should read only new CRDT log files based on vector clock', async () => {
      // Create a note with initial content
      const noteId = 'test-note-vc';
      const sdId = 'test-sd';
      await manager.loadNote(noteId, sdId);

      // Simulate the note has vector clock showing instance-1 at seq 5
      const state = (manager as any).documents.get(noteId);
      const currentDoc = state.snapshot.getDoc() as Y.Doc;
      const currentState = Y.encodeStateAsUpdate(currentDoc);
      state.snapshot.replaceWith(currentState, {
        'instance-1': { sequence: 5, offset: 1000, file: 'old.crdtlog' },
      });

      // Mock storage to return doc with new content and updated vector clock
      mockStorageManager.loadNote = jest.fn().mockResolvedValue({
        doc: (() => {
          const doc = new Y.Doc();
          const text = doc.getText('test-content');
          text.insert(0, 'new content');
          return doc;
        })(),
        vectorClock: {
          'instance-1': { sequence: 7, offset: 2000, file: 'new1.crdtlog' },
          'instance-2': { sequence: 3, offset: 500, file: 'new2.crdtlog' },
        },
      });

      await manager.syncFromOtherInstances(noteId, sdId);

      // Should have called loadNote to get new records
      expect(mockStorageManager.loadNote).toHaveBeenCalledWith(sdId, noteId);

      // Vector clock should be updated
      const vectorClock = state.snapshot.getVectorClock();
      expect(vectorClock['instance-1'].sequence).toBe(7);
      expect(vectorClock['instance-2']).toBeDefined();
    });

    it('should apply updates incrementally without destroying the doc', async () => {
      const noteId = 'test-note-incremental';
      const sdId = 'test-sd';
      await manager.loadNote(noteId, sdId);

      const state = (manager as any).documents.get(noteId);
      const originalDoc = state.snapshot.getDoc();
      const originalDocId = originalDoc.guid;

      // Add some initial content
      const text = originalDoc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      text.insert(0, [para]);

      // Mock new updates from storage
      mockStorageManager.loadNote = jest.fn().mockResolvedValue({
        doc: (() => {
          const doc = new Y.Doc();
          const fragment = doc.getXmlFragment('content');
          const p = new Y.XmlElement('paragraph');
          const t = new Y.XmlText();
          t.insert(0, 'New content');
          p.insert(0, [t]);
          fragment.insert(0, [p]);
          return doc;
        })(),
        vectorClock: {
          'instance-2': { sequence: 1, offset: 100, file: 'new.crdtlog' },
        },
      });

      await manager.syncFromOtherInstances(noteId, sdId);

      // Doc should NOT be destroyed/recreated
      const afterDoc = state.snapshot.getDoc();
      expect(afterDoc.guid).toBe(originalDocId);

      // Should still reference the same doc object
      expect(afterDoc).toBe(originalDoc);
    });

    it('should save DB snapshot after sync', async () => {
      const noteId = 'test-note-snapshot';
      const sdId = 'test-sd';
      await manager.loadNote(noteId, sdId);

      mockStorageManager.loadNote = jest.fn().mockResolvedValue({
        doc: (() => {
          const doc = new Y.Doc();
          const fragment = doc.getXmlFragment('content');
          const para = new Y.XmlElement('paragraph');
          fragment.insert(0, [para]);
          return doc;
        })(),
        vectorClock: {
          'instance-2': { sequence: 1, offset: 100, file: 'new.crdtlog' },
        },
      });

      // Verify snapshot is saved after sync
      const saveSnapshotSpy = jest.spyOn(mockStorageManager, 'saveNoteSnapshot');

      await manager.syncFromOtherInstances(noteId, sdId);

      // Should have called saveNoteSnapshot with the note's sdId and noteId
      expect(saveSnapshotSpy).toHaveBeenCalledWith(
        sdId,
        noteId,
        expect.any(Uint8Array),
        expect.any(Object)
      );

      // Verify vector clock was updated
      const state = (manager as any).documents.get(noteId);
      const vectorClock = state.snapshot.getVectorClock();
      expect(vectorClock['instance-2']).toBeDefined();
      expect(vectorClock['instance-2'].sequence).toBe(1);
    });

    it('should do nothing if no new updates (vector clock already current)', async () => {
      const noteId = 'test-note-noupdate';
      const sdId = 'test-sd';
      await manager.loadNote(noteId, sdId);

      const state = (manager as any).documents.get(noteId);
      const currentDoc = state.snapshot.getDoc() as Y.Doc;
      const currentState = Y.encodeStateAsUpdate(currentDoc);
      state.snapshot.replaceWith(currentState, {
        'instance-1': { sequence: 5, offset: 1000, file: 'current.crdtlog' },
      });

      // Mock storage returns same vector clock (no new updates)
      mockStorageManager.loadNote = jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
        vectorClock: {
          'instance-1': { sequence: 5, offset: 1000, file: 'current.crdtlog' },
        },
      });

      const saveSnapshotSpy = jest.spyOn(mockStorageManager, 'saveNoteSnapshot');

      await manager.syncFromOtherInstances(noteId, sdId);

      // Should still save snapshot (defensive), but doc shouldn't change
      expect(saveSnapshotSpy).toHaveBeenCalled();
    });

    it('should broadcast incremental updates to renderer', async () => {
      const noteId = 'test-note-broadcast';
      const sdId = 'test-sd';
      await manager.loadNote(noteId, sdId);

      const broadcastSpy = jest.spyOn(manager as any, 'broadcastUpdate');

      mockStorageManager.loadNote = jest.fn().mockResolvedValue({
        doc: (() => {
          const doc = new Y.Doc();
          const text = doc.getText('broadcast-content');
          text.insert(0, 'New');
          return doc;
        })(),
        vectorClock: {
          'instance-2': { sequence: 1, offset: 100, file: 'new.crdtlog' },
        },
      });

      await manager.syncFromOtherInstances(noteId, sdId);

      // Should broadcast update
      expect(broadcastSpy).toHaveBeenCalled();
    });

    it('should handle multiple instances with different sequences', async () => {
      const noteId = 'test-note-multi';
      const sdId = 'test-sd';
      await manager.loadNote(noteId, sdId);

      const state = (manager as any).documents.get(noteId);
      const currentDoc = state.snapshot.getDoc() as Y.Doc;
      const currentState = Y.encodeStateAsUpdate(currentDoc);
      state.snapshot.replaceWith(currentState, {
        'instance-1': { sequence: 3, offset: 500, file: 'old1.crdtlog' },
        'instance-2': { sequence: 1, offset: 200, file: 'old2.crdtlog' },
      });

      mockStorageManager.loadNote = jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
        vectorClock: {
          'instance-1': { sequence: 5, offset: 800, file: 'new1.crdtlog' },
          'instance-2': { sequence: 4, offset: 600, file: 'new2.crdtlog' },
          'instance-3': { sequence: 2, offset: 300, file: 'new3.crdtlog' },
        },
      });

      await manager.syncFromOtherInstances(noteId, sdId);

      // All vector clocks should be updated
      const vectorClock = state.snapshot.getVectorClock();
      expect(vectorClock['instance-1'].sequence).toBe(5);
      expect(vectorClock['instance-2'].sequence).toBe(4);
      expect(vectorClock['instance-3'].sequence).toBe(2);
    });
  });
});

describe('CRDTManagerImpl - Integration', () => {
  let manager: CRDTManagerImpl;
  let mockStorageManager: jest.Mocked<AppendLogManager>;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();

    // Create a more realistic mock that returns a proper Y.Doc
    const mockDoc = new Y.Doc();
    mockStorageManager = {
      getInstanceId: jest.fn().mockReturnValue('test-instance'),
      getSDPath: jest.fn((sdId: string) => `/mock/storage/${sdId}`),
      loadNote: jest.fn().mockImplementation(() =>
        Promise.resolve({
          doc: mockDoc,
          vectorClock: {},
        })
      ),
      writeNoteUpdate: jest.fn().mockResolvedValue({
        sequence: 1,
        offset: 0,
        file: 'test.crdtlog',
      }),
      loadFolderTree: jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
      }),
      writeFolderUpdate: jest.fn().mockResolvedValue(undefined),
      saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<AppendLogManager>;

    manager = new CRDTManagerImpl(mockStorageManager);
  });

  afterEach(() => {
    manager.destroy();
    jest.useRealTimers();
  });

  describe('applyUpdate - double write bug', () => {
    it('should write to disk twice when applyUpdate is called (content + metadata)', async () => {
      // This test verifies the fix for the double-write bug where:
      // 1. applyUpdate() writes to disk
      // 2. applyUpdate() calls Y.applyUpdate() on the doc
      // 3. doc.on('update') fires and calls handleUpdate()
      // 4. handleUpdate() writes to disk AGAIN (BUG!)
      //
      // After the fix, the doc.on('update') listener should skip handleUpdate()
      // when the origin is 'ipc' (indicating the update came from applyUpdate).

      // Load a note first
      await manager.loadNote('test-note', 'test-sd');

      // Create an update
      const tempDoc = new Y.Doc();
      const content = tempDoc.getXmlFragment('content');
      const text = new Y.XmlText();
      text.insert(0, 'Hello World');
      content.insert(0, [text]);
      const update = Y.encodeStateAsUpdate(tempDoc);

      // Reset the mock to clear any calls from loading
      mockStorageManager.writeNoteUpdate.mockClear();

      // Apply the update via applyUpdate (IPC path)
      await manager.applyUpdate('test-note', update);

      // Give time for any async operations
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(100);

      // writeNoteUpdate should be called TWICE:
      // 1. The content update (from applyUpdate)
      // 2. The metadata update (modified timestamp)
      // Both are needed for proper cross-machine sync
      expect(mockStorageManager.writeNoteUpdate).toHaveBeenCalledTimes(2);
    }, 10000);
  });

  describe('applyUpdate - realistic double write bug', () => {
    // This test uses a more realistic mock that actually triggers Y.Doc update events
    // to properly demonstrate and verify the fix for the double-write bug
    let realisticManager: CRDTManagerImpl;
    let realisticMockStorageManager: jest.Mocked<AppendLogManager>;
    let testDoc: Y.Doc;
    let writeCallCount: number;

    beforeEach(() => {
      jest.useRealTimers(); // Need real timers for this test
      writeCallCount = 0;

      // Create a shared Y.Doc that will be returned by loadNote
      testDoc = new Y.Doc();

      // Track write calls with a counter that increments on each call
      realisticMockStorageManager = {
        getInstanceId: jest.fn().mockReturnValue('test-instance'),
        getSDPath: jest.fn((sdId: string) => `/mock/storage/${sdId}`),
        loadNote: jest.fn().mockImplementation(() => {
          return Promise.resolve({
            doc: testDoc,
            vectorClock: {},
          });
        }),
        writeNoteUpdate: jest.fn().mockImplementation(() => {
          writeCallCount++;
          return Promise.resolve({
            sequence: writeCallCount,
            offset: 0,
            file: `test_${writeCallCount}.crdtlog`,
          });
        }),
        loadFolderTree: jest.fn().mockResolvedValue({
          doc: new Y.Doc(),
        }),
        writeFolderUpdate: jest.fn().mockResolvedValue(undefined),
        saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
      } as unknown as jest.Mocked<AppendLogManager>;

      realisticManager = new CRDTManagerImpl(realisticMockStorageManager);
    });

    afterEach(() => {
      realisticManager.destroy();
      testDoc.destroy();
    });

    it('should NOT double-write when applyUpdate is called via IPC', async () => {
      // Load a note - this sets up the doc.on('update') listener
      await realisticManager.loadNote('test-note', 'test-sd');

      // Create an update by modifying a different doc
      const sourceDoc = new Y.Doc();
      const content = sourceDoc.getXmlFragment('content');
      const text = new Y.XmlText();
      text.insert(0, 'Hello World');
      content.insert(0, [text]);
      const update = Y.encodeStateAsUpdate(sourceDoc);

      // Reset write count
      writeCallCount = 0;
      realisticMockStorageManager.writeNoteUpdate.mockClear();

      // Apply the update via applyUpdate (IPC path)
      // This should:
      // 1. Call writeNoteUpdate once
      // 2. Call snapshot.applyUpdate() which calls Y.applyUpdate(doc, update, origin)
      // 3. Y.Doc fires 'update' event
      // 4. The listener should check origin and NOT call handleUpdate() for 'ipc' origin
      await realisticManager.applyUpdate('test-note', update);

      // Wait for any async handlers to complete
      await new Promise((resolve) => setTimeout(resolve, 100));

      // writeNoteUpdate should be called TWICE:
      // 1. The content update (from applyUpdate)
      // 2. The metadata update (modified timestamp, written via event handler)
      // Both are needed for proper cross-machine sync - the metadata update must be
      // on disk so other instances can see the modified timestamp
      expect(realisticMockStorageManager.writeNoteUpdate).toHaveBeenCalledTimes(2);

      sourceDoc.destroy();
    });
  });

  describe('applyUpdate - deletion activity logging', () => {
    // Regression test: Y.js deletions must trigger activity log recording.
    // Bug: The no-op check used Y.encodeStateVector() which only tracks insertions.
    // Deletions mark existing items as tombstones without changing the state vector,
    // causing them to be incorrectly treated as no-ops and skipping activity logging.
    // Fix: Use Y.snapshot() which includes both state vector AND delete set.

    let deletionManager: CRDTManagerImpl;
    let deletionMockStorageManager: jest.Mocked<AppendLogManager>;
    let deletionDoc: Y.Doc;
    let writeCallCount: number;

    beforeEach(() => {
      jest.useRealTimers();
      writeCallCount = 0;
      deletionDoc = new Y.Doc();

      deletionMockStorageManager = {
        getInstanceId: jest.fn().mockReturnValue('test-instance'),
        getSDPath: jest.fn((sdId: string) => `/mock/storage/${sdId}`),
        loadNote: jest.fn().mockImplementation(() => {
          return Promise.resolve({
            doc: deletionDoc,
            vectorClock: {},
          });
        }),
        writeNoteUpdate: jest.fn().mockImplementation(() => {
          writeCallCount++;
          return Promise.resolve({
            sequence: writeCallCount,
            offset: 0,
            file: `test_${writeCallCount}.crdtlog`,
          });
        }),
        loadFolderTree: jest.fn().mockResolvedValue({ doc: new Y.Doc() }),
        writeFolderUpdate: jest.fn().mockResolvedValue(undefined),
        saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
      } as unknown as jest.Mocked<AppendLogManager>;

      deletionManager = new CRDTManagerImpl(deletionMockStorageManager);
    });

    afterEach(() => {
      deletionManager.destroy();
      deletionDoc.destroy();
    });

    it('should record activity log for deletion updates (not treat them as no-ops)', async () => {
      // Set up activity logger with recordActivityWithRetry (the method actually called by the code)
      const mockLogger = {
        recordActivity: jest.fn().mockResolvedValue(undefined),
        recordActivityWithRetry: jest.fn().mockResolvedValue(undefined),
        recordNoteActivity: jest.fn().mockResolvedValue(undefined),
      } as unknown as jest.Mocked<ActivityLogger>;
      deletionManager.setActivityLogger('test-sd', mockLogger);

      // Load a note
      await deletionManager.loadNote('test-note', 'test-sd');
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Insert some text first via IPC (so the state vector reflects our client)
      const insertDoc = new Y.Doc();
      const insertContent = insertDoc.getXmlFragment('content');
      const text = new Y.XmlText();
      text.insert(0, 'Hello World');
      insertContent.insert(0, [text]);
      const insertUpdate = Y.encodeStateAsUpdate(insertDoc);

      await deletionManager.applyUpdate('test-note', insertUpdate);
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Clear mocks to track only the deletion
      (mockLogger.recordActivityWithRetry as jest.Mock).mockClear();
      writeCallCount = 0;
      deletionMockStorageManager.writeNoteUpdate.mockClear();

      // Now DELETE the text — this is the critical operation
      // We need to create a deletion update from the same doc context
      const loadedDoc = deletionManager.getDocument('test-note')!;

      // Create a source doc that has the same state, then delete from it
      const sourceDoc = new Y.Doc();
      Y.applyUpdate(sourceDoc, Y.encodeStateAsUpdate(loadedDoc));
      const sourceFragment = sourceDoc.getXmlFragment('content');
      if (sourceFragment.length > 0) {
        sourceFragment.delete(0, sourceFragment.length);
      }

      // Get just the deletion update (diff from loaded state)
      const deleteUpdate = Y.encodeStateAsUpdate(sourceDoc, Y.encodeStateVector(loadedDoc));

      // Apply the deletion via IPC path
      await deletionManager.applyUpdate('test-note', deleteUpdate);
      await new Promise((resolve) => setTimeout(resolve, 100));

      // The deletion MUST record activity (not be treated as no-op)
      expect(mockLogger.recordActivityWithRetry).toHaveBeenCalled();

      sourceDoc.destroy();
      insertDoc.destroy();
    });
  });

  describe('loadFolderTree', () => {
    it('should load a folder tree for an SD', async () => {
      const folderTree = await manager.loadFolderTree('test-sd');
      expect(folderTree).toBeDefined();
      expect(mockStorageManager.loadFolderTree).toHaveBeenCalledWith('test-sd');
    });

    it('should return cached folder tree on subsequent loads', async () => {
      const folderTree1 = await manager.loadFolderTree('test-sd');
      const folderTree2 = await manager.loadFolderTree('test-sd');

      expect(folderTree1).toBe(folderTree2);
      expect(mockStorageManager.loadFolderTree).toHaveBeenCalledTimes(1);
    });

    it('should NOT create demo folders for new SD', async () => {
      // New SDs should start with an empty folder tree
      const folderTree = await manager.loadFolderTree('test-sd-id');
      const folders = folderTree.getAllFolders();

      // Folder tree should be empty - no demo folders
      expect(folders.length).toBe(0);
    });
  });

  describe('checkCRDTLogExists', () => {
    it('should return false when log directory does not exist', async () => {
      const result = await manager.checkCRDTLogExists('note-123', 'test-sd', 'instance-1', 5);
      expect(result).toBe(false);
    });
  });
});

describe('CRDTManagerImpl - checkCRDTLogExists with truncated files', () => {
  // This test suite verifies that checkCRDTLogExists returns false when files are truncated,
  // even if the expected sequence number exists in complete records.
  //
  // Bug: When a CRDT log file is partially synced (common with iCloud/Dropbox), the file
  // contains a valid expected sequence in complete records BUT has a truncated record at
  // the end. The old logic returned true because hasExpectedSeq was true, but this caused
  // reloadNote() to read truncated content.
  //
  // Fix: Always return false if any file is incomplete, even if expected sequence is found.

  let manager: CRDTManagerImpl;
  let mockStorageManager: jest.Mocked<AppendLogManager>;
  let tempDir: string;

  beforeEach(async () => {
    jest.useRealTimers(); // Need real timers for filesystem operations

    // Create temp directory for test files
    const os = await import('os');
    const path = await import('path');
    const fs = await import('fs/promises');
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'crdt-test-'));

    mockStorageManager = {
      getInstanceId: jest.fn().mockReturnValue('test-instance'),
      getSDPath: jest.fn().mockReturnValue(tempDir),
      loadNote: jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
        vectorClock: {},
      }),
      writeNoteUpdate: jest.fn().mockResolvedValue({
        sequence: 1,
        offset: 0,
        file: 'test.crdtlog',
      }),
      loadFolderTree: jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
      }),
      writeFolderUpdate: jest.fn().mockResolvedValue(undefined),
      saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<AppendLogManager>;

    manager = new CRDTManagerImpl(mockStorageManager);
  });

  afterEach(async () => {
    manager.destroy();
    // Clean up temp directory
    const fs = await import('fs/promises');
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('should return false when file has expected sequence but ends with truncated record', async () => {
    // This is the key bug we're fixing:
    // - File has sequence 5 in a complete record (hasExpectedSeq = true)
    // - File also has a truncated record at the end (hasIncompleteFile = true)
    // - Old logic: returns true (BUG!)
    // - New logic: returns false (correct, because truncated content would be missed)

    const fs = await import('fs/promises');
    const path = await import('path');
    const { createLogFile, writeLogRecord } = await import('@shared/storage');

    // Create directory structure: {tempDir}/notes/{noteId}/logs/
    const noteId = 'test-note-123';
    const instanceId = 'remote-instance';
    const logsDir = path.join(tempDir, 'notes', noteId, 'logs');
    await fs.mkdir(logsDir, { recursive: true });

    // Create a log file with:
    // - Complete record with sequence 5 (the expected sequence)
    // - Truncated record at the end (simulating partial cloud sync)
    const completeLogFile = createLogFile([
      { timestamp: Date.now(), sequence: 5, data: new Uint8Array([1, 2, 3]) },
    ]);

    // Add a partial record: write length prefix claiming 100 bytes, but only provide 10
    // This simulates a partial sync where the file was cut off mid-record
    const partialRecordStart = writeLogRecord(Date.now(), 6, new Uint8Array(50));
    // Truncate it to just the length prefix + a few bytes (not the full record)
    const truncatedPart = partialRecordStart.slice(0, 15);

    // Combine: complete file + truncated record
    const truncatedFile = new Uint8Array(completeLogFile.length + truncatedPart.length);
    truncatedFile.set(completeLogFile, 0);
    truncatedFile.set(truncatedPart, completeLogFile.length);

    // Write to disk with proper filename format: {instanceId}_{timestamp}.crdtlog
    const logFilename = `${instanceId}_${Date.now()}.crdtlog`;
    await fs.writeFile(path.join(logsDir, logFilename), truncatedFile);

    // Call checkCRDTLogExists with expected sequence 5
    // This SHOULD return false because the file is truncated
    // (even though sequence 5 exists in a complete record)
    const result = await manager.checkCRDTLogExists(noteId, 'test-sd', instanceId, 5);

    // With the fix, this should be false because hasIncompleteFile = true
    // Without the fix, this would be true (the bug)
    expect(result).toBe(false);
  });

  it('should return true when file has expected sequence and is complete', async () => {
    // Control test: verify that complete files still return true

    const fs = await import('fs/promises');
    const path = await import('path');
    const { createLogFile } = await import('@shared/storage');

    const noteId = 'test-note-456';
    const instanceId = 'remote-instance';
    const logsDir = path.join(tempDir, 'notes', noteId, 'logs');
    await fs.mkdir(logsDir, { recursive: true });

    // Create a complete log file with sequence 5
    const completeLogFile = createLogFile([
      { timestamp: Date.now(), sequence: 5, data: new Uint8Array([1, 2, 3]) },
    ]);

    const logFilename = `${instanceId}_${Date.now()}.crdtlog`;
    await fs.writeFile(path.join(logsDir, logFilename), completeLogFile);

    const result = await manager.checkCRDTLogExists(noteId, 'test-sd', instanceId, 5);

    // Complete file with expected sequence should return true
    expect(result).toBe(true);
  });

  it('should return false when file is truncated and expected sequence not found', async () => {
    // This was already working, but verify it still works

    const fs = await import('fs/promises');
    const path = await import('path');
    const { createLogFile, writeLogRecord } = await import('@shared/storage');

    const noteId = 'test-note-789';
    const instanceId = 'remote-instance';
    const logsDir = path.join(tempDir, 'notes', noteId, 'logs');
    await fs.mkdir(logsDir, { recursive: true });

    // Create a file with sequence 3, but we'll ask for sequence 5
    // Also truncate it
    const completeLogFile = createLogFile([
      { timestamp: Date.now(), sequence: 3, data: new Uint8Array([1, 2, 3]) },
    ]);

    const partialRecordStart = writeLogRecord(Date.now(), 4, new Uint8Array(50));
    const truncatedPart = partialRecordStart.slice(0, 15);

    const truncatedFile = new Uint8Array(completeLogFile.length + truncatedPart.length);
    truncatedFile.set(completeLogFile, 0);
    truncatedFile.set(truncatedPart, completeLogFile.length);

    const logFilename = `${instanceId}_${Date.now()}.crdtlog`;
    await fs.writeFile(path.join(logsDir, logFilename), truncatedFile);

    // Ask for sequence 5 which doesn't exist
    const result = await manager.checkCRDTLogExists(noteId, 'test-sd', instanceId, 5);

    // Should return false (sequence not found + file incomplete)
    expect(result).toBe(false);
  });
});

describe('CRDTManagerImpl - checkCRDTLogExists with chatChannel itemType', () => {
  // Bug: the baseDir ternary for sharded storage only knew about 'task' and 'reference';
  // 'chat-channel' fell through to the 'notes' baseDir, so checkCRDTLogExists always
  // returned false for channels even when their log files existed under channels/.

  let manager: CRDTManagerImpl;
  let mockStorageManager: jest.Mocked<AppendLogManager>;
  let tempDir: string;

  beforeEach(async () => {
    jest.useRealTimers();

    const os = await import('os');
    const path = await import('path');
    const fs = await import('fs/promises');
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'crdt-test-'));

    mockStorageManager = {
      getInstanceId: jest.fn().mockReturnValue('test-instance'),
      getSDPath: jest.fn().mockReturnValue(tempDir),
      loadNote: jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
        vectorClock: {},
      }),
      writeNoteUpdate: jest.fn().mockResolvedValue({
        sequence: 1,
        offset: 0,
        file: 'test.crdtlog',
      }),
      loadFolderTree: jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
      }),
      writeFolderUpdate: jest.fn().mockResolvedValue(undefined),
      saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<AppendLogManager>;

    manager = new CRDTManagerImpl(mockStorageManager);
  });

  afterEach(async () => {
    manager.destroy();
    const fs = await import('fs/promises');
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('should find channel log files under channels/, not notes/', async () => {
    const fs = await import('fs/promises');
    const path = await import('path');
    const { createLogFile } = await import('@shared/storage');

    const channelId = 'test-channel-123';
    const instanceId = 'remote-instance';
    // Legacy (unsharded) path, matching checkCRDTLogExists's fallback lookup.
    const logsDir = path.join(tempDir, 'channels', channelId, 'logs');
    await fs.mkdir(logsDir, { recursive: true });

    const completeLogFile = createLogFile([
      { timestamp: Date.now(), sequence: 5, data: new Uint8Array([1, 2, 3]) },
    ]);
    const logFilename = `${instanceId}_${Date.now()}.crdtlog`;
    await fs.writeFile(path.join(logsDir, logFilename), completeLogFile);

    const result = await manager.checkCRDTLogExists(
      channelId,
      'test-sd',
      instanceId,
      5,
      'chat-channel'
    );

    expect(result).toBe(true);
  });
});

describe('CRDTManagerImpl - checkCRDTLogExists with compressed .crdtlog.zst files', () => {
  // Bug: checkCRDTLogExists called LogReader.readRecords without the decompress option.
  // For .crdtlog.zst files this throws "Compressed log file requires decompress option",
  // which was caught by the outer catch (returning false) rather than reading the file.
  // Result: desktop never sees iOS edits stored in compressed log files.

  let manager: CRDTManagerImpl;
  let mockStorageManager: jest.Mocked<AppendLogManager>;
  let tempDir: string;

  beforeEach(async () => {
    jest.useRealTimers();
    const os = await import('os');
    const path = await import('path');
    const fs = await import('fs/promises');
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'crdt-zst-test-'));

    mockStorageManager = {
      getInstanceId: jest.fn().mockReturnValue('test-instance'),
      getSDPath: jest.fn().mockReturnValue(tempDir),
      loadNote: jest.fn().mockResolvedValue({ doc: new Y.Doc(), vectorClock: {} }),
      writeNoteUpdate: jest
        .fn()
        .mockResolvedValue({ sequence: 1, offset: 0, file: 'test.crdtlog' }),
      loadFolderTree: jest.fn().mockResolvedValue({ doc: new Y.Doc() }),
      writeFolderUpdate: jest.fn().mockResolvedValue(undefined),
      saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<AppendLogManager>;

    manager = new CRDTManagerImpl(mockStorageManager);
  });

  afterEach(async () => {
    manager.destroy();
    const fs = await import('fs/promises');
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('should return true when only .crdtlog.zst files exist and contain the expected sequence', async () => {
    const fs = await import('fs/promises');
    const path = await import('path');
    const { createLogFile } = await import('@shared/storage');
    const { compress } = await import('../../../main/utils/compression');

    const noteId = 'test-note-zst';
    const profileId = 'test-profile';
    const instanceId = 'remote-ios-instance';
    const logsDir = path.join(tempDir, 'notes', noteId, 'logs');
    await fs.mkdir(logsDir, { recursive: true });

    // Create a valid log file, then compress it
    const logData = createLogFile([
      { timestamp: Date.now(), sequence: 7, data: new Uint8Array([1, 2, 3]) },
    ]);
    const compressed = await compress(Buffer.from(logData));

    // Write as .crdtlog.zst with the correct naming convention
    const timestamp = Date.now();
    const zstFilename = `${profileId}.${instanceId}.${timestamp}.crdtlog.zst`;
    await fs.writeFile(path.join(logsDir, zstFilename), compressed);

    const result = await manager.checkCRDTLogExists(noteId, 'test-sd', instanceId, 7);

    // After fix: should return true because compressed file has sequence 7
    expect(result).toBe(true);
  });

  it('should gracefully skip empty/corrupt .crdtlog.zst files (9-byte zstd-of-empty)', async () => {
    const fs = await import('fs/promises');
    const path = await import('path');
    const { compress } = await import('../../../main/utils/compression');

    const noteId = 'test-note-corrupt-zst';
    const profileId = 'test-profile';
    const instanceId = 'remote-ios-instance-corrupt';
    const logsDir = path.join(tempDir, 'notes', noteId, 'logs');
    await fs.mkdir(logsDir, { recursive: true });

    // Simulate the corrupt 9-byte .crdtlog.zst that iOS creates when createLogFileFromUpdate
    // returned '' (now fixed): zstd-compressed empty data
    const corruptCompressed = await compress(Buffer.from(new Uint8Array(0)));

    const timestamp = Date.now();
    const zstFilename = `${profileId}.${instanceId}.${timestamp}.crdtlog.zst`;
    await fs.writeFile(path.join(logsDir, zstFilename), corruptCompressed);

    // Should not throw — should return false gracefully (no sequences found)
    const result = await manager.checkCRDTLogExists(noteId, 'test-sd', instanceId, 5);
    expect(result).toBe(false);
  });
});

describe('CRDTManagerImpl - Concurrent applyUpdate Race Condition', () => {
  // This test suite verifies the fix for the CRDT sequence violation bug.
  //
  // Bug: During rapid typing, concurrent IPC calls to applyUpdate() cause
  // sequence violations because the snapshot.applyUpdate() calls happen
  // when each async write completes, not in the order they started.
  //
  // Example: Three concurrent applyUpdate calls:
  // 1. Call #1 awaits writeNoteUpdate → gets seq=1
  // 2. Call #2 awaits writeNoteUpdate → gets seq=2
  // 3. Call #3 awaits writeNoteUpdate → gets seq=3
  //
  // If the async continuations resolve out of order (e.g., seq=2 before seq=1),
  // the snapshot.applyUpdate(seq=2) is called when expecting seq=1 → VIOLATION!
  //
  // Fix: Add an operation queue to CRDTManager.applyUpdate() that serializes
  // the entire operation (write + snapshot update) per note.

  let manager: CRDTManagerImpl;
  let mockStorageManager: jest.Mocked<AppendLogManager>;
  let mockDatabase: jest.Mocked<SqliteDatabase>;

  // Import the real DocumentSnapshot type for accessing internal state
  type RealDocumentSnapshot = import('@shared/storage').DocumentSnapshot;

  beforeEach(() => {
    jest.useRealTimers(); // Need real timers for async operations

    mockStorageManager = {
      getInstanceId: jest.fn().mockReturnValue('test-instance'),
      getSDPath: jest.fn((sdId: string) => `/mock/storage/${sdId}`),
      loadNote: jest.fn(),
      writeNoteUpdate: jest.fn(),
      loadFolderTree: jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
      }),
      writeFolderUpdate: jest.fn().mockResolvedValue(undefined),
      saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<AppendLogManager>;

    // Mock database with getTaskRepository so loadNote's isTask() check works
    const mockTaskRepo = {
      getTask: jest.fn().mockResolvedValue(null),
    };
    mockDatabase = {
      getNote: jest.fn().mockResolvedValue({
        id: 'test-note',
        sdId: 'test-sd',
        title: 'Test Note',
        modified: 1000,
      }),
      getNotes: jest.fn().mockResolvedValue([]),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      getTaskRepository: jest.fn().mockReturnValue(mockTaskRepo),
    } as unknown as jest.Mocked<SqliteDatabase>;

    manager = new CRDTManagerImpl(mockStorageManager, mockDatabase);
  });

  afterEach(() => {
    manager.destroy();
  });

  it('should serialize concurrent applyUpdate calls to prevent sequence violations', async () => {
    // Set up loadNote to return an empty doc (loadNoteWithRetry will create a
    // DocumentSnapshot from this, then destroy the doc — so we use a fresh Y.Doc)
    mockStorageManager.loadNote.mockResolvedValue({
      doc: new Y.Doc(),
      vectorClock: {},
    });

    await manager.loadNote('test-note', 'test-sd');

    // Access the manager's internal snapshot (created by loadNoteWithRetry)
    const state = (
      manager as unknown as {
        documents: Map<string, { snapshot: RealDocumentSnapshot }>;
      }
    ).documents.get('test-note');
    expect(state).toBeDefined();

    // Create three incremental updates. Each builds on the previous state
    // so that when applied in order to an empty doc, they produce valid CRDT state.
    const sourceDoc = new Y.Doc();
    sourceDoc.getText('test').insert(0, 'A');
    const update1 = Y.encodeStateAsUpdate(sourceDoc);

    sourceDoc.getText('test').insert(1, 'B');
    const update2Full = Y.encodeStateAsUpdate(sourceDoc);

    sourceDoc.getText('test').insert(2, 'C');
    const update3Full = Y.encodeStateAsUpdate(sourceDoc);

    // We need the full state updates (not incremental diffs) because the manager's
    // snapshot applies Y.applyUpdate which handles deduplication internally.

    // Set up writeNoteUpdate with controlled promises to observe serialization
    type ResolverType = (value: { sequence: number; offset: number; file: string }) => void;
    const resolvers: ResolverType[] = [];
    let callCount = 0;

    // Create notification promises so we can wait for each writeNoteUpdate call
    const writeCallPromises: Array<Promise<void>> = [];
    const writeCallResolvers: Array<() => void> = [];
    for (let i = 0; i < 3; i++) {
      writeCallPromises.push(
        new Promise<void>((resolve) => {
          writeCallResolvers.push(resolve);
        })
      );
    }

    mockStorageManager.writeNoteUpdate.mockImplementation(() => {
      const myCallNumber = callCount++;
      if (myCallNumber < 3) {
        // Controlled promises for the 3 applyUpdate calls
        return new Promise((resolve) => {
          resolvers.push(resolve);
          writeCallResolvers[myCallNumber]?.();
        });
      }
      // Auto-resolve any extra calls (e.g., from handleUpdate triggered by metadata changes)
      return Promise.resolve({ sequence: myCallNumber + 1, offset: 0, file: 'extra.log' });
    });

    // Use skipTimestampUpdate to prevent noteDoc.updateMetadata from triggering
    // handleUpdate → writeNoteUpdate calls that interleave with our controlled promises.
    // We're testing operation queue serialization, not timestamp behavior.
    const promise1 = manager.applyUpdate('test-note', update1, true);
    const promise2 = manager.applyUpdate('test-note', update2Full, true);
    const promise3 = manager.applyUpdate('test-note', update3Full, true);

    // With the operation queue: calls are serialized, so only #1 reaches
    // writeNoteUpdate initially. Each subsequent call waits for the previous
    // one to complete before proceeding.

    // Wait for first operation to reach writeNoteUpdate
    await writeCallPromises[0];
    expect(resolvers.length).toBe(1); // Only first operation has started
    resolvers[0]!({ sequence: 1, offset: 0, file: 'test1.log' });

    // Wait for second operation to start (it was queued behind the first)
    await writeCallPromises[1];
    expect(resolvers.length).toBe(2);
    resolvers[1]!({ sequence: 2, offset: 100, file: 'test2.log' });

    // Wait for third operation
    await writeCallPromises[2];
    expect(resolvers.length).toBe(3);
    resolvers[2]!({ sequence: 3, offset: 200, file: 'test3.log' });

    // All three should complete without sequence violation errors
    await Promise.all([promise1, promise2, promise3]);

    // Verify all updates were applied in correct order via vector clock
    const vectorClock = state!.snapshot.getVectorClock();
    expect(vectorClock['test-instance']?.sequence).toBe(3);

    // Verify writeNoteUpdate was called 3 times for the applyUpdate operations
    expect(mockStorageManager.writeNoteUpdate).toHaveBeenCalledTimes(3);

    // Clean up
    sourceDoc.destroy();
  }, 10000); // 10 second timeout

  it('should serialize a local edit (handleUpdate) against a concurrent in-flight applyUpdate (IPC) for the same note (gh#92)', async () => {
    // Bug: DocumentSnapshot.applyUpdate() (used by applyUpdate/executeApplyUpdate) is a
    // synchronous, sequence-checked write that does NOT participate in DocumentSnapshot's
    // internal operationLock, while recordExternalUpdate() (used by handleUpdate) does. So
    // applyUpdate() and handleUpdate() need to share ONE per-note queue (applyUpdateQueues)
    // or a local edit landing while an IPC edit's disk write is still in flight can have its
    // handleUpdate() call reach the vector clock out of order, throwing a spurious
    // "Sequence violation" error.
    mockStorageManager.loadNote.mockResolvedValue({
      doc: new Y.Doc(),
      vectorClock: {},
    });

    await manager.loadNote('test-note', 'test-sd');

    const state = (
      manager as unknown as {
        documents: Map<string, { snapshot: RealDocumentSnapshot }>;
      }
    ).documents.get('test-note');
    expect(state).toBeDefined();

    const liveDoc = manager.getDocument('test-note');
    expect(liveDoc).toBeDefined();

    // Full-state update representing an IPC edit (applyUpdate), built from a separate doc
    // so it merges cleanly into the empty live doc.
    const sourceDoc = new Y.Doc();
    sourceDoc.getText('test').insert(0, 'A');
    const ipcUpdate = Y.encodeStateAsUpdate(sourceDoc);

    let callCount = 0;
    let firstCallResolve:
      ((value: { sequence: number; offset: number; file: string }) => void) | undefined;
    const firstCallStarted = new Promise<void>((resolveStarted) => {
      mockStorageManager.writeNoteUpdate.mockImplementation(() => {
        const myCallNumber = callCount++;
        if (myCallNumber === 0) {
          // The applyUpdate() call's write: held open until we resolve it below.
          return new Promise((resolve) => {
            firstCallResolve = resolve;
            resolveStarted();
          });
        }
        // Any later call (the local edit's handleUpdate() write) auto-resolves.
        return Promise.resolve({
          sequence: myCallNumber + 1,
          offset: 0,
          file: `h${myCallNumber}.log`,
        });
      });
    });

    // Start the IPC edit; its write to storage is held open by the mock above.
    const applyPromise = manager.applyUpdate('test-note', ipcUpdate, true);
    await firstCallStarted;
    expect(mockStorageManager.writeNoteUpdate).toHaveBeenCalledTimes(1);

    // While the IPC edit's write is still pending, make a local edit on the live doc.
    // This fires doc.on('update') with the default (local) origin, which calls
    // handleUpdate(). If handleUpdate() isn't queued behind the in-flight applyUpdate
    // operation, its write would start immediately, racing the one above.
    liveDoc!.transact(() => {
      liveDoc!.getText('local').insert(0, 'B');
    });

    // Give any wrongly-unserialized handleUpdate() a chance to reach writeNoteUpdate.
    await Promise.resolve();
    await Promise.resolve();
    expect(mockStorageManager.writeNoteUpdate).toHaveBeenCalledTimes(1);

    // Now let the IPC edit's write complete.
    firstCallResolve!({ sequence: 1, offset: 0, file: 'ipc.log' });
    await applyPromise;

    // The local edit's handleUpdate() should now proceed and complete without a
    // sequence-violation error.
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(mockStorageManager.writeNoteUpdate).toHaveBeenCalledTimes(2);
    const vectorClock = state!.snapshot.getVectorClock();
    expect(vectorClock['test-instance']?.sequence).toBe(2);

    sourceDoc.destroy();
  }, 10000);
});

describe('CRDTManagerImpl - Modified Timestamp Updates', () => {
  // Tests for the feature: "When a note is edited, its modified timestamp should update"
  // This test suite verifies that applyUpdate updates the modified timestamp in:
  // 1. CRDT metadata (via NoteDoc.updateMetadata)
  // 2. SqliteDatabase cache (via database.upsertNote)
  // 3. Broadcasts an event to renderer (via modifiedUpdateCallback)

  let manager: CRDTManagerImpl;
  let mockStorageManager: jest.Mocked<AppendLogManager>;
  let mockDatabase: jest.Mocked<SqliteDatabase>;
  let testDoc: Y.Doc;

  beforeEach(() => {
    jest.useRealTimers(); // Need real timers for async operations

    // Create a shared Y.Doc that will be returned by loadNote
    testDoc = new Y.Doc();

    mockStorageManager = {
      getInstanceId: jest.fn().mockReturnValue('test-instance'),
      getSDPath: jest.fn((sdId: string) => `/mock/storage/${sdId}`),
      loadNote: jest.fn().mockImplementation(() => {
        return Promise.resolve({
          doc: testDoc,
          vectorClock: {},
        });
      }),
      writeNoteUpdate: jest.fn().mockImplementation(() => {
        return Promise.resolve({
          sequence: 1,
          offset: 0,
          file: 'test.crdtlog',
        });
      }),
      loadFolderTree: jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
      }),
      writeFolderUpdate: jest.fn().mockResolvedValue(undefined),
      saveNoteSnapshot: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<AppendLogManager>;

    mockDatabase = {
      getNote: jest.fn().mockResolvedValue({
        id: 'test-note',
        sdId: 'test-sd',
        title: 'Test Note',
        modified: 1000, // Old timestamp
      }),
      getNotes: jest.fn().mockResolvedValue([]),
      upsertNote: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<SqliteDatabase>;

    manager = new CRDTManagerImpl(mockStorageManager, mockDatabase);
  });

  afterEach(() => {
    manager.destroy();
    testDoc.destroy();
  });

  describe('applyUpdate - modified timestamp update', () => {
    it('should update NoteDoc metadata with new modified timestamp when content changes', async () => {
      // Load the note
      await manager.loadNote('test-note', 'test-sd');

      // Get the NoteDoc and spy on updateMetadata
      const noteDoc = manager.getNoteDoc('test-note');
      expect(noteDoc).toBeDefined();
      const updateMetadataSpy = jest.spyOn(noteDoc!, 'updateMetadata');

      // Create an update (simulating user typing)
      const sourceDoc = new Y.Doc();
      const content = sourceDoc.getXmlFragment('content');
      const text = new Y.XmlText();
      text.insert(0, 'Hello World');
      content.insert(0, [text]);
      const update = Y.encodeStateAsUpdate(sourceDoc);

      // Apply the update
      const beforeTime = Date.now();
      await manager.applyUpdate('test-note', update);
      const afterTime = Date.now();

      // Wait for async operations
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Verify NoteDoc.updateMetadata was called with a reasonable timestamp
      // Note: We intentionally do NOT use 'ipc' origin here because we WANT
      // the metadata update to be written to disk via the event handler.
      // This is critical for cross-machine sync - the modified timestamp must
      // be synced to other instances.
      expect(updateMetadataSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          modified: expect.any(Number),
        })
      );

      // Verify the timestamp is within expected range
      const call = updateMetadataSpy.mock.calls[0];
      const modifiedArg = call?.[0] as { modified: number } | undefined;
      expect(modifiedArg?.modified).toBeGreaterThanOrEqual(beforeTime);
      expect(modifiedArg?.modified).toBeLessThanOrEqual(afterTime + 100);

      sourceDoc.destroy();
    });

    it('should update database cache with new modified timestamp when content changes', async () => {
      // Load the note
      await manager.loadNote('test-note', 'test-sd');

      // Create an update
      const sourceDoc = new Y.Doc();
      const content = sourceDoc.getXmlFragment('content');
      const text = new Y.XmlText();
      text.insert(0, 'Hello World');
      content.insert(0, [text]);
      const update = Y.encodeStateAsUpdate(sourceDoc);

      // Apply the update
      const beforeTime = Date.now();
      await manager.applyUpdate('test-note', update);
      const afterTime = Date.now();

      // Wait for async operations
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Verify database.upsertNote was called with updated modified timestamp
      expect(mockDatabase.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'test-note',
          modified: expect.any(Number),
        })
      );

      // Verify the timestamp is within expected range
      const upsertCall = mockDatabase.upsertNote.mock.calls[0];
      const noteArg = upsertCall?.[0] as { modified: number } | undefined;
      expect(noteArg?.modified).toBeGreaterThanOrEqual(beforeTime);
      expect(noteArg?.modified).toBeLessThanOrEqual(afterTime + 100);

      sourceDoc.destroy();
    });

    it('should call modifiedUpdateCallback with noteId and new timestamp when content changes', async () => {
      // Set up the callback
      const modifiedUpdateCallback = jest.fn();
      manager.setModifiedUpdateCallback(modifiedUpdateCallback);

      // Load the note
      await manager.loadNote('test-note', 'test-sd');

      // Create an update
      const sourceDoc = new Y.Doc();
      const content = sourceDoc.getXmlFragment('content');
      const text = new Y.XmlText();
      text.insert(0, 'Hello World');
      content.insert(0, [text]);
      const update = Y.encodeStateAsUpdate(sourceDoc);

      // Apply the update
      const beforeTime = Date.now();
      await manager.applyUpdate('test-note', update);
      const afterTime = Date.now();

      // Wait for async operations
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Verify the callback was called with correct arguments
      expect(modifiedUpdateCallback).toHaveBeenCalledWith('test-note', expect.any(Number));

      // Verify the timestamp is within expected range
      const callArgs = modifiedUpdateCallback.mock.calls[0];
      const timestamp = callArgs?.[1] as number | undefined;
      expect(timestamp).toBeGreaterThanOrEqual(beforeTime);
      expect(timestamp).toBeLessThanOrEqual(afterTime + 100);

      sourceDoc.destroy();
    });

    it('should not update modified timestamp when applyUpdate fails', async () => {
      // Load the note
      await manager.loadNote('test-note', 'test-sd');

      // Make writeNoteUpdate fail
      mockStorageManager.writeNoteUpdate.mockRejectedValueOnce(new Error('Write failed'));

      // Create an update
      const sourceDoc = new Y.Doc();
      const content = sourceDoc.getXmlFragment('content');
      const text = new Y.XmlText();
      text.insert(0, 'Hello World');
      content.insert(0, [text]);
      const update = Y.encodeStateAsUpdate(sourceDoc);

      // Apply the update - should throw
      await expect(manager.applyUpdate('test-note', update)).rejects.toThrow('Write failed');

      // Verify database was NOT updated (no upsertNote call)
      expect(mockDatabase.upsertNote).not.toHaveBeenCalled();

      sourceDoc.destroy();
    });
  });

  describe('Task Storage Routing (Phase 4)', () => {
    beforeEach(() => {
      // Add task storage mocks to storage manager
      mockStorageManager.loadTask = jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
        vectorClock: {},
      });
      mockStorageManager.writeTaskUpdate = jest.fn().mockResolvedValue({
        sequence: 1,
        offset: 0,
        file: 'test.crdtlog',
      });
    });

    it('should route task IDs to task storage when loading', async () => {
      // Mock database to return a task
      mockDatabase.getTaskRepository = jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue({
          id: 'task-123',
          noteId: 'task-123',
          sdId: 'test-sd',
          projectId: 'project-1',
        }),
      });
      mockDatabase.getNote = jest.fn().mockResolvedValue({
        id: 'task-123',
        sdId: 'test-sd',
      });

      await manager.loadNote('task-123', 'test-sd');

      // Verify loadTask was called instead of loadNote
      expect(mockStorageManager.loadTask).toHaveBeenCalledWith('test-sd', 'task-123');
    });

    it('should route note IDs to note storage when loading', async () => {
      // Mock database to return null for task (it's a note)
      mockDatabase.getTaskRepository = jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });
      mockDatabase.getNote = jest.fn().mockResolvedValue({
        id: 'note-123',
        sdId: 'test-sd',
      });

      await manager.loadNote('note-123', 'test-sd');

      // Verify loadNote was called
      expect(mockStorageManager.loadNote).toHaveBeenCalledWith('test-sd', 'note-123');
      expect(mockStorageManager.loadTask).not.toHaveBeenCalled();
    });

    it('should use task storage when applying updates to tasks', async () => {
      // Mock database to return a task
      mockDatabase.getTaskRepository = jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue({
          id: 'task-123',
          noteId: 'task-123',
          sdId: 'test-sd',
          projectId: 'project-1',
        }),
      });
      mockDatabase.getNote = jest.fn().mockResolvedValue({
        id: 'task-123',
        sdId: 'test-sd',
      });

      // Load the task
      await manager.loadNote('task-123', 'test-sd');

      // Create an update
      const sourceDoc = new Y.Doc();
      const text = sourceDoc.getText('content');
      text.insert(0, 'Task content');
      const update = Y.encodeStateAsUpdate(sourceDoc);

      // Apply the update
      await manager.applyUpdate('task-123', update);

      // Verify writeTaskUpdate was called instead of writeNoteUpdate
      expect(mockStorageManager.writeTaskUpdate).toHaveBeenCalledWith(
        'test-sd',
        'task-123',
        update
      );
      expect(mockStorageManager.writeNoteUpdate).not.toHaveBeenCalled();

      sourceDoc.destroy();
    });

    it('should use correct item type in activity logging for tasks', async () => {
      const mockLogger = {
        recordActivity: jest.fn().mockResolvedValue(undefined),
        recordActivityWithRetry: jest.fn().mockResolvedValue(undefined),
        recordNoteActivity: jest.fn().mockResolvedValue(undefined),
      } as unknown as jest.Mocked<ActivityLogger>;

      manager.setActivityLogger('test-sd', mockLogger);

      // Mock database to return a task
      mockDatabase.getTaskRepository = jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue({
          id: 'task-123',
          noteId: 'task-123',
          sdId: 'test-sd',
          projectId: 'project-1',
        }),
      });
      mockDatabase.getNote = jest.fn().mockResolvedValue({
        id: 'task-123',
        sdId: 'test-sd',
      });

      // Load the task
      await manager.loadNote('task-123', 'test-sd');

      // Create an update
      const sourceDoc = new Y.Doc();
      const text = sourceDoc.getText('content');
      text.insert(0, 'Task content');
      const update = Y.encodeStateAsUpdate(sourceDoc);

      // Apply the update
      await manager.applyUpdate('task-123', update);

      // Wait for async operations
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Verify recordActivityWithRetry was called with 'task' item type
      expect(mockLogger.recordActivityWithRetry).toHaveBeenCalledWith('task', 'task-123', 1);

      sourceDoc.destroy();
    });

    it('should use correct item type in activity logging for notes', async () => {
      const mockLogger = {
        recordActivity: jest.fn().mockResolvedValue(undefined),
        recordActivityWithRetry: jest.fn().mockResolvedValue(undefined),
        recordNoteActivity: jest.fn().mockResolvedValue(undefined),
      } as unknown as jest.Mocked<ActivityLogger>;

      manager.setActivityLogger('test-sd', mockLogger);

      // Mock database to return null for task (it's a note)
      mockDatabase.getTaskRepository = jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      });
      mockDatabase.getNote = jest.fn().mockResolvedValue({
        id: 'note-123',
        sdId: 'test-sd',
      });

      // Load the note
      await manager.loadNote('note-123', 'test-sd');

      // Create an update
      const sourceDoc = new Y.Doc();
      const text = sourceDoc.getText('content');
      text.insert(0, 'Note content');
      const update = Y.encodeStateAsUpdate(sourceDoc);

      // Apply the update
      await manager.applyUpdate('note-123', update);

      // Wait for async operations
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Verify recordActivityWithRetry was called with 'note' item type
      expect(mockLogger.recordActivityWithRetry).toHaveBeenCalledWith('note', 'note-123', 1);

      sourceDoc.destroy();
    });

    it('should use folder item type for folder tree updates', async () => {
      const mockLogger = {
        recordActivity: jest.fn().mockResolvedValue(undefined),
      } as unknown as jest.Mocked<ActivityLogger>;

      manager.setActivityLogger('test-sd', mockLogger);

      // Ensure writeFolderUpdate returns a sequence number
      mockStorageManager.writeFolderUpdate = jest.fn().mockResolvedValue(1);

      // Load folder tree
      await manager.loadFolderTree('test-sd');

      // Get the folder tree and make a change
      const folderTree = manager.getFolderTree('test-sd');
      expect(folderTree).toBeDefined();

      // Trigger an update by creating a folder
      folderTree!.createFolder({
        id: 'folder-1' as any,
        name: 'Test Folder',
        parentId: null,
        sdId: 'test-sd',
        order: 0,
        deleted: false,
      });

      // Wait for async operations
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Verify recordActivity was called with 'folder' item type and '0' as itemId
      expect(mockLogger.recordActivity).toHaveBeenCalledWith('folder', '0', expect.any(Number));
    });

    it('should use project item type for projects doc updates', async () => {
      const mockLogger = {
        recordActivity: jest.fn().mockResolvedValue(undefined),
      } as unknown as jest.Mocked<ActivityLogger>;

      manager.setActivityLogger('test-sd', mockLogger);

      // Mock storage manager for projects
      mockStorageManager.loadProjects = jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
        vectorClock: {},
      });
      mockStorageManager.writeProjectsUpdate = jest.fn().mockResolvedValue(1);

      // Mock database for projects
      mockDatabase.getProjectRepository = jest.fn().mockReturnValue({
        listProjects: jest.fn().mockResolvedValue([]),
        syncStatesFromCrdt: jest.fn().mockResolvedValue(undefined),
        syncTypesFromCrdt: jest.fn().mockResolvedValue(undefined),
      });
      mockDatabase.getBoardRepository = jest.fn().mockReturnValue({
        syncBoardsFromCrdt: jest.fn().mockResolvedValue(undefined),
      });
      mockDatabase.getAdapter = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(undefined),
      });

      // Load projects doc
      await manager.loadProjectsDoc('test-sd');

      // Get the projects doc and make a change
      const projectsDoc = manager.getProjectsDoc('test-sd');
      expect(projectsDoc).toBeDefined();

      // Trigger an update by creating a project
      projectsDoc!.createProject({
        name: 'Test Project',
        slugPrefix: 'test',
        sdId: 'test-sd',
      });

      // Wait for async operations
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Verify recordActivity was called with 'project' item type and '0' as itemId
      expect(mockLogger.recordActivity).toHaveBeenCalledWith('project', '0', expect.any(Number));
    });
  });
});

describe('CRDTManagerImpl - read-only note open should not write to CRDT storage', () => {
  // Regression test for NOTE-rbsr:
  // Opening a note without editing should not write TipTap initialization updates
  // to the CRDT log. The bug: writeNoteUpdate was called unconditionally before the
  // skipTimestampUpdate check, so read-only opens still wrote to disk.
  //
  // The fix: when skipTimestampUpdate=true AND the update is a no-op (snapshot
  // unchanged), skip writeNoteUpdate entirely.

  let manager: CRDTManagerImpl;
  let mockStorageManager: jest.Mocked<AppendLogManager>;
  let mockDatabase: jest.Mocked<SqliteDatabase>;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockStorageManager = createMockStorageManager();
    mockDatabase = createMockDatabase();
    manager = new CRDTManagerImpl(mockStorageManager, mockDatabase);
  });

  afterEach(() => {
    manager.destroy();
    jest.useRealTimers();
  });

  it('should NOT write to CRDT storage when skipTimestampUpdate=true and update is a no-op', async () => {
    // Load a note with existing content so the TipTap initialization update
    // produces no snapshot change (the structures are already present).
    const noteId = 'test-note-readonly';
    const sdId = 'test-sd';

    // Pre-populate the note doc with typical TipTap structural content
    // so the initialization update from the renderer is already a no-op.
    const existingDoc = new Y.Doc();
    const content = existingDoc.getXmlFragment('content');
    const para = new Y.XmlElement('paragraph');
    content.insert(0, [para]);
    const existingState = Y.encodeStateAsUpdate(existingDoc);

    mockStorageManager.loadNote = jest.fn().mockResolvedValue({
      doc: (() => {
        const doc = new Y.Doc();
        Y.applyUpdate(doc, existingState);
        return doc;
      })(),
      vectorClock: {},
    });

    await manager.loadNote(noteId, sdId);

    // Simulate what the renderer sends during TipTap initialization:
    // an update using the renderer's clientID that establishes the same
    // structures already present in main's doc (a proven no-op).
    const rendererDoc = new Y.Doc();
    Y.applyUpdate(rendererDoc, existingState);
    // TipTap binds to the doc and generates an update — we encode it here.
    // Because the content is identical to what main already has, this is a no-op.
    const initUpdate = Y.encodeStateAsUpdate(rendererDoc);

    // Clear any writes that happened during loadNote
    mockStorageManager.writeNoteUpdate.mockClear();

    // This is the IPC call made by useNoteSync during the loading phase:
    // skipTimestampUpdate=true signals this is a TipTap initialization update.
    await manager.applyUpdate(noteId, initUpdate, true /* skipTimestampUpdate */);

    // THE BUG: writeNoteUpdate is called before the skipTimestampUpdate check,
    // so it writes even for no-op initialization updates. This assertion should
    // FAIL until the bug is fixed.
    expect(mockStorageManager.writeNoteUpdate).not.toHaveBeenCalled();
  });
});
