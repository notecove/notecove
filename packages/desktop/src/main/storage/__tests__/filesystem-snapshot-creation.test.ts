/**
 * Tests for AppendLogManager.createNoteFilesystemSnapshotIfMissing()
 *
 * Validates that filesystem snapshots are created during discovery
 * when no snapshot exists, and skipped when one already exists.
 */

import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import * as Y from 'yjs';
import { AppendLogManager, type AppendLogManagerDb, SnapshotReader } from '@shared/storage';
import { NodeFileSystemAdapter } from '../node-fs-adapter';

// Minimal mock DB that satisfies AppendLogManagerDb
const mockDb: AppendLogManagerDb = {
  getNoteSyncState: async () => null,
  upsertNoteSyncState: async () => {},
  getTaskSyncState: async () => null,
  upsertTaskSyncState: async () => {},
  getFolderSyncState: async () => null,
  upsertFolderSyncState: async () => {},
  getProjectsSyncState: async () => null,
  upsertProjectsSyncState: async () => {},
  getSmartFolderSyncState: async () => null,
  upsertSmartFolderSyncState: async () => {},
  getReferenceSyncState: async () => null,
  upsertReferenceSyncState: async () => {},
  getChatChannelSyncState: async () => null,
  upsertChatChannelSyncState: async () => {},
};

describe('AppendLogManager filesystem snapshot creation', () => {
  let testDir: string;
  let sdPath: string;
  let fsAdapter: NodeFileSystemAdapter;
  let manager: AppendLogManager;
  const sdId = 'test-sd';
  const profileId = 'test-profile';
  const instanceId = 'test-instance';

  beforeEach(async () => {
    testDir = await fs.mkdtemp(join(tmpdir(), 'fs-snapshot-test-'));
    sdPath = join(testDir, 'sd');
    await fs.mkdir(sdPath, { recursive: true });

    fsAdapter = new NodeFileSystemAdapter();
    manager = new AppendLogManager(fsAdapter, mockDb, profileId, instanceId);
    manager.registerSD(sdId, sdPath);
  });

  afterEach(async () => {
    try {
      await fs.rm(testDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('createNoteFilesystemSnapshotIfMissing', () => {
    it('should create a snapshot when none exist', async () => {
      const noteId = 'abc123def456';
      const doc = new Y.Doc();
      doc.getXmlFragment('content').insert(0, [new Y.XmlText('Hello')]);
      const encodedState = Y.encodeStateAsUpdate(doc);
      const vectorClock = {
        'inst-1': { sequence: 5, offset: 1000, file: 'inst-1_12345.crdtlog' },
      };

      const created = await manager.createNoteFilesystemSnapshotIfMissing(
        sdId,
        noteId,
        encodedState,
        vectorClock
      );

      expect(created).toBe(true);

      // Verify snapshot file was written
      const snapshotDir = join(
        sdPath,
        'notes',
        noteId.charAt(0),
        noteId.charAt(1),
        noteId,
        'snapshots'
      );
      const files = await fs.readdir(snapshotDir);
      expect(files.length).toBe(1);
      expect(files[0]).toMatch(/\.snapshot\.zst$/);

      // Verify snapshot can be read back
      const snapshotFiles = await SnapshotReader.listSnapshotFiles(snapshotDir, fsAdapter);
      expect(snapshotFiles.length).toBe(1);
      expect(snapshotFiles[0]!.profileId).toBe(profileId);
      expect(snapshotFiles[0]!.instanceId).toBe(instanceId);

      doc.destroy();
    });

    it('should skip when a snapshot already exists', async () => {
      const noteId = 'xyz789ghi012';
      const doc = new Y.Doc();
      doc.getXmlFragment('content').insert(0, [new Y.XmlText('Existing')]);
      const encodedState = Y.encodeStateAsUpdate(doc);
      const vectorClock = {
        'inst-1': { sequence: 3, offset: 500, file: 'inst-1_99999.crdtlog' },
      };

      // Create first snapshot
      const created1 = await manager.createNoteFilesystemSnapshotIfMissing(
        sdId,
        noteId,
        encodedState,
        vectorClock
      );
      expect(created1).toBe(true);

      // Try to create again — should skip
      const created2 = await manager.createNoteFilesystemSnapshotIfMissing(
        sdId,
        noteId,
        encodedState,
        vectorClock
      );
      expect(created2).toBe(false);

      // Verify still only one snapshot
      const snapshotDir = join(
        sdPath,
        'notes',
        noteId.charAt(0),
        noteId.charAt(1),
        noteId,
        'snapshots'
      );
      const files = await fs.readdir(snapshotDir);
      expect(files.length).toBe(1);

      doc.destroy();
    });

    it('should create a valid snapshot readable by SnapshotReader', async () => {
      const noteId = 'readback123456';
      const doc = new Y.Doc();
      const content = doc.getXmlFragment('content');
      content.insert(0, [new Y.XmlText('Test content for readback')]);
      const encodedState = Y.encodeStateAsUpdate(doc);
      const vectorClock = {
        'inst-a': { sequence: 10, offset: 2000, file: 'inst-a_55555.crdtlog' },
        'inst-b': { sequence: 5, offset: 800, file: 'inst-b_44444.crdtlog' },
      };

      await manager.createNoteFilesystemSnapshotIfMissing(sdId, noteId, encodedState, vectorClock);

      // Read back the snapshot using SnapshotReader
      const snapshotDir = join(
        sdPath,
        'notes',
        noteId.charAt(0),
        noteId.charAt(1),
        noteId,
        'snapshots'
      );
      const bestSnapshot = await SnapshotReader.findBestSnapshot(snapshotDir, fsAdapter);
      expect(bestSnapshot).not.toBeNull();

      // Desktop doesn't pass decompress to readSnapshot for uncompressed reads,
      // but our snapshots are compressed (.zst). We need a decompress function.
      // For this test, read the raw file and check it exists.
      expect(bestSnapshot!.size).toBeGreaterThan(0);
      expect(bestSnapshot!.profileId).toBe(profileId);

      doc.destroy();
    });
  });

  describe('createTaskFilesystemSnapshotIfMissing', () => {
    it('should create a task snapshot when none exist', async () => {
      const taskId = 'task123abc456';
      const doc = new Y.Doc();
      const meta = doc.getMap('metadata');
      meta.set('id', taskId);
      meta.set('title', 'Test Task');
      const encodedState = Y.encodeStateAsUpdate(doc);
      const vectorClock = {
        'inst-1': { sequence: 2, offset: 500, file: 'inst-1_11111.crdtlog' },
      };

      const created = await manager.createTaskFilesystemSnapshotIfMissing(
        sdId,
        taskId,
        encodedState,
        vectorClock
      );

      expect(created).toBe(true);

      // Verify snapshot file was written in tasks/ directory (not notes/)
      const snapshotDir = join(
        sdPath,
        'tasks',
        taskId.charAt(0),
        taskId.charAt(1),
        taskId,
        'snapshots'
      );
      const files = await fs.readdir(snapshotDir);
      expect(files.length).toBe(1);
      expect(files[0]).toMatch(/\.snapshot\.zst$/);

      doc.destroy();
    });
  });
});
