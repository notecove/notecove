/**
 * Tests for peer_pending_updates cleanup on iCloud file delivery
 * for folder tree and project CRDT managers.
 *
 * When iCloud delivers a .crdtlog file, we know those CRDT updates are now
 * persisted in the SD, so any peer_pending_updates rows with sequences <=
 * the new vector clock are redundant and should be deleted.
 */

import * as Y from 'yjs';
import { FolderTreeManager } from '../folder-operations';
import { ProjectsManager } from '../project-operations';
import { PeerPendingUpdatesRepository } from '../../database/peer-pending-updates-repository';
import type { AppendLogManager } from '@shared/storage';

function createMockStorageManager(
  localInstanceId = 'local-instance'
): jest.Mocked<AppendLogManager> {
  return {
    getInstanceId: jest.fn().mockReturnValue(localInstanceId),
    loadFolderTree: jest.fn().mockResolvedValue({ doc: new Y.Doc(), vectorClock: {} }),
    writeFolderUpdate: jest.fn().mockResolvedValue(1),
    loadProjects: jest.fn().mockResolvedValue({ doc: new Y.Doc(), vectorClock: {} }),
    writeProjectsUpdate: jest.fn().mockResolvedValue(1),
    // ProjectsManager also calls getSDPath
    getSDPath: jest.fn().mockReturnValue('/mock/sd'),
  } as unknown as jest.Mocked<AppendLogManager>;
}

function createMockPeerRepo(): jest.Mocked<PeerPendingUpdatesRepository> {
  return {
    insert: jest.fn().mockResolvedValue(undefined),
    getByItem: jest.fn().mockResolvedValue([]),
    deleteUpToSequence: jest.fn().mockResolvedValue(undefined),
    getAllPendingGroups: jest.fn().mockResolvedValue([]),
  } as unknown as jest.Mocked<PeerPendingUpdatesRepository>;
}

describe('FolderTreeManager peer_pending_updates cleanup on iCloud delivery', () => {
  const SD_ID = 'sd-folder-test';
  const LOCAL_INSTANCE = 'local-instance';
  const REMOTE_INSTANCE = 'remote-inst-1';

  let mockStorageManager: jest.Mocked<AppendLogManager>;
  let mockPeerRepo: jest.Mocked<PeerPendingUpdatesRepository>;
  let manager: FolderTreeManager;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockStorageManager = createMockStorageManager(LOCAL_INSTANCE);
    mockPeerRepo = createMockPeerRepo();

    manager = new FolderTreeManager(
      mockStorageManager,
      (_sdId) => undefined, // no activity logger
      undefined // no integrity violation handler
    );

    // Pre-load so the tree is in memory; first call returns empty clock
    mockStorageManager.loadFolderTree.mockResolvedValueOnce({
      doc: new Y.Doc(),
      vectorClock: {},
    });
    await manager.loadFolderTree(SD_ID);
  });

  afterEach(() => {
    manager.destroy();
  });

  it('calls deleteUpToSequence for each remote instance after reload', async () => {
    manager.setPeerPendingUpdatesRepository(mockPeerRepo);

    // Reload returns a non-empty vector clock with a remote instance
    mockStorageManager.loadFolderTree.mockResolvedValueOnce({
      doc: new Y.Doc(),
      vectorClock: {
        [REMOTE_INSTANCE]: { sequence: 5, offset: 100, file: 'folder.crdtlog' },
      },
    });

    await manager.reloadFolderTree(SD_ID);

    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
      SD_ID,
      'folder',
      REMOTE_INSTANCE,
      5
    );
    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledTimes(1);
  });

  it('does NOT call deleteUpToSequence for the local instance', async () => {
    manager.setPeerPendingUpdatesRepository(mockPeerRepo);

    mockStorageManager.loadFolderTree.mockResolvedValueOnce({
      doc: new Y.Doc(),
      vectorClock: {
        [LOCAL_INSTANCE]: { sequence: 10, offset: 200, file: 'local.crdtlog' },
        [REMOTE_INSTANCE]: { sequence: 5, offset: 100, file: 'remote.crdtlog' },
      },
    });

    await manager.reloadFolderTree(SD_ID);

    expect(mockPeerRepo.deleteUpToSequence).not.toHaveBeenCalledWith(
      SD_ID,
      'folder',
      LOCAL_INSTANCE,
      expect.any(Number)
    );
    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
      SD_ID,
      'folder',
      REMOTE_INSTANCE,
      5
    );
  });

  it('cleans up multiple remote instances', async () => {
    manager.setPeerPendingUpdatesRepository(mockPeerRepo);

    mockStorageManager.loadFolderTree.mockResolvedValueOnce({
      doc: new Y.Doc(),
      vectorClock: {
        'remote-A': { sequence: 3, offset: 50, file: 'a.crdtlog' },
        'remote-B': { sequence: 7, offset: 150, file: 'b.crdtlog' },
      },
    });

    await manager.reloadFolderTree(SD_ID);

    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(SD_ID, 'folder', 'remote-A', 3);
    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(SD_ID, 'folder', 'remote-B', 7);
    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledTimes(2);
  });

  it('does not throw when peerPendingUpdatesRepository is not set', async () => {
    // No setPeerPendingUpdatesRepository call — should be a no-op

    mockStorageManager.loadFolderTree.mockResolvedValueOnce({
      doc: new Y.Doc(),
      vectorClock: {
        [REMOTE_INSTANCE]: { sequence: 5, offset: 100, file: 'folder.crdtlog' },
      },
    });

    await expect(manager.reloadFolderTree(SD_ID)).resolves.toBeUndefined();
    expect(mockPeerRepo.deleteUpToSequence).not.toHaveBeenCalled();
  });
});

