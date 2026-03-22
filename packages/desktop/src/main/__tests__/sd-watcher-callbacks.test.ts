/**
 * Tests for SD Watcher Callback Factories
 *
 * Tests the createActivitySyncCallbacks factory function, focusing on
 * the reloadItem callback behavior for tasks and notes.
 */

import * as Y from 'yjs';
import { createActivitySyncCallbacks, createDeletionSyncCallbacks } from '../sd-watcher-callbacks';
import type { ActivityCallbackContext, DeletionCallbackContext } from '../sd-watcher-callbacks';

// Mock electron
jest.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: jest.fn().mockReturnValue([]),
  },
}));

// Mock sync-note-indexes
jest.mock('../sync-note-indexes', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

// Mock safe-broadcast to avoid Electron window dependency
jest.mock('../safe-broadcast', () => ({
  safeBroadcast: jest.fn(),
}));

describe('createActivitySyncCallbacks', () => {
  // Mock helpers
  function createMockNoteDoc(metadata: Record<string, unknown>) {
    return {
      getMetadata: jest.fn().mockReturnValue(metadata),
      getRelationships: jest.fn().mockReturnValue({ blockers: [], discoveredFrom: [] }),
    };
  }

  function createMockYDoc(contentLength: number) {
    const mockXmlFragment = {
      length: contentLength,
      forEach: jest.fn(),
      toArray: jest.fn().mockReturnValue([]),
      get: jest.fn().mockReturnValue(null),
      toString: jest.fn().mockReturnValue(''),
    };
    return {
      getXmlFragment: jest.fn().mockReturnValue(mockXmlFragment),
      getText: jest.fn().mockReturnValue({ toJSON: () => '' }),
    };
  }

  function createMockTaskRepo() {
    return {
      getTask: jest.fn().mockResolvedValue(null),
      upsertTaskFromSync: jest.fn().mockResolvedValue({ id: 'test-task' }),
      syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
    };
  }

  function createMockContext(overrides?: Partial<ActivityCallbackContext>): {
    context: ActivityCallbackContext;
    crdtManager: any;
    database: any;
    taskRepo: ReturnType<typeof createMockTaskRepo>;
  } {
    const taskRepo = createMockTaskRepo();
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn(),
      getDocument: jest.fn(),
      getLoadedNotes: jest.fn().mockReturnValue([]),
      syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
      checkCRDTLogExists: jest.fn().mockResolvedValue(false),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue(null),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      getLinksToNote: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    };

    return {
      context: {
        sdId: 'test-sd',
        sdPath: '/test/sd/path',
        crdtManager: crdtManager as any,
        database: database as any,
        ...overrides,
      },
      crdtManager,
      database,
      taskRepo,
    };
  }

  describe('reloadItem - task with empty content', () => {
    it('should successfully import a task with empty content (title-only task)', async () => {
      const { context, crdtManager, taskRepo } = createMockContext();
      const taskId = 'test-task-id-12345678';
      const sdId = 'test-sd';

      // Setup: task CRDT has valid metadata but empty content (content.length === 0)
      const metadata = {
        isTask: true,
        projectId: 'project-1',
        title: 'My Title-Only Task',
        sdId,
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        stateId: null,
        priority: null,
        typeId: null,
        color: null,
        parentTaskId: null,
        listPosition: null,
        boardPositions: null,
      };
      const mockNoteDoc = createMockNoteDoc(metadata);
      const mockYDoc = createMockYDoc(0); // Empty content

      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(mockYDoc);

      const callbacks = createActivitySyncCallbacks(context);

      // Act: reload the task
      await callbacks.reloadItem!('task', taskId, sdId);

      // Assert: task should have been imported successfully
      expect(taskRepo.upsertTaskFromSync).toHaveBeenCalledWith(
        expect.objectContaining({
          id: taskId,
          title: 'My Title-Only Task',
          projectId: 'project-1',
        }),
        expect.anything()
      );

      // Assert: task relationships should have been synced
      expect(taskRepo.syncRelationshipsFromCRDT).toHaveBeenCalledWith(taskId, [], []);
    });

    it('should still import tasks with non-empty content', async () => {
      const { context, crdtManager, taskRepo } = createMockContext();
      const taskId = 'test-task-with-content';
      const sdId = 'test-sd';

      const metadata = {
        isTask: true,
        projectId: 'project-1',
        title: 'Task With Body',
        sdId,
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        stateId: null,
        priority: null,
        typeId: null,
        color: null,
        parentTaskId: null,
        listPosition: null,
        boardPositions: null,
      };
      const mockNoteDoc = createMockNoteDoc(metadata);
      const mockYDoc = createMockYDoc(3); // Non-empty content

      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(mockYDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('task', taskId, sdId);

      expect(taskRepo.upsertTaskFromSync).toHaveBeenCalled();
    });

    it('should reject tasks missing required metadata (isTask or projectId)', async () => {
      const { context, crdtManager, taskRepo } = createMockContext();
      const taskId = 'test-task-no-metadata';
      const sdId = 'test-sd';

      // Missing isTask and projectId
      const metadata = { isTask: false, projectId: null };
      const mockNoteDoc = createMockNoteDoc(metadata);
      const mockYDoc = createMockYDoc(0);

      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(mockYDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('task', taskId, sdId);

      // Should NOT upsert — task was rejected
      expect(taskRepo.upsertTaskFromSync).not.toHaveBeenCalled();
      // Should unload the document
      expect(crdtManager.unloadNote).toHaveBeenCalledWith(taskId);
    });
  });

  describe('reloadNote - should not create orphan note records for tasks', () => {
    it('should skip items with isTask metadata when called via reloadNote', async () => {
      const { context, crdtManager, database } = createMockContext();
      const taskId = 'task-appearing-as-note-123';
      const sdId = 'test-sd';

      // Setup: CRDT metadata indicates this is a task, not a note
      const metadata = {
        isTask: true,
        projectId: 'project-1',
        title: 'Ghost Task',
        sdId,
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        stateId: null,
        priority: null,
        typeId: null,
        color: null,
        parentTaskId: null,
        listPosition: null,
        boardPositions: null,
      };
      const mockNoteDoc = createMockNoteDoc(metadata);
      const mockYDoc = createMockYDoc(3);

      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(mockYDoc);
      // No existing note in database
      database.getNote.mockResolvedValue(null);

      const callbacks = createActivitySyncCallbacks(context);

      // Act: call reloadNote directly (as fullScanAllNotes would)
      await callbacks.reloadNote(taskId, sdId);

      // Assert: should NOT have created a note record for this task
      expect(database.upsertNote).not.toHaveBeenCalled();
    });

    it('should still create note records for actual notes', async () => {
      const { context, crdtManager, database } = createMockContext();
      const noteId = 'real-note-id-1234567890';
      const sdId = 'test-sd';

      // Setup: CRDT metadata indicates this is a regular note
      const metadata = {
        isTask: false,
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
      };
      const mockNoteDoc = createMockNoteDoc(metadata);
      const mockYDoc = createMockYDoc(3);

      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(mockYDoc);
      database.getNote.mockResolvedValue(null);

      const callbacks = createActivitySyncCallbacks(context);

      await callbacks.reloadNote(noteId, sdId);

      // Assert: should have created a note record
      expect(database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          sdId,
        })
      );
    });
  });

  describe('reloadItem - assigneeId clear propagation', () => {
    it('should propagate assigneeId=null when clearing an assignee on an existing task', async () => {
      const { context, crdtManager, taskRepo } = createMockContext();
      const taskId = 'test-task-assignee-clear';
      const sdId = 'test-sd';

      // Existing task has an assignee set
      const existingTask = {
        id: taskId,
        sdId,
        projectId: 'project-1',
        title: 'Assignee Clear Test',
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        stateId: null,
        priority: null,
        typeId: null,
        parentTaskId: null,
        listPosition: null,
        assigneeId: '@drew',
      };
      taskRepo.getTask.mockResolvedValue(existingTask);

      // CRDT metadata has assigneeId explicitly cleared (null)
      const metadata = {
        isTask: true,
        projectId: 'project-1',
        title: 'Assignee Clear Test',
        sdId,
        folderId: null,
        created: 1000,
        modified: 3000,
        deleted: false,
        pinned: false,
        stateId: null,
        priority: null,
        typeId: null,
        color: null,
        parentTaskId: null,
        listPosition: null,
        boardPositions: null,
        assigneeId: null, // cleared
      };
      const mockNoteDoc = createMockNoteDoc(metadata);
      // Use a real Y.Doc so encodeStateAsUpdate works in the existing-task update path
      const realDoc = new Y.Doc();

      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(realDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('task', taskId, sdId);

      // Should propagate null, not fall back to existing task's '@drew'
      expect(taskRepo.upsertTaskFromSync).toHaveBeenCalledWith(
        expect.objectContaining({
          id: taskId,
          assigneeId: null,
        }),
        expect.anything()
      );
    });

    it('should preserve existing assigneeId when CRDT metadata is missing', async () => {
      const { context, crdtManager, taskRepo } = createMockContext();
      const taskId = 'test-task-assignee-preserve';
      const sdId = 'test-sd';

      const existingTask = {
        id: taskId,
        sdId,
        projectId: 'project-1',
        title: 'Preserve Assignee Test',
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        stateId: null,
        priority: null,
        typeId: null,
        parentTaskId: null,
        listPosition: null,
        assigneeId: '@drew',
      };
      taskRepo.getTask.mockResolvedValue(existingTask);

      // noteDoc returns null metadata (no CRDT metadata available)
      const mockNoteDoc = {
        getMetadata: jest.fn().mockReturnValue(null),
        getRelationships: jest.fn().mockReturnValue({ blockers: [], discoveredFrom: [] }),
      };
      // Use a real Y.Doc so encodeStateAsUpdate works in the existing-task update path
      const realDoc = new Y.Doc();

      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(realDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('task', taskId, sdId);

      // When CRDT metadata is absent, fall back to existing task's assigneeId
      expect(taskRepo.upsertTaskFromSync).toHaveBeenCalledWith(
        expect.objectContaining({
          id: taskId,
          assigneeId: '@drew',
        }),
        expect.anything()
      );
    });
  });

  describe('checkItemExists', () => {
    // We need to mock fs.existsSync for these tests
    let mockExistsSync: jest.SpyInstance;

    beforeEach(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fsModule = require('fs');
      mockExistsSync = jest.spyOn(fsModule as typeof import('fs'), 'existsSync');
    });

    afterEach(() => {
      mockExistsSync.mockRestore();
    });

    it('should check sharded task path for task items', async () => {
      const { context } = createMockContext({ sdPath: '/sd/root' });
      mockExistsSync.mockReturnValue(true);

      const callbacks = createActivitySyncCallbacks(context);
      const result = await callbacks.checkItemExists!('task', 'abcdef1234567890abcdef1234');

      // Should check sharded path: tasks/a/b/abcdef1234567890abcdef1234/
      expect(mockExistsSync).toHaveBeenCalledWith(
        expect.stringContaining('/sd/root/tasks/a/b/abcdef1234567890abcdef1234')
      );
      expect(result).toBe(true);
    });

    it('should check sharded note path for note items', async () => {
      const { context } = createMockContext({ sdPath: '/sd/root' });
      mockExistsSync.mockReturnValue(true);

      const callbacks = createActivitySyncCallbacks(context);
      const result = await callbacks.checkItemExists!('note', 'abcdef1234567890abcdef1234');

      // Should check sharded path: notes/a/b/abcdef1234567890abcdef1234/
      expect(mockExistsSync).toHaveBeenCalledWith(
        expect.stringContaining('/sd/root/notes/a/b/abcdef1234567890abcdef1234')
      );
      expect(result).toBe(true);
    });

    it('should return false when task directory does not exist', async () => {
      const { context } = createMockContext({ sdPath: '/sd/root' });
      mockExistsSync.mockReturnValue(false);

      const callbacks = createActivitySyncCallbacks(context);
      const result = await callbacks.checkItemExists!('task', 'zz1234567890abcdef12345678');

      expect(result).toBe(false);
    });
  });
});

describe('createDeletionSyncCallbacks', () => {
  const mockSafeBroadcast = jest.fn();

  beforeEach(() => {
    mockSafeBroadcast.mockClear();
  });

  function createMockWindow() {
    return {
      isDestroyed: jest.fn().mockReturnValue(false),
      close: jest.fn(),
    };
  }

  function createMockProjectWindowManager(window?: ReturnType<typeof createMockWindow>) {
    return {
      getProjectWindow: jest.fn().mockReturnValue(window),
      closeProjectWindow: jest.fn(),
      hasProjectWindow: jest.fn().mockReturnValue(window !== undefined),
    };
  }

  function createMockFolderTree(
    folders: {
      id: string;
      name: string;
      parentId: string | null;
      sdId: string;
      order: number;
      deleted: boolean;
    }[]
  ) {
    return {
      getAllFolders: jest.fn().mockReturnValue(folders),
    };
  }

  function createMockContext(overrides?: Partial<DeletionCallbackContext>): {
    context: DeletionCallbackContext;
    crdtManager: any;
    database: any;
  } {
    const crdtManager = {
      reloadProjects: jest.fn().mockResolvedValue(undefined),
      loadFolderTree: jest.fn().mockResolvedValue(createMockFolderTree([])),
      getNoteDoc: jest.fn().mockReturnValue(null),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue(null),
      deleteNote: jest.fn().mockResolvedValue(undefined),
      getFolder: jest.fn().mockResolvedValue(null),
      upsertFolder: jest.fn().mockResolvedValue(undefined),
      getStorageDir: jest.fn().mockResolvedValue(null),
      getTaskRepository: jest.fn().mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
    };

    return {
      context: {
        sdId: 'test-sd',
        crdtManager: crdtManager as any,
        database: database as any,
        ...overrides,
      },
      crdtManager,
      database,
    };
  }

  describe('processRemoteDeletion - folder', () => {
    it('should load folder tree and upsert all folders to DB', async () => {
      const folders = [
        {
          id: 'folder-1',
          name: 'Alpha',
          parentId: null,
          sdId: 'test-sd',
          order: 0,
          deleted: false,
        },
        {
          id: 'folder-2',
          name: 'Beta',
          parentId: 'folder-1',
          sdId: 'test-sd',
          order: 0,
          deleted: true,
        },
      ];
      const mockFolderTree = createMockFolderTree(folders);
      const { context, crdtManager, database } = createMockContext();
      crdtManager.loadFolderTree.mockResolvedValue(mockFolderTree);

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('folder', 'folder-2');

      expect(result).toBe(true);
      expect(crdtManager.loadFolderTree).toHaveBeenCalledWith('test-sd');
      // Must sync all CRDT folders to DB (DB-first: DB is source of truth for reads)
      expect(database.upsertFolder).toHaveBeenCalledTimes(2);
      expect(database.upsertFolder).toHaveBeenCalledWith(folders[0]);
      expect(database.upsertFolder).toHaveBeenCalledWith(folders[1]);
    });

    it('should return true when folder tree is empty', async () => {
      const { context, database } = createMockContext();

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('folder', 'folder-nonexistent');

      expect(result).toBe(true);
      expect(database.upsertFolder).not.toHaveBeenCalled();
    });

    it('should return false when loadFolderTree throws', async () => {
      const { context, crdtManager } = createMockContext();
      crdtManager.loadFolderTree.mockRejectedValue(new Error('CRDT load failed'));

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('folder', 'folder-error');

      expect(result).toBe(false);
    });
  });

  describe('processRemoteDeletion - project', () => {
    it('should close and untrack an open project window when project is remotely deleted', async () => {
      const mockWindow = createMockWindow();
      const projectWindowManager = createMockProjectWindowManager(mockWindow);
      const { context, crdtManager } = createMockContext({
        projectWindowManager: projectWindowManager as any,
      });

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('project', 'proj-123');

      expect(result).toBe(true);
      expect(crdtManager.reloadProjects).toHaveBeenCalledWith('test-sd');
      expect(projectWindowManager.getProjectWindow).toHaveBeenCalledWith('proj-123');
      expect(mockWindow.close).toHaveBeenCalled();
      expect(projectWindowManager.closeProjectWindow).toHaveBeenCalledWith('proj-123');
    });

    it('should not throw when no project window is open for the deleted project', async () => {
      const projectWindowManager = createMockProjectWindowManager(undefined);
      const { context, crdtManager } = createMockContext({
        projectWindowManager: projectWindowManager as any,
      });

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('project', 'proj-no-window');

      expect(result).toBe(true);
      expect(crdtManager.reloadProjects).toHaveBeenCalledWith('test-sd');
      expect(projectWindowManager.getProjectWindow).toHaveBeenCalledWith('proj-no-window');
      // close should not be called when window doesn't exist
      expect(projectWindowManager.closeProjectWindow).not.toHaveBeenCalled();
    });

    it('should not throw when projectWindowManager is not provided', async () => {
      const { context, crdtManager } = createMockContext(); // no projectWindowManager

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('project', 'proj-456');

      expect(result).toBe(true);
      expect(crdtManager.reloadProjects).toHaveBeenCalledWith('test-sd');
    });

    it('should not call window.close() if the window is already destroyed', async () => {
      const mockWindow = createMockWindow();
      mockWindow.isDestroyed.mockReturnValue(true);
      const projectWindowManager = createMockProjectWindowManager(mockWindow);
      const { context } = createMockContext({ projectWindowManager: projectWindowManager as any });

      const callbacks = createDeletionSyncCallbacks(context);
      await callbacks.processRemoteDeletion('project', 'proj-destroyed');

      expect(mockWindow.close).not.toHaveBeenCalled();
      expect(projectWindowManager.closeProjectWindow).toHaveBeenCalledWith('proj-destroyed');
    });
  });
});
