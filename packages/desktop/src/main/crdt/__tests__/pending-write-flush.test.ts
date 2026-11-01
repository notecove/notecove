/**
 * Pending-write flush tests for desktop CRDT managers
 *
 * FolderTreeManager, ProjectsManager, and SmartFolderManager each persist CRDT
 * updates fire-and-forget off the Yjs doc's 'update' listener: the IPC handler
 * that triggered the mutation returns long before the write actually lands on
 * disk. These tests verify that `flushPendingWrite()` (and, where applicable,
 * `syncXToCache()`, which now flushes internally) genuinely waits for that
 * write rather than resolving immediately.
 */

import * as Y from 'yjs';
import type { AppendLogManager } from '@shared/storage';
import { FolderTreeManager } from '../folder-operations';
import { ProjectsManager } from '../project-operations';

describe('FolderTreeManager.flushPendingWrite', () => {
  function createMockStorageManager() {
    return {
      loadFolderTree: jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
        vectorClock: {},
      }),
      writeFolderUpdate: jest.fn(),
      saveFolderSnapshot: jest.fn().mockResolvedValue(undefined),
    };
  }

  it('waits for the disk write triggered by the most recent mutation', async () => {
    const storageManager = createMockStorageManager();
    let resolveWrite!: () => void;
    storageManager.writeFolderUpdate.mockImplementation(
      () =>
        new Promise<number>((resolve) => {
          resolveWrite = () => resolve(1);
        })
    );

    const manager = new FolderTreeManager(
      storageManager as unknown as AppendLogManager,
      () => undefined
    );

    const folderTree = await manager.loadFolderTree('sd-1');
    folderTree.createFolder({
      id: 'f1' as any,
      name: 'Test',
      parentId: null,
      sdId: 'sd-1',
      order: 0,
      deleted: false,
    });

    let flushed = false;
    const flushPromise = manager.flushPendingWrite('sd-1').then(() => {
      flushed = true;
    });

    // The write hasn't resolved yet, so the flush must still be pending.
    await Promise.resolve();
    await Promise.resolve();
    expect(flushed).toBe(false);

    resolveWrite();
    await flushPromise;

    expect(flushed).toBe(true);
    expect(storageManager.writeFolderUpdate).toHaveBeenCalled();

    manager.destroy();
  });

  it('resolves immediately when there is no pending write', async () => {
    const storageManager = createMockStorageManager();
    storageManager.writeFolderUpdate.mockResolvedValue(1);
    const manager = new FolderTreeManager(
      storageManager as unknown as AppendLogManager,
      () => undefined
    );

    await manager.loadFolderTree('sd-1');

    await expect(manager.flushPendingWrite('sd-1')).resolves.toBeUndefined();

    manager.destroy();
  });
});

describe('ProjectsManager.flushPendingWrite / syncProjectsToCache', () => {
  function createMockStorageManager() {
    return {
      loadProjects: jest.fn().mockResolvedValue({
        doc: new Y.Doc(),
        vectorClock: {},
      }),
      writeProjectsUpdate: jest.fn(),
      saveProjectsSnapshot: jest.fn().mockResolvedValue(undefined),
    };
  }

  it('waits for the disk write triggered by the most recent mutation', async () => {
    const storageManager = createMockStorageManager();
    let resolveWrite!: () => void;
    storageManager.writeProjectsUpdate.mockImplementation(
      () =>
        new Promise<number>((resolve) => {
          resolveWrite = () => resolve(1);
        })
    );

    const manager = new ProjectsManager(
      storageManager as unknown as AppendLogManager,
      undefined,
      () => undefined
    );

    const projectsDoc = await manager.loadProjectsDoc('sd-1');
    projectsDoc.createProject({
      name: 'Test',
      slugPrefix: 'TST',
      sdId: 'sd-1',
    });

    let flushed = false;
    const flushPromise = manager.flushPendingWrite('sd-1').then(() => {
      flushed = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(flushed).toBe(false);

    resolveWrite();
    await flushPromise;

    expect(flushed).toBe(true);

    manager.destroy();
  });

  it('syncProjectsToCache waits for the pending write before syncing', async () => {
    const storageManager = createMockStorageManager();
    let resolveWrite!: () => void;
    storageManager.writeProjectsUpdate.mockImplementation(
      () =>
        new Promise<number>((resolve) => {
          resolveWrite = () => resolve(1);
        })
    );

    const manager = new ProjectsManager(
      storageManager as unknown as AppendLogManager,
      undefined,
      () => undefined
    );

    const projectsDoc = await manager.loadProjectsDoc('sd-1');
    projectsDoc.createProject({
      name: 'Test',
      slugPrefix: 'TST',
      sdId: 'sd-1',
    });

    let synced = false;
    const syncPromise = manager.syncProjectsToCache('sd-1').then(() => {
      synced = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(synced).toBe(false);

    resolveWrite();
    await syncPromise;

    expect(synced).toBe(true);

    manager.destroy();
  });
});