describe('ProjectsManager peer_pending_updates cleanup on iCloud delivery', () => {
  const SD_ID = 'sd-project-test';
  const LOCAL_INSTANCE = 'local-instance';
  const REMOTE_INSTANCE = 'remote-inst-1';

  let mockStorageManager: jest.Mocked<AppendLogManager>;
  let mockPeerRepo: jest.Mocked<PeerPendingUpdatesRepository>;
  let manager: ProjectsManager;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockStorageManager = createMockStorageManager(LOCAL_INSTANCE);
    mockPeerRepo = createMockPeerRepo();

    // Pass undefined as database — syncProjectsToDb and migrateProjectsToCRDT both
    // early-return if !database, so the test stays simple.
    manager = new ProjectsManager(
      mockStorageManager,
      undefined, // no database
      (_sdId) => undefined, // no activity logger
      undefined // no integrity violation handler
    );

    // Pre-load so the doc is in memory; first loadProjects call returns empty clock
    mockStorageManager.loadProjects.mockResolvedValueOnce({
      doc: new Y.Doc(),
      vectorClock: {},
    });
    await manager.loadProjectsDoc(SD_ID);
  });

  afterEach(() => {
    manager.destroy();
  });

  it('calls deleteUpToSequence for each remote instance after reload', async () => {
    manager.setPeerPendingUpdatesRepository(mockPeerRepo);

    mockStorageManager.loadProjects.mockResolvedValueOnce({
      doc: new Y.Doc(),
      vectorClock: {
        [REMOTE_INSTANCE]: { sequence: 8, offset: 300, file: 'projects.crdtlog' },
      },
    });

    await manager.reloadProjects(SD_ID);

    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
      SD_ID,
      'project',
      REMOTE_INSTANCE,
      8
    );
    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledTimes(1);
  });

  it('does NOT call deleteUpToSequence for the local instance', async () => {
    manager.setPeerPendingUpdatesRepository(mockPeerRepo);

    mockStorageManager.loadProjects.mockResolvedValueOnce({
      doc: new Y.Doc(),
      vectorClock: {
        [LOCAL_INSTANCE]: { sequence: 12, offset: 400, file: 'local.crdtlog' },
        [REMOTE_INSTANCE]: { sequence: 8, offset: 300, file: 'remote.crdtlog' },
      },
    });

    await manager.reloadProjects(SD_ID);

    expect(mockPeerRepo.deleteUpToSequence).not.toHaveBeenCalledWith(
      SD_ID,
      'project',
      LOCAL_INSTANCE,
      expect.any(Number)
    );
    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(
      SD_ID,
      'project',
      REMOTE_INSTANCE,
      8
    );
  });

  it('cleans up multiple remote instances', async () => {
    manager.setPeerPendingUpdatesRepository(mockPeerRepo);

    mockStorageManager.loadProjects.mockResolvedValueOnce({
      doc: new Y.Doc(),
      vectorClock: {
        'remote-A': { sequence: 2, offset: 50, file: 'a.crdtlog' },
        'remote-B': { sequence: 9, offset: 350, file: 'b.crdtlog' },
      },
    });

    await manager.reloadProjects(SD_ID);

    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(SD_ID, 'project', 'remote-A', 2);
    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledWith(SD_ID, 'project', 'remote-B', 9);
    expect(mockPeerRepo.deleteUpToSequence).toHaveBeenCalledTimes(2);
  });

  it('does not throw when peerPendingUpdatesRepository is not set', async () => {
    mockStorageManager.loadProjects.mockResolvedValueOnce({
      doc: new Y.Doc(),
      vectorClock: {
        [REMOTE_INSTANCE]: { sequence: 8, offset: 300, file: 'projects.crdtlog' },
      },
    });

    await expect(manager.reloadProjects(SD_ID)).resolves.toBeUndefined();
    expect(mockPeerRepo.deleteUpToSequence).not.toHaveBeenCalled();
  });
});
