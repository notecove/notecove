/**
 * Tests for SD Watcher Callback Factories
 *
 * Tests the createActivitySyncCallbacks factory function, focusing on
 * the reloadItem callback behavior for tasks and notes.
 */

import * as Y from 'yjs';
import { createActivitySyncCallbacks, createDeletionSyncCallbacks } from '../sd-watcher-callbacks';
import type { ActivityCallbackContext, DeletionCallbackContext } from '../sd-watcher-callbacks';
import { safeBroadcast } from '../safe-broadcast';
import { existsSync } from 'fs';
import { readFile, rm } from 'fs/promises';
import * as nodePath from 'path';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

// Mock electron
jest.mock('../storage/sd-file-system', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  getSdFileSystem: () => require('./helpers/sd-fs-over-fs').sdFsOverFs(),
}));

jest.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: jest.fn().mockReturnValue([]),
  },
}));

// Mock sync-note-indexes
jest.mock('../sync-note-indexes', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

// Mock 'fs' so we can control existsSync() in checkItemExists and processRemoteDeletion
jest.mock('fs', () => ({
  existsSync: jest.fn().mockReturnValue(false),
}));

// Mock 'fs/promises' for rm()
jest.mock('fs/promises', () => ({
  rm: jest.fn().mockResolvedValue(undefined),
  readFile: jest.fn().mockResolvedValue(''),
}));

// Mock safe-broadcast to avoid Electron window dependency
jest.mock('../safe-broadcast', () => ({
  safeBroadcast: jest.fn(),
}));

describe('createActivitySyncCallbacks', () => {
  // Mock helpers
  function createMockNoteDoc(metadata: Record<string, unknown>, hasMetadata = true) {
    return {
      getMetadata: jest.fn().mockReturnValue(metadata),
      hasMetadata: jest.fn().mockReturnValue(hasMetadata),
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

  function createMockChatChannelRepo() {
    return {
      upsertChannel: jest.fn().mockResolvedValue(undefined),
      upsertMessage: jest.fn().mockResolvedValue(undefined),
      upsertReply: jest.fn().mockResolvedValue(undefined),
      upsertReaction: jest.fn().mockResolvedValue(undefined),
      deleteReaction: jest.fn().mockResolvedValue(undefined),
      // Default to an empty cache so every message/reply/reaction looks
      // uncached (-> always upserted), matching the pre-watermark behavior
      // for tests that don't care about the watermark/batching fix itself.
      getMessagesForChannel: jest.fn().mockResolvedValue([]),
      getAllRepliesForChannel: jest.fn().mockResolvedValue([]),
      getAllReactionsForChannel: jest.fn().mockResolvedValue([]),
    };
  }

  function createMockContext(overrides?: Partial<ActivityCallbackContext>): {
    context: ActivityCallbackContext;
    crdtManager: any;
    database: any;
    taskRepo: ReturnType<typeof createMockTaskRepo>;
    chatChannelRepo: ReturnType<typeof createMockChatChannelRepo>;
  } {
    const taskRepo = createMockTaskRepo();
    const chatChannelRepo = createMockChatChannelRepo();
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn(),
      getDocument: jest.fn(),
      getLoadedNotes: jest.fn().mockReturnValue([]),
      syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
      checkCRDTLogExists: jest.fn().mockResolvedValue(false),
      reloadChannel: jest.fn().mockResolvedValue(undefined),
      loadChannel: jest.fn().mockResolvedValue(undefined),
      unloadChannel: jest.fn().mockResolvedValue(undefined),
      getChannelDoc: jest.fn().mockReturnValue(undefined),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue(null),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      getLinksToNote: jest.fn().mockResolvedValue([]),
      getNotes: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue(taskRepo),
      getChatChannelRepository: jest.fn().mockReturnValue(chatChannelRepo),
      getChatMessageRepository: jest.fn().mockReturnValue(chatChannelRepo),
      getChatMessageReplyRepository: jest.fn().mockReturnValue(chatChannelRepo),
      getChatMessageReactionRepository: jest.fn().mockReturnValue(chatChannelRepo),
      getNotificationRuleRepository: jest
        .fn()
        .mockReturnValue({ listByProject: jest.fn().mockResolvedValue([]) }),
      transaction: jest.fn(async (fn: () => Promise<unknown>) => fn()),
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
      chatChannelRepo,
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

  describe('reloadNote - soft-deleted note title preservation', () => {
    it('should preserve existing DB title when note is already soft-deleted (e.g. [Moved] prefix)', async () => {
      const { context, crdtManager, database } = createMockContext();
      const noteId = 'note-moved-preserve-title-01';
      const sdId = 'test-sd';

      // Existing note in DB is soft-deleted with a [Moved] prefix set by processRemoteDeletion
      const existingNote = {
        id: noteId,
        sdId,
        title: '[Moved] My Important Note',
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: true, // soft-deleted
        pinned: false,
        contentPreview: '',
        contentText: '',
      };
      database.getNote.mockResolvedValue(existingNote);

      // CRDT metadata has the original title (without [Moved] prefix) but
      // agrees the note is deleted — title preservation triggers when both
      // DB and CRDT agree the note stays deleted.
      const metadata = {
        isTask: false,
        title: 'My Important Note',
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: true, // CRDT also sees the note as deleted
        pinned: false,
      };
      const mockNoteDoc = createMockNoteDoc(metadata);
      // Use a real Y.Doc — reloadNoteImpl calls Y.encodeStateAsUpdate on existing note path
      const realDoc = new Y.Doc();

      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(realDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadNote(noteId, sdId);

      // The [Moved] prefix title must be preserved — not overwritten by CRDT
      expect(database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          title: '[Moved] My Important Note',
          deleted: true,
        })
      );
    });

    it('should use CRDT [Moved] title over stale DB title when tombstone arrived first', async () => {
      // Regression: if tombstone arrives before activity log, processRemoteDeletion
      // soft-deletes with DB title "[Moved] Untitled" (stale). Activity log then
      // arrives with CRDT title "[Moved] Correct Title". The CRDT title must win.
      const { context, crdtManager, database } = createMockContext();
      const noteId = 'note-migration-race-01';
      const sdId = 'test-sd';

      // Tombstone arrived first: note is deleted with stale "[Moved] Untitled" title
      const existingNote = {
        id: noteId,
        sdId,
        title: '[Moved] Untitled',
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
      };
      database.getNote.mockResolvedValue(existingNote);

      // Activity log arrives: CRDT has the correct [Moved] title (migration step 2.5)
      const metadata = {
        isTask: false,
        title: '[Moved] My Real Title',
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: true,
        pinned: false,
      };
      const mockNoteDoc = createMockNoteDoc(metadata);
      const realDoc = new Y.Doc();

      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(realDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadNote(noteId, sdId);

      // CRDT's "[Moved]" title must override the stale "[Moved] Untitled" DB title
      expect(database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          title: '[Moved] My Real Title',
          deleted: true,
        })
      );
    });
  });

  describe('reloadNote - ghost note resurrection prevention', () => {
    it('should NOT import a note that has no content and no CRDT metadata (permanently deleted ghost)', async () => {
      const { context, crdtManager, database } = createMockContext();
      const noteId = '5Xwulp7vQOCoGo-BCzIxFA';
      const sdId = 'test-sd';

      // Note is NOT in the DB (was permanently deleted)
      database.getNote.mockResolvedValue(null);

      // CRDT load succeeds but returns an empty snapshot (ENOENT → createEmpty)
      // hasMetadata() returns false because required fields are missing
      const emptyNoteDoc = createMockNoteDoc({}, false); // hasMetadata = false
      const emptyYDoc = createMockYDoc(0); // no content

      crdtManager.getNoteDoc.mockReturnValue(emptyNoteDoc);
      crdtManager.getDocument.mockReturnValue(emptyYDoc);

      const callbacks = createActivitySyncCallbacks(context);
      // The function throws (error bubbles up to the watcher retry loop) — that's expected
      await expect(callbacks.reloadNote(noteId, sdId)).rejects.toThrow();

      // Should NOT resurrect the ghost — upsertNote must not be called
      expect(database.upsertNote).not.toHaveBeenCalled();
      // Should unload to clean up before throwing
      expect(crdtManager.unloadNote).toHaveBeenCalledWith(noteId);
    });

    it('should import a note that has no content but valid CRDT metadata (empty note)', async () => {
      const { context, crdtManager, database } = createMockContext();
      const noteId = 'empty-note-with-valid-metadata';
      const sdId = 'test-sd';

      database.getNote.mockResolvedValue(null);

      // CRDT has valid metadata (hasMetadata = true) but empty content (new blank note)
      const metadata = {
        isTask: false,
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
      };
      const mockNoteDoc = createMockNoteDoc(metadata, true); // hasMetadata = true
      const emptyYDoc = createMockYDoc(0); // no content yet

      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(emptyYDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadNote(noteId, sdId);

      // Should import: valid metadata means this is a real (empty) note
      expect(database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({ id: noteId, sdId })
      );
    });
  });

  describe('checkItemExists', () => {
    const mockExistsSync = existsSync as jest.Mock;

    it('should check sharded task path for task items', async () => {
      const { context } = createMockContext({ sdPath: '/sd/root' });
      mockExistsSync.mockReturnValue(true);

      const callbacks = createActivitySyncCallbacks(context);
      const result = await callbacks.checkItemExists!('task', 'abcdef1234567890abcdef1234');

      // Should check sharded path: tasks/a/b/abcdef1234567890abcdef1234/
      expect(mockExistsSync).toHaveBeenCalledWith(
        expect.stringContaining(nativePath('/sd/root/tasks/a/b/abcdef1234567890abcdef1234'))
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
        expect.stringContaining(nativePath('/sd/root/notes/a/b/abcdef1234567890abcdef1234'))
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

    it('should check sharded channels path for chatChannel items', async () => {
      const { context } = createMockContext({ sdPath: '/sd/root' });
      mockExistsSync.mockReturnValue(true);

      const callbacks = createActivitySyncCallbacks(context);
      const result = await callbacks.checkItemExists!('chat-channel', 'abcdef1234567890abcdef1234');

      // Should check sharded path: channels/a/b/abcdef1234567890abcdef1234/, not notes/
      expect(mockExistsSync).toHaveBeenCalledWith(
        expect.stringContaining(nativePath('/sd/root/channels/a/b/abcdef1234567890abcdef1234'))
      );
      expect(result).toBe(true);
    });

    it('should check sharded task path (not notes) for media-task items (bug fix)', async () => {
      const { context } = createMockContext({ sdPath: '/sd/root' });
      mockExistsSync.mockReturnValue(true);

      const callbacks = createActivitySyncCallbacks(context);
      const result = await callbacks.checkItemExists!('media-task', 'abcdef1234567890abcdef1234');

      // media-task's itemId is the owning task's id — must check tasks/, not notes/
      expect(mockExistsSync).toHaveBeenCalledWith(
        expect.stringContaining(nativePath('/sd/root/tasks/a/b/abcdef1234567890abcdef1234'))
      );
      expect(result).toBe(true);
    });

    it('should check sharded channels path for media-channel items (gh#131)', async () => {
      const { context } = createMockContext({ sdPath: '/sd/root' });
      mockExistsSync.mockReturnValue(true);

      const callbacks = createActivitySyncCallbacks(context);
      const result = await callbacks.checkItemExists!(
        'media-channel',
        'abcdef1234567890abcdef1234'
      );

      expect(mockExistsSync).toHaveBeenCalledWith(
        expect.stringContaining(nativePath('/sd/root/channels/a/b/abcdef1234567890abcdef1234'))
      );
      expect(result).toBe(true);
    });
  });

  describe('reloadItem - chatChannel', () => {
    function createMockChannelDoc(overrides?: {
      metadata?: Record<string, unknown> | null;
      messages?: Array<Record<string, unknown>>;
    }) {
      const metadata = overrides?.metadata ?? {
        id: 'test-channel-id-12345678',
        sdId: 'test-sd',
        name: 'general',
        participants: ['alice'],
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1,
        modified: 2,
      };
      const messages = overrides?.messages ?? [];
      return {
        getMetadata: jest.fn().mockReturnValue(metadata),
        getMessages: jest.fn().mockReturnValue(messages),
        getReplies: jest.fn().mockReturnValue([]),
        getReactions: jest.fn().mockReturnValue([]),
      };
    }

    it('loads the channel, syncs it to the DB cache, unloads it, and broadcasts an update', async () => {
      const { context, crdtManager, chatChannelRepo } = createMockContext();
      const channelId = 'test-channel-id-12345678';
      const sdId = 'test-sd';
      const message = {
        id: 'msg-1',
        channelId,
        authorId: 'alice',
        authorName: 'Alice',
        authorHandle: 'alice',
        content: 'hi',
        contentJson: null,
        created: 10,
        modified: 10,
        editedAt: null,
        deleted: false,
        deletedAt: null,
      };
      const channelDoc = createMockChannelDoc({ messages: [message] });
      // Not loaded before loadChannel() is called - matches the real ref-counted
      // crdt-manager behavior, where getChannelDoc only returns a doc once loaded.
      crdtManager.loadChannel.mockImplementation(async () => {
        crdtManager.getChannelDoc.mockReturnValue(channelDoc);
      });

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('chat-channel', channelId, sdId);

      expect(crdtManager.loadChannel).toHaveBeenCalledWith(channelId, sdId);
      expect(crdtManager.reloadChannel).not.toHaveBeenCalled();
      expect(chatChannelRepo.upsertChannel).toHaveBeenCalledWith(
        expect.objectContaining({ id: channelId, name: 'general' })
      );
      expect(chatChannelRepo.upsertMessage).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'msg-1', channelId })
      );
      expect(crdtManager.unloadChannel).toHaveBeenCalledWith(channelId);
      expect(safeBroadcast).toHaveBeenCalledWith('chatChannel:syncUpdated', {
        sdId,
        channelId,
      });
    });

    it('merges via reloadChannel instead of an unconditional load/unload when the channel is already loaded', async () => {
      // CONC / Top Issue #4 (ADR/sync/incremental-sync-pattern.md): a channel that's
      // already open in another window must be merged incrementally via reloadChannel(),
      // not cycled through loadChannel/unloadChannel - mirroring the already-loaded
      // branch used by the task/note/reference reload callbacks.
      const { context, crdtManager, chatChannelRepo } = createMockContext();
      const channelId = 'test-channel-already-loaded';
      const sdId = 'test-sd';
      const channelDoc = createMockChannelDoc();
      // Already loaded: getChannelDoc returns a doc even before any load/reload call.
      crdtManager.getChannelDoc.mockReturnValue(channelDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('chat-channel', channelId, sdId);

      expect(crdtManager.reloadChannel).toHaveBeenCalledWith(channelId, sdId);
      expect(crdtManager.loadChannel).not.toHaveBeenCalled();
      expect(crdtManager.unloadChannel).not.toHaveBeenCalled();
      expect(chatChannelRepo.upsertChannel).toHaveBeenCalledWith(
        expect.objectContaining({ id: channelDoc.getMetadata().id })
      );
      expect(safeBroadcast).toHaveBeenCalledWith('chatChannel:syncUpdated', {
        sdId,
        channelId,
      });
    });

    it('unloads the channel even when getChannelDoc returns undefined', async () => {
      const { context, crdtManager, chatChannelRepo } = createMockContext();
      const channelId = 'test-channel-id-no-doc';
      const sdId = 'test-sd';
      crdtManager.getChannelDoc.mockReturnValue(undefined);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('chat-channel', channelId, sdId);

      expect(chatChannelRepo.upsertChannel).not.toHaveBeenCalled();
      expect(crdtManager.unloadChannel).toHaveBeenCalledWith(channelId);
      expect(safeBroadcast).toHaveBeenCalledWith('chatChannel:syncUpdated', {
        sdId,
        channelId,
      });
    });

    it('should log and continue (not rethrow) if loadChannel fails', async () => {
      const { context, crdtManager } = createMockContext();
      const channelId = 'test-channel-id-99999999';
      const sdId = 'test-sd';
      crdtManager.loadChannel.mockRejectedValue(new Error('boom'));

      const callbacks = createActivitySyncCallbacks(context);
      await expect(callbacks.reloadItem!('chat-channel', channelId, sdId)).resolves.not.toThrow();
    });

    it('still unloads the channel if syncing to the DB cache fails', async () => {
      const { context, crdtManager, chatChannelRepo } = createMockContext();
      const channelId = 'test-channel-id-sync-fail';
      const sdId = 'test-sd';
      const channelDoc = createMockChannelDoc();
      crdtManager.loadChannel.mockImplementation(async () => {
        crdtManager.getChannelDoc.mockReturnValue(channelDoc);
      });
      chatChannelRepo.upsertChannel.mockRejectedValue(new Error('db boom'));

      const callbacks = createActivitySyncCallbacks(context);
      await expect(callbacks.reloadItem!('chat-channel', channelId, sdId)).resolves.not.toThrow();

      expect(crdtManager.unloadChannel).toHaveBeenCalledWith(channelId);
    });
  });

  describe('syncChatChannelToDb watermark/batching (gh#131 code review Finding - Performance)', () => {
    // Every ActivitySync reload previously re-upserted a channel's ENTIRE
    // message/reply/reaction history unconditionally, on every single sync
    // tick, growing toward O(n^2) cumulative cost as a channel's history
    // grew. The fix: skip re-upserting items the DB cache already has at an
    // equal-or-newer `modified` timestamp, and batch whatever upserts do run
    // inside a single transaction.
    function createMockChannelDoc(overrides?: {
      metadata?: Record<string, unknown> | null;
      messages?: Array<Record<string, unknown>>;
      repliesByMessage?: Record<string, Array<Record<string, unknown>>>;
      reactionsByMessage?: Record<string, Array<Record<string, unknown>>>;
    }) {
      const metadata = overrides?.metadata ?? {
        id: 'test-channel-id-12345678',
        sdId: 'test-sd',
        name: 'general',
        participants: ['alice'],
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1,
        modified: 2,
      };
      const messages = overrides?.messages ?? [];
      const repliesByMessage = overrides?.repliesByMessage ?? {};
      const reactionsByMessage = overrides?.reactionsByMessage ?? {};
      return {
        getMetadata: jest.fn().mockReturnValue(metadata),
        getMessages: jest.fn().mockReturnValue(messages),
        getReplies: jest.fn().mockImplementation((messageId: string) => {
          return repliesByMessage[messageId] ?? [];
        }),
        getReactions: jest.fn().mockImplementation((messageId: string) => {
          return reactionsByMessage[messageId] ?? [];
        }),
      };
    }

    function buildMessage(overrides?: Partial<Record<string, unknown>>) {
      return {
        id: 'msg-1',
        channelId: 'test-channel-id-12345678',
        authorId: 'alice',
        authorName: 'Alice',
        authorHandle: 'alice',
        content: 'hi',
        contentJson: null,
        created: 10,
        modified: 10,
        editedAt: null,
        deleted: false,
        deletedAt: null,
        ...overrides,
      };
    }

    it('skips re-upserting a message already cached at the same modified timestamp', async () => {
      const { context, crdtManager, chatChannelRepo } = createMockContext();
      const channelId = 'test-channel-id-12345678';
      const sdId = 'test-sd';
      const message = buildMessage();
      const channelDoc = createMockChannelDoc({ messages: [message] });
      crdtManager.loadChannel.mockImplementation(async () => {
        crdtManager.getChannelDoc.mockReturnValue(channelDoc);
      });
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([{ id: 'msg-1', modified: 10 }]);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('chat-channel', channelId, sdId);

      expect(chatChannelRepo.upsertMessage).not.toHaveBeenCalled();
    });

    it('still upserts a message whose CRDT modified timestamp is newer than the cached copy', async () => {
      const { context, crdtManager, chatChannelRepo } = createMockContext();
      const channelId = 'test-channel-id-12345678';
      const sdId = 'test-sd';
      const message = buildMessage({ modified: 20, content: 'edited' });
      const channelDoc = createMockChannelDoc({ messages: [message] });
      crdtManager.loadChannel.mockImplementation(async () => {
        crdtManager.getChannelDoc.mockReturnValue(channelDoc);
      });
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([{ id: 'msg-1', modified: 10 }]);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('chat-channel', channelId, sdId);

      expect(chatChannelRepo.upsertMessage).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'msg-1', modified: 20 })
      );
    });

    it('skips re-upserting a reply already cached at the same modified timestamp', async () => {
      const { context, crdtManager, chatChannelRepo } = createMockContext();
      const channelId = 'test-channel-id-12345678';
      const sdId = 'test-sd';
      const message = buildMessage();
      const reply = {
        id: 'reply-1',
        messageId: 'msg-1',
        authorId: 'bob',
        authorName: 'Bob',
        authorHandle: 'bob',
        content: 'reply',
        contentJson: null,
        created: 15,
        modified: 15,
      };
      const channelDoc = createMockChannelDoc({
        messages: [message],
        repliesByMessage: { 'msg-1': [reply] },
      });
      crdtManager.loadChannel.mockImplementation(async () => {
        crdtManager.getChannelDoc.mockReturnValue(channelDoc);
      });
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([{ id: 'msg-1', modified: 10 }]);
      chatChannelRepo.getAllRepliesForChannel.mockResolvedValue([{ id: 'reply-1', modified: 15 }]);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('chat-channel', channelId, sdId);

      expect(chatChannelRepo.upsertReply).not.toHaveBeenCalled();
    });

    it('skips re-upserting a reaction that is already cached (reactions are immutable once created)', async () => {
      const { context, crdtManager, chatChannelRepo } = createMockContext();
      const channelId = 'test-channel-id-12345678';
      const sdId = 'test-sd';
      const message = buildMessage();
      const reaction = {
        id: 'reaction-1',
        targetType: 'message',
        targetId: 'msg-1',
        emoji: '👍',
        authorId: 'bob',
        authorName: 'Bob',
        created: 12,
      };
      const channelDoc = createMockChannelDoc({
        messages: [message],
        reactionsByMessage: { 'msg-1': [reaction] },
      });
      crdtManager.loadChannel.mockImplementation(async () => {
        crdtManager.getChannelDoc.mockReturnValue(channelDoc);
      });
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([{ id: 'msg-1', modified: 10 }]);
      chatChannelRepo.getAllReactionsForChannel.mockResolvedValue([{ id: 'reaction-1' }]);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('chat-channel', channelId, sdId);

      expect(chatChannelRepo.upsertReaction).not.toHaveBeenCalled();
    });

    it('deletes a cached reaction that is no longer in the live CRDT (removeReaction synced from another instance, gh#131 ADR review - sync-test-guardrails)', async () => {
      const { context, crdtManager, chatChannelRepo } = createMockContext();
      const channelId = 'test-channel-id-12345678';
      const sdId = 'test-sd';
      const message = buildMessage();
      // The CRDT no longer has reaction-1 (removed via removeReaction
      // elsewhere), but it's still in this instance's cache.
      const channelDoc = createMockChannelDoc({ messages: [message], reactionsByMessage: {} });
      crdtManager.loadChannel.mockImplementation(async () => {
        crdtManager.getChannelDoc.mockReturnValue(channelDoc);
      });
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([{ id: 'msg-1', modified: 10 }]);
      chatChannelRepo.getAllReactionsForChannel.mockResolvedValue([{ id: 'reaction-1' }]);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('chat-channel', channelId, sdId);

      expect(chatChannelRepo.deleteReaction).toHaveBeenCalledWith('reaction-1');
    });

    it('batches whatever upserts do run inside a single database transaction', async () => {
      const { context, crdtManager, database } = createMockContext();
      const channelId = 'test-channel-id-12345678';
      const sdId = 'test-sd';
      const message = buildMessage();
      const channelDoc = createMockChannelDoc({ messages: [message] });
      crdtManager.loadChannel.mockImplementation(async () => {
        crdtManager.getChannelDoc.mockReturnValue(channelDoc);
      });

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('chat-channel', channelId, sdId);

      expect(database.transaction).toHaveBeenCalledTimes(1);
    });

    it('does not open a transaction when nothing needs to be upserted', async () => {
      const { context, crdtManager, chatChannelRepo, database } = createMockContext();
      const channelId = 'test-channel-id-12345678';
      const sdId = 'test-sd';
      const message = buildMessage();
      const channelDoc = createMockChannelDoc({ messages: [message] });
      crdtManager.loadChannel.mockImplementation(async () => {
        crdtManager.getChannelDoc.mockReturnValue(channelDoc);
      });
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([{ id: 'msg-1', modified: 10 }]);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('chat-channel', channelId, sdId);

      expect(database.transaction).not.toHaveBeenCalled();
    });
  });

  describe('reloadNote - pin and folder change broadcasts', () => {
    const mockSafeBroadcast = safeBroadcast as jest.Mock;

    beforeEach(() => {
      mockSafeBroadcast.mockClear();
    });

    it('should broadcast note:pinned so renderer can update pin icon', async () => {
      const { context, crdtManager, database } = createMockContext();
      const noteId = 'note-pin-sync-test-01234';
      const sdId = 'test-sd';

      const existingNote = {
        id: noteId,
        sdId,
        title: 'My Note',
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false, // currently unpinned in DB
        contentPreview: '',
        contentText: '',
      };
      database.getNote.mockResolvedValue(existingNote);

      // CRDT metadata says note is now pinned
      const metadata = {
        isTask: false,
        title: 'My Note',
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: true, // pinned in CRDT
      };
      const mockNoteDoc = createMockNoteDoc(metadata);
      const realDoc = new Y.Doc();
      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(realDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadNote(noteId, sdId);

      // note:pinned must fire with pinned:true so the renderer can update the pin icon
      // without a full note list reload
      const pinnedCall = mockSafeBroadcast.mock.calls.find(
        (call) => call[0] === 'note:pinned' && call[1]?.noteId === noteId
      );
      expect(pinnedCall).toBeDefined();
      expect(pinnedCall![1]).toEqual({ noteId, pinned: true });

      // The title broadcast goes on its own channel and carries no pin state
      const titleCall = mockSafeBroadcast.mock.calls.find(
        (call) => call[0] === 'note:title-updated' && call[1]?.noteId === noteId
      );
      expect(titleCall).toBeDefined();
    });

    it('should broadcast note:moved (not note.modified) when folder changes via sync', async () => {
      const { context, crdtManager, database } = createMockContext();
      const noteId = 'note-folder-sync-test-0123';
      const sdId = 'test-sd';

      const existingNote = {
        id: noteId,
        sdId,
        title: 'My Note',
        folderId: null, // currently in no folder
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      };
      database.getNote.mockResolvedValue(existingNote);

      // CRDT metadata says note is now in a folder
      const metadata = {
        isTask: false,
        title: 'My Note',
        folderId: 'folder-xyz-123456789012',
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
      };
      const mockNoteDoc = createMockNoteDoc(metadata);
      const realDoc = new Y.Doc();
      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(realDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadNote(noteId, sdId);

      // Must broadcast note:moved so the renderer's onMoved handler fires and
      // updates the folder badge count
      const movedCall = mockSafeBroadcast.mock.calls.find((call) => call[0] === 'note:moved');
      expect(movedCall).toBeDefined();
      expect(movedCall![1]).toMatchObject({
        noteId,
        oldFolderId: null,
        newFolderId: 'folder-xyz-123456789012',
      });

      // Must NOT broadcast folder fields on the legacy note.modified channel
      const wrongCall = mockSafeBroadcast.mock.calls.find(
        (call) =>
          call[0] === 'note.modified' &&
          call[1]?.noteId === noteId &&
          call[1]?.newFolderId !== undefined
      );
      expect(wrongCall).toBeUndefined();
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
      getChannelDoc: jest.fn().mockReturnValue(undefined),
      unloadChannel: jest.fn().mockResolvedValue(undefined),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue(null),
      deleteNote: jest.fn().mockResolvedValue(undefined),
      getFolder: jest.fn().mockResolvedValue(null),
      upsertFolder: jest.fn().mockResolvedValue(undefined),
      getStorageDir: jest.fn().mockResolvedValue(null),
      getTaskRepository: jest.fn().mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
      getChatChannelRepository: jest.fn().mockReturnValue({
        getChannel: jest.fn().mockResolvedValue(null),
        deleteChannel: jest.fn().mockResolvedValue(undefined),
      }),
      getChatMessageReactionRepository: jest.fn().mockReturnValue({
        deleteReactionsForChannel: jest.fn().mockResolvedValue(undefined),
      }),
      getChatChannelSyncStateRepository: jest.fn().mockReturnValue({
        deleteChatChannelSyncState: jest.fn().mockResolvedValue(undefined),
      }),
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

  describe('processRemoteDeletion - note', () => {
    const mockExistsSync = existsSync as jest.Mock;
    const mockSafeBroadcast = safeBroadcast as jest.Mock;

    beforeEach(() => {
      mockExistsSync.mockReturnValue(false);
      mockSafeBroadcast.mockClear();
    });

    it('should hard-delete note when no mapping file exists (normal deletion)', async () => {
      const { context, database } = createMockContext();
      database.getNote.mockResolvedValue({
        id: 'note-abc',
        title: 'My Note',
        sdId: 'test-sd',
        deleted: false,
        folderId: null,
        created: 1000,
        modified: 2000,
        pinned: false,
        contentPreview: 'preview',
        contentText: 'text',
      });
      database.getStorageDir.mockResolvedValue({ id: 'test-sd', path: '/tmp/test-sd' });
      // No mapping file
      mockExistsSync.mockReturnValue(false);

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('note', 'note-abc');

      expect(result).toBe(true);
      expect(database.deleteNote).toHaveBeenCalledWith('note-abc');
      expect(mockSafeBroadcast).toHaveBeenCalledWith('note:permanentDeleted', 'note-abc');
    });

    it('should soft-delete note with [Moved] title when mapping file exists', async () => {
      const { context, database } = createMockContext();
      const existingNote = {
        id: 'note-abc',
        title: 'Valuable Note',
        sdId: 'test-sd',
        deleted: false,
        folderId: null,
        created: 1000,
        modified: 2000,
        pinned: false,
        contentPreview: 'preview',
        contentText: 'text',
      };
      database.getNote.mockResolvedValue(existingNote);
      database.getStorageDir.mockResolvedValue({ id: 'test-sd', path: '/tmp/test-sd' });
      database.upsertNote = jest.fn().mockResolvedValue(undefined);
      // Mapping file exists
      mockExistsSync.mockReturnValue(true);

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('note', 'note-abc');

      expect(result).toBe(true);
      // Should NOT hard-delete
      expect(database.deleteNote).not.toHaveBeenCalled();
      // Should soft-delete with [Moved] prefix
      expect(database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'note-abc',
          deleted: true,
          title: '[Moved] Valuable Note',
        })
      );
      // Should broadcast note.deleted (not permanentDeleted)
      expect(mockSafeBroadcast).toHaveBeenCalledWith('note:deleted', 'note-abc');
      expect(mockSafeBroadcast).not.toHaveBeenCalledWith('note:permanentDeleted', 'note-abc');
    });

    describe('cross-SD move: note:migrated', () => {
      const mockReadFile = readFile as jest.Mock;
      const existingNote = {
        id: 'note-abc',
        title: 'Valuable Note',
        sdId: 'test-sd',
        deleted: false,
        folderId: null,
        created: 1000,
        modified: 2000,
        pinned: false,
        contentPreview: 'preview',
        contentText: 'text',
      };

      it('broadcasts note:migrated (X -> Y from the mapping file) before note:deleted', async () => {
        const { context, database } = createMockContext();
        database.getNote.mockImplementation(async (id: string) =>
          id === 'note-abc'
            ? existingNote
            : id === 'note-new'
              ? { ...existingNote, id: 'note-new', sdId: 'sd-target', folderId: 'folder-t' }
              : null
        );
        database.getStorageDir.mockResolvedValue({ id: 'test-sd', path: '/tmp/test-sd' });
        database.upsertNote = jest.fn().mockResolvedValue(undefined);
        mockExistsSync.mockReturnValue(true);
        // Mapping file written by CrdtMigrationService: "{targetSdId}:{newNoteId}"
        mockReadFile.mockResolvedValue(new TextEncoder().encode('sd-target:note-new'));

        const callbacks = createDeletionSyncCallbacks(context);
        await callbacks.processRemoteDeletion('note', 'note-abc');

        const calls = mockSafeBroadcast.mock.calls;
        const channels = calls.map((c) => c[0]);
        const migrated = calls.find((c) => c[0] === 'note:migrated');
        expect(migrated![1]).toEqual({
          oldNoteId: 'note-abc',
          newNoteId: 'note-new',
          sdId: 'sd-target',
          folderId: 'folder-t',
        });
        expect(channels.indexOf('note:migrated')).toBeLessThan(channels.indexOf('note:deleted'));
      });

      it('does not broadcast note:migrated when the new note is not in the database yet', async () => {
        const { context, database } = createMockContext();
        database.getNote.mockImplementation(async (id: string) =>
          id === 'note-abc' ? existingNote : null
        );
        database.getStorageDir.mockResolvedValue({ id: 'test-sd', path: '/tmp/test-sd' });
        database.upsertNote = jest.fn().mockResolvedValue(undefined);
        mockExistsSync.mockReturnValue(true);
        mockReadFile.mockResolvedValue('sd-target:note-new');

        const callbacks = createDeletionSyncCallbacks(context);
        await callbacks.processRemoteDeletion('note', 'note-abc');

        expect(mockSafeBroadcast).not.toHaveBeenCalledWith('note:migrated', expect.anything());
        expect(mockSafeBroadcast).toHaveBeenCalledWith('note:deleted', 'note-abc');
      });

      it('still soft-deletes and broadcasts note:deleted when the mapping file is unreadable', async () => {
        const { context, database } = createMockContext();
        database.getNote.mockResolvedValue(existingNote);
        database.getStorageDir.mockResolvedValue({ id: 'test-sd', path: '/tmp/test-sd' });
        database.upsertNote = jest.fn().mockResolvedValue(undefined);
        mockExistsSync.mockReturnValue(true);
        mockReadFile.mockRejectedValue(new Error('EIO'));

        const callbacks = createDeletionSyncCallbacks(context);
        const result = await callbacks.processRemoteDeletion('note', 'note-abc');

        expect(result).toBe(true);
        expect(mockSafeBroadcast).not.toHaveBeenCalledWith('note:migrated', expect.anything());
        expect(mockSafeBroadcast).toHaveBeenCalledWith('note:deleted', 'note-abc');
      });
    });

    it('should return false when note does not exist in database', async () => {
      const { context, database } = createMockContext();
      database.getNote.mockResolvedValue(null);

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('note', 'note-xyz');

      expect(result).toBe(false);
      expect(database.deleteNote).not.toHaveBeenCalled();
    });

    it('should skip already soft-deleted note to prevent double [Moved] prefix on restart', async () => {
      // After app restart, processedDeletions is reset and tombstones are re-processed.
      // If a note is already deleted=true (e.g. soft-deleted as "[Moved]"), we must
      // skip it to avoid prepending "[Moved]" a second time.
      const { context, database } = createMockContext();
      database.getNote.mockResolvedValue({
        id: 'note-already-deleted',
        title: '[Moved] My Note',
        sdId: 'test-sd',
        deleted: true, // already soft-deleted
        folderId: null,
        created: 1000,
        modified: 2000,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });
      database.upsertNote = jest.fn().mockResolvedValue(undefined);
      // getStorageDir returns null — can't check CRDT files, skip gracefully
      database.getStorageDir.mockResolvedValue(null);

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('note', 'note-already-deleted');

      expect(result).toBe(false);
      // Must not modify the note (prevents "[Moved] [Moved]" double-prefix)
      expect(database.upsertNote).not.toHaveBeenCalled();
      expect(database.deleteNote).not.toHaveBeenCalled();
    });

    it('should permanently delete soft-deleted note when CRDT files are absent (empty trash from another node)', async () => {
      // When another node empties trash, it deletes the CRDT files.
      // The deletion log entry re-arrives here for a note that is already soft-deleted.
      // Check CRDT file existence: if files are gone → permanently delete.
      const { context, database } = createMockContext();
      database.getNote.mockResolvedValue({
        id: 'note-emptied',
        title: '[Moved] My Note',
        sdId: 'test-sd',
        deleted: true,
        folderId: null,
        created: 1000,
        modified: 2000,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });
      database.getStorageDir.mockResolvedValue({ id: 'test-sd', path: '/tmp/test-sd' });
      mockExistsSync.mockReturnValue(false); // CRDT files are gone

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('note', 'note-emptied');

      expect(result).toBe(false);
      expect(database.deleteNote).toHaveBeenCalledWith('note-emptied');
      expect(mockSafeBroadcast).toHaveBeenCalledWith('note:permanentDeleted', 'note-emptied');
    });

    it('should skip already soft-deleted note when CRDT files still exist (tombstone re-processed on restart)', async () => {
      // After app restart, if a note is already soft-deleted AND CRDT files still exist,
      // this is a re-processed tombstone (not an empty-trash event) — skip it.
      const { context, database } = createMockContext();
      database.getNote.mockResolvedValue({
        id: 'note-reprocessed',
        title: '[Moved] My Note',
        sdId: 'test-sd',
        deleted: true,
        folderId: null,
        created: 1000,
        modified: 2000,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });
      database.getStorageDir.mockResolvedValue({ id: 'test-sd', path: '/tmp/test-sd' });
      mockExistsSync.mockReturnValue(true); // CRDT files still exist

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('note', 'note-reprocessed');

      expect(result).toBe(false);
      expect(database.deleteNote).not.toHaveBeenCalled();
      expect(mockSafeBroadcast).not.toHaveBeenCalledWith(
        'note:permanentDeleted',
        expect.anything()
      );
    });
  });

  describe('processRemoteDeletion - task', () => {
    const mockExistsSync = existsSync as jest.Mock;
    const mockSafeBroadcast = safeBroadcast as jest.Mock;

    const existingTask = {
      id: 'task-abc',
      title: 'Valuable Task',
      sdId: 'test-sd',
      deleted: false,
      folderId: null,
      created: 1000,
      modified: 2000,
      pinned: false,
      contentPreview: '',
      contentText: '',
    };

    beforeEach(() => {
      mockExistsSync.mockReturnValue(false);
      mockSafeBroadcast.mockClear();
    });

    it('should soft-delete task with [Moved] title when cross-SD mapping file exists', async () => {
      const { context, database } = createMockContext();
      database.getNote.mockResolvedValue(existingTask);
      database.getStorageDir.mockResolvedValue({ id: 'test-sd', path: '/tmp/test-sd' });
      database.upsertNote = jest.fn().mockResolvedValue(undefined);
      mockExistsSync.mockReturnValue(true);

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('task', 'task-abc');

      expect(result).toBe(true);
      expect(database.deleteNote).not.toHaveBeenCalled();
      expect(database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'task-abc', deleted: true, title: '[Moved] Valuable Task' })
      );
      expect(mockSafeBroadcast).not.toHaveBeenCalledWith('task:permanentDeleted', 'task-abc');
    });
  });

  describe('processRemoteDeletion - chatChannel', () => {
    const mockSafeBroadcast = safeBroadcast as jest.Mock;
    const existingChannel = {
      id: 'channel-abc',
      sdId: 'test-sd',
      deleted: true,
      purged: false,
    };

    beforeEach(() => {
      mockSafeBroadcast.mockClear();
    });

    it('returns false when the channel is already gone from the database', async () => {
      const { context, database } = createMockContext();
      database.getChatChannelRepository().getChannel.mockResolvedValue(null);

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('chat-channel', 'channel-gone');

      expect(result).toBe(false);
    });

    it('removes the channel directory, hard-deletes the row, and broadcasts', async () => {
      const { context, database, crdtManager } = createMockContext();
      const chatChannelRepo = database.getChatChannelRepository();
      chatChannelRepo.getChannel.mockResolvedValue(existingChannel);
      database.getStorageDir.mockResolvedValue({ id: 'test-sd', path: nativePath('/sd/root') });
      crdtManager.getChannelDoc.mockReturnValue({});

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('chat-channel', 'channel-abc');

      expect(result).toBe(true);
      expect(rm).toHaveBeenCalledWith(
        expect.stringContaining(nativePath('/sd/root/channels')),
        expect.objectContaining({ recursive: true, force: true })
      );
      expect(
        database.getChatMessageReactionRepository().deleteReactionsForChannel
      ).toHaveBeenCalledWith('channel-abc');
      expect(chatChannelRepo.deleteChannel).toHaveBeenCalledWith('channel-abc');
      expect(
        database.getChatChannelSyncStateRepository().deleteChatChannelSyncState
      ).toHaveBeenCalledWith('channel-abc', 'test-sd');
      expect(crdtManager.unloadChannel).toHaveBeenCalledWith('channel-abc');
      expect(mockSafeBroadcast).toHaveBeenCalledWith('chatChannel:permanentDeleted', 'channel-abc');
    });

    it('does not throw when the storage directory is missing', async () => {
      const { context, database } = createMockContext();
      database.getChatChannelRepository().getChannel.mockResolvedValue(existingChannel);
      database.getStorageDir.mockResolvedValue(null);

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.processRemoteDeletion('chat-channel', 'channel-abc');

      expect(result).toBe(true);
    });

    it('only unloads the channel doc from CRDT manager when it is currently loaded', async () => {
      const { context, database, crdtManager } = createMockContext();
      database.getChatChannelRepository().getChannel.mockResolvedValue(existingChannel);
      crdtManager.getChannelDoc.mockReturnValue(undefined);

      const callbacks = createDeletionSyncCallbacks(context);
      await callbacks.processRemoteDeletion('chat-channel', 'channel-abc');

      expect(crdtManager.unloadChannel).not.toHaveBeenCalled();
    });
  });

  describe('checkItemExists (deletion sync)', () => {
    it('returns true for a chatChannel still present in the cache', async () => {
      const { context, database } = createMockContext();
      database.getChatChannelRepository().getChannel.mockResolvedValue({ id: 'channel-1' });

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.checkItemExists!('chat-channel', 'channel-1');

      expect(result).toBe(true);
    });

    it('returns false for a chatChannel no longer in the cache', async () => {
      const { context, database } = createMockContext();
      database.getChatChannelRepository().getChannel.mockResolvedValue(null);

      const callbacks = createDeletionSyncCallbacks(context);
      const result = await callbacks.checkItemExists!('chat-channel', 'channel-gone');

      expect(result).toBe(false);
    });
  });
});

describe('createActivitySyncCallbacks - source: sync events', () => {
  // Reuse the same mock factory from the main describe block
  function createMockNoteDoc(metadata: Record<string, unknown>, hasMetadata = true) {
    return {
      getMetadata: jest.fn().mockReturnValue(metadata),
      hasMetadata: jest.fn().mockReturnValue(hasMetadata),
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

  function makeTaskMetadata(overrides = {}) {
    return {
      isTask: true,
      projectId: 'project-1',
      title: 'Synced Task',
      sdId: 'test-sd',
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
      ...overrides,
    };
  }

  it('emits task.created with source=sync when a new task arrives via sync', async () => {
    const emitMock = jest.fn();
    const eventBus = { emit: emitMock };

    const taskRepo = {
      getTask: jest.fn().mockResolvedValue(null), // task doesn't exist yet
      upsertTaskFromSync: jest
        .fn()
        .mockResolvedValue({ id: 'task-sync-1', title: 'Synced Task', projectId: 'project-1' }),
      syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
    };
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn().mockReturnValue(createMockNoteDoc(makeTaskMetadata())),
      getDocument: jest.fn().mockReturnValue(createMockYDoc(0)),
      getLoadedNotes: jest.fn().mockReturnValue([]),
      syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
      checkCRDTLogExists: jest.fn().mockResolvedValue(false),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue(null),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      getLinksToNote: jest.fn().mockResolvedValue([]),
      getNotes: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue(taskRepo),
      getNotificationRuleRepository: jest
        .fn()
        .mockReturnValue({ listByProject: jest.fn().mockResolvedValue([]) }),
    };

    const context = {
      sdId: 'test-sd',
      sdPath: '/test/sd',
      crdtManager: crdtManager as never,
      database: database as never,

      eventBus: eventBus as any,
    };

    const callbacks = createActivitySyncCallbacks(context);
    await callbacks.reloadItem!('task', 'task-sync-1', 'test-sd');

    const syncEmits = emitMock.mock.calls.filter(
      (args: [{ type: string }]) => args[0].type === 'task.created'
    );
    expect(syncEmits.length).toBeGreaterThan(0);
    expect(syncEmits[0][0]).toMatchObject({
      type: 'task.created',
      source: 'sync',
      item: expect.objectContaining({ type: 'task', id: 'task-sync-1' }),
    });
  });

  it('emits task.modified with source=sync when an existing task is updated via sync', async () => {
    const emitMock = jest.fn();
    const eventBus = { emit: emitMock };

    const existingTask = {
      id: 'task-existing-1',
      title: 'Old Title',
      projectId: 'project-1',
      folderId: 'folder-1',
      sdId: 'test-sd',
      deleted: false,
    };
    const syncedTask = { ...existingTask, title: 'Updated Title' };
    const taskRepo = {
      getTask: jest.fn().mockResolvedValue(existingTask), // task exists
      upsertTaskFromSync: jest.fn().mockResolvedValue(syncedTask),
      syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
    };
    // Use a real Y.Doc so Y.encodeStateAsUpdate works
    const realYDoc = new Y.Doc();
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest
        .fn()
        .mockReturnValue(createMockNoteDoc(makeTaskMetadata({ title: 'Updated Title' }))),
      getDocument: jest.fn().mockReturnValue(realYDoc),
      getLoadedNotes: jest.fn().mockReturnValue([]),
      syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
      checkCRDTLogExists: jest.fn().mockResolvedValue(false),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue(null),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      getLinksToNote: jest.fn().mockResolvedValue([]),
      getNotes: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue(taskRepo),
      getNotificationRuleRepository: jest
        .fn()
        .mockReturnValue({ listByProject: jest.fn().mockResolvedValue([]) }),
    };

    const context = {
      sdId: 'test-sd',
      sdPath: '/test/sd',
      crdtManager: crdtManager as never,
      database: database as never,

      eventBus: eventBus as any,
    };

    const callbacks = createActivitySyncCallbacks(context);
    await callbacks.reloadItem!('task', 'task-existing-1', 'test-sd');

    const modifiedEmits = emitMock.mock.calls.filter(
      (args: [{ type: string }]) => args[0].type === 'task.modified'
    );
    expect(modifiedEmits.length).toBeGreaterThan(0);
    expect(modifiedEmits[0][0]).toMatchObject({
      type: 'task.modified',
      source: 'sync',
    });
  });

  it('emits task.notification_matched when a sync-driven state transition matches an enabled rule', async () => {
    const emitMock = jest.fn();
    const eventBus = { emit: emitMock };

    const existingTask = {
      id: 'task-existing-1',
      title: 'Old Title',
      projectId: 'project-1',
      folderId: 'folder-1',
      sdId: 'test-sd',
      deleted: false,
      stateId: 'state-todo',
      typeId: null,
      typeIds: [],
      priority: 3,
      hasUncompletedBlockers: false,
      blockerCount: 0,
      isTerminal: false,
      parentTaskId: null,
      childCount: 0,
      hasGrandchildren: false,
      hasGreatGrandchildren: false,
      created: 1000,
      modified: 1000,
    };
    const syncedTask = { ...existingTask, stateId: 'state-done', modified: 2000 };
    const taskRepo = {
      getTask: jest.fn().mockResolvedValue(existingTask),
      upsertTaskFromSync: jest.fn().mockResolvedValue(syncedTask),
      syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
    };
    const realYDoc = new Y.Doc();
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest
        .fn()
        .mockReturnValue(createMockNoteDoc(makeTaskMetadata({ stateId: 'state-done' }))),
      getDocument: jest.fn().mockReturnValue(realYDoc),
      getLoadedNotes: jest.fn().mockReturnValue([]),
      syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
      checkCRDTLogExists: jest.fn().mockResolvedValue(false),
    };
    const notificationRuleRepo = {
      listByProject: jest.fn().mockResolvedValue([
        {
          id: 'rule-1',
          projectId: 'project-1',
          name: 'Moved to Done',
          fromFilterJson: null,
          toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
          notifyOnCatchup: false,
          enabled: true,
          createdAt: 0,
          updatedAt: 0,
        },
      ]),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue(null),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      getLinksToNote: jest.fn().mockResolvedValue([]),
      getNotes: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue(taskRepo),
      getNotificationRuleRepository: jest.fn().mockReturnValue(notificationRuleRepo),
    };

    const context = {
      sdId: 'test-sd',
      sdPath: '/test/sd',
      crdtManager: crdtManager as never,
      database: database as never,

      eventBus: eventBus as any,
    };

    const callbacks = createActivitySyncCallbacks(context);
    await callbacks.reloadItem!('task', 'task-existing-1', 'test-sd');

    const matchedEmits = emitMock.mock.calls.filter(
      (args: [{ type: string }]) => args[0].type === 'task.notification_matched'
    );
    expect(matchedEmits.length).toBe(1);
    expect(matchedEmits[0][0]).toMatchObject({
      type: 'task.notification_matched',
      source: 'sync',
      payload: expect.objectContaining({ ruleId: 'rule-1', origin: 'sync' }),
    });
  });

  it('passes origin=catchup to the evaluator when reloadItem is called with isInitialSync=true', async () => {
    const emitMock = jest.fn();
    const eventBus = { emit: emitMock };

    const existingTask = {
      id: 'task-existing-1',
      title: 'Old Title',
      projectId: 'project-1',
      folderId: 'folder-1',
      sdId: 'test-sd',
      deleted: false,
      stateId: 'state-todo',
      typeId: null,
      typeIds: [],
      priority: 3,
      hasUncompletedBlockers: false,
      blockerCount: 0,
      isTerminal: false,
      parentTaskId: null,
      childCount: 0,
      hasGrandchildren: false,
      hasGreatGrandchildren: false,
      created: 1000,
      modified: 1000,
    };
    const syncedTask = { ...existingTask, stateId: 'state-done', modified: 2000 };
    const taskRepo = {
      getTask: jest.fn().mockResolvedValue(existingTask),
      upsertTaskFromSync: jest.fn().mockResolvedValue(syncedTask),
      syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
    };
    const realYDoc = new Y.Doc();
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest
        .fn()
        .mockReturnValue(createMockNoteDoc(makeTaskMetadata({ stateId: 'state-done' }))),
      getDocument: jest.fn().mockReturnValue(realYDoc),
      getLoadedNotes: jest.fn().mockReturnValue([]),
      syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
      checkCRDTLogExists: jest.fn().mockResolvedValue(false),
    };
    const notificationRuleRepo = {
      listByProject: jest.fn().mockResolvedValue([
        {
          id: 'rule-catchup-off',
          projectId: 'project-1',
          name: 'Moved to Done (no catchup)',
          fromFilterJson: null,
          toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
          notifyOnCatchup: false,
          enabled: true,
          createdAt: 0,
          updatedAt: 0,
        },
        {
          id: 'rule-catchup-on',
          projectId: 'project-1',
          name: 'Moved to Done (with catchup)',
          fromFilterJson: null,
          toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
          notifyOnCatchup: true,
          enabled: true,
          createdAt: 0,
          updatedAt: 0,
        },
      ]),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue(null),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      getLinksToNote: jest.fn().mockResolvedValue([]),
      getNotes: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue(taskRepo),
      getNotificationRuleRepository: jest.fn().mockReturnValue(notificationRuleRepo),
    };

    const context = {
      sdId: 'test-sd',
      sdPath: '/test/sd',
      crdtManager: crdtManager as never,
      database: database as never,

      eventBus: eventBus as any,
    };

    const callbacks = createActivitySyncCallbacks(context);
    // isInitialSync=true simulates a bulk catch-up replay (e.g. after reconnect),
    // as opposed to a live incremental sync update.
    await callbacks.reloadItem!('task', 'task-existing-1', 'test-sd', true);

    const matchedEmits = emitMock.mock.calls.filter(
      (args: [{ type: string }]) => args[0].type === 'task.notification_matched'
    );
    // Only the notifyOnCatchup=true rule should fire during a catchup replay.
    expect(matchedEmits.length).toBe(1);
    expect(matchedEmits[0][0]).toMatchObject({
      type: 'task.notification_matched',
      source: 'sync',
      payload: expect.objectContaining({ ruleId: 'rule-catchup-on', origin: 'catchup' }),
    });
  });

  it('passes origin=sync to the evaluator for a brand-new task created via live sync', async () => {
    const emitMock = jest.fn();
    const eventBus = { emit: emitMock };

    const syncedTask = {
      id: 'task-new-live-1',
      title: 'Synced Task',
      projectId: 'project-1',
      folderId: 'folder-1',
      sdId: 'test-sd',
      deleted: false,
      stateId: 'state-done',
      typeId: null,
      typeIds: [],
      priority: 3,
      hasUncompletedBlockers: false,
      blockerCount: 0,
      isTerminal: false,
      parentTaskId: null,
      childCount: 0,
      hasGrandchildren: false,
      hasGreatGrandchildren: false,
      created: 1000,
      modified: 1000,
    };
    const taskRepo = {
      getTask: jest.fn().mockResolvedValue(null), // task doesn't exist yet
      upsertTaskFromSync: jest.fn().mockResolvedValue(syncedTask),
      syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
    };
    const realYDoc = new Y.Doc();
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest
        .fn()
        .mockReturnValue(createMockNoteDoc(makeTaskMetadata({ stateId: 'state-done' }))),
      getDocument: jest.fn().mockReturnValue(realYDoc),
      getLoadedNotes: jest.fn().mockReturnValue([]),
      syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
      checkCRDTLogExists: jest.fn().mockResolvedValue(false),
    };
    const notificationRuleRepo = {
      listByProject: jest.fn().mockResolvedValue([
        {
          id: 'rule-new-live',
          projectId: 'project-1',
          name: 'Created in Done',
          fromFilterJson: null,
          toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
          notifyOnCatchup: false,
          enabled: true,
          createdAt: 0,
          updatedAt: 0,
        },
      ]),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue(null),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      getLinksToNote: jest.fn().mockResolvedValue([]),
      getNotes: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue(taskRepo),
      getNotificationRuleRepository: jest.fn().mockReturnValue(notificationRuleRepo),
    };

    const context = {
      sdId: 'test-sd',
      sdPath: '/test/sd',
      crdtManager: crdtManager as never,
      database: database as never,

      eventBus: eventBus as any,
    };

    const callbacks = createActivitySyncCallbacks(context);
    await callbacks.reloadItem!('task', 'task-new-live-1', 'test-sd', false);

    const matchedEmits = emitMock.mock.calls.filter(
      (args: [{ type: string }]) => args[0].type === 'task.notification_matched'
    );
    expect(matchedEmits.length).toBe(1);
    expect(matchedEmits[0][0]).toMatchObject({
      type: 'task.notification_matched',
      source: 'sync',
      payload: expect.objectContaining({ ruleId: 'rule-new-live', origin: 'sync' }),
    });
  });

  it('passes origin=catchup to the evaluator for a brand-new task created during a catchup replay', async () => {
    const emitMock = jest.fn();
    const eventBus = { emit: emitMock };

    const syncedTask = {
      id: 'task-new-catchup-1',
      title: 'Synced Task',
      projectId: 'project-1',
      folderId: 'folder-1',
      sdId: 'test-sd',
      deleted: false,
      stateId: 'state-done',
      typeId: null,
      typeIds: [],
      priority: 3,
      hasUncompletedBlockers: false,
      blockerCount: 0,
      isTerminal: false,
      parentTaskId: null,
      childCount: 0,
      hasGrandchildren: false,
      hasGreatGrandchildren: false,
      created: 1000,
      modified: 1000,
    };
    const taskRepo = {
      getTask: jest.fn().mockResolvedValue(null), // task doesn't exist yet
      upsertTaskFromSync: jest.fn().mockResolvedValue(syncedTask),
      syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
    };
    const realYDoc = new Y.Doc();
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest
        .fn()
        .mockReturnValue(createMockNoteDoc(makeTaskMetadata({ stateId: 'state-done' }))),
      getDocument: jest.fn().mockReturnValue(realYDoc),
      getLoadedNotes: jest.fn().mockReturnValue([]),
      syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
      checkCRDTLogExists: jest.fn().mockResolvedValue(false),
    };
    const notificationRuleRepo = {
      listByProject: jest.fn().mockResolvedValue([
        {
          id: 'rule-new-catchup-off',
          projectId: 'project-1',
          name: 'Created in Done (no catchup)',
          fromFilterJson: null,
          toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
          notifyOnCatchup: false,
          enabled: true,
          createdAt: 0,
          updatedAt: 0,
        },
        {
          id: 'rule-new-catchup-on',
          projectId: 'project-1',
          name: 'Created in Done (with catchup)',
          fromFilterJson: null,
          toFilterJson: JSON.stringify({ stateIds: ['state-done'] }),
          notifyOnCatchup: true,
          enabled: true,
          createdAt: 0,
          updatedAt: 0,
        },
      ]),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue(null),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      getLinksToNote: jest.fn().mockResolvedValue([]),
      getNotes: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue(taskRepo),
      getNotificationRuleRepository: jest.fn().mockReturnValue(notificationRuleRepo),
    };

    const context = {
      sdId: 'test-sd',
      sdPath: '/test/sd',
      crdtManager: crdtManager as never,
      database: database as never,

      eventBus: eventBus as any,
    };

    const callbacks = createActivitySyncCallbacks(context);
    // isInitialSync=true simulates a bulk catch-up replay encountering a task for the
    // first time (e.g. after reconnecting to a peer that created it while offline).
    await callbacks.reloadItem!('task', 'task-new-catchup-1', 'test-sd', true);

    const matchedEmits = emitMock.mock.calls.filter(
      (args: [{ type: string }]) => args[0].type === 'task.notification_matched'
    );
    // Only the notifyOnCatchup=true rule should fire during a catchup replay.
    expect(matchedEmits.length).toBe(1);
    expect(matchedEmits[0][0]).toMatchObject({
      type: 'task.notification_matched',
      source: 'sync',
      payload: expect.objectContaining({ ruleId: 'rule-new-catchup-on', origin: 'catchup' }),
    });
  });
});

describe('createActivitySyncCallbacks - embedding indexing on remote changes', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function createMockNoteDoc(overrides: Record<string, unknown> = {}) {
    return {
      getMetadata: jest.fn().mockReturnValue({
        isTask: false,
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        title: null,
        ...overrides,
      }),
      hasMetadata: jest.fn().mockReturnValue(true),
      getRelationships: jest.fn().mockReturnValue({ blockers: [], discoveredFrom: [] }),
      getCommentThreads: jest.fn().mockReturnValue([]),
    };
  }

  function createRealYDoc() {
    // Use a real Y.Doc so Y.encodeStateAsUpdate works in the existing-note path
    return new Y.Doc();
  }

  function createContextWithEmbeddingIndexer(
    semanticEnabled: string = 'true',
    overrides: Partial<ActivityCallbackContext> = {}
  ) {
    const mockEmbeddingIndexer = {
      indexNote: jest.fn().mockResolvedValue(undefined),
      deleteEmbeddings: jest.fn().mockResolvedValue(undefined),
    };

    const realYDoc = createRealYDoc();
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn().mockReturnValue(createMockNoteDoc()),
      getDocument: jest.fn().mockReturnValue(realYDoc),
      getLoadedNotes: jest.fn().mockReturnValue([]),
      syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
      checkCRDTLogExists: jest.fn().mockResolvedValue(false),
    };

    const database = {
      getNote: jest.fn().mockResolvedValue(null), // null = new note
      upsertNote: jest.fn().mockResolvedValue(undefined),
      getLinksToNote: jest.fn().mockResolvedValue([]),
      getNotes: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
        upsertTaskFromSync: jest.fn().mockResolvedValue({ id: 'test-task' }),
        syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
      }),
      getState: jest.fn().mockImplementation((key: string) => {
        if (key === 'semanticSearchEnabled') return Promise.resolve(semanticEnabled);
        return Promise.resolve(null);
      }),
    };

    const context: ActivityCallbackContext = {
      sdId: 'test-sd',
      sdPath: '/test/sd/path',
      crdtManager: crdtManager as any,
      database: database as any,
      embeddingIndexer: mockEmbeddingIndexer as any,
      ...overrides,
    };

    return { context, mockEmbeddingIndexer, crdtManager, database };
  }

  it('triggers debounced indexing after a new note is synced from remote', async () => {
    const { context, mockEmbeddingIndexer } = createContextWithEmbeddingIndexer('true');
    const callbacks = createActivitySyncCallbacks(context);

    await callbacks.reloadNote('note-1', 'test-sd');

    // indexNote should NOT be called yet (debounce pending)
    expect(mockEmbeddingIndexer.indexNote).not.toHaveBeenCalled();

    // Advance time past the 10s debounce
    await jest.runAllTimersAsync();

    expect(mockEmbeddingIndexer.indexNote).toHaveBeenCalledWith(
      'note-1',
      expect.any(String),
      expect.any(String)
    );
  });

  it('triggers debounced indexing after an existing note is updated from remote', async () => {
    const { context, mockEmbeddingIndexer, database } = createContextWithEmbeddingIndexer('true');

    // Make getNote return an existing note (update path)
    database.getNote.mockResolvedValue({
      id: 'note-2',
      sdId: 'test-sd',
      title: 'Existing',
      folderId: 'folder-1',
      created: 1000,
      modified: 2000,
      deleted: false,
      pinned: false,
      contentText: 'old content',
    });

    const callbacks = createActivitySyncCallbacks(context);
    await callbacks.reloadNote('note-2', 'test-sd');

    expect(mockEmbeddingIndexer.indexNote).not.toHaveBeenCalled();

    await jest.runAllTimersAsync();

    expect(mockEmbeddingIndexer.indexNote).toHaveBeenCalledWith(
      'note-2',
      expect.any(String),
      expect.any(String)
    );
  });

  it('debounce resets — multiple rapid reloads result in a single indexNote call', async () => {
    const { context, mockEmbeddingIndexer } = createContextWithEmbeddingIndexer('true');
    const callbacks = createActivitySyncCallbacks(context);

    await callbacks.reloadNote('note-3', 'test-sd');
    await callbacks.reloadNote('note-3', 'test-sd');
    await callbacks.reloadNote('note-3', 'test-sd');

    await jest.runAllTimersAsync();

    expect(mockEmbeddingIndexer.indexNote).toHaveBeenCalledTimes(1);
  });

  it('skips indexing when SemanticSearchEnabled is false', async () => {
    const { context, mockEmbeddingIndexer } = createContextWithEmbeddingIndexer('false');
    const callbacks = createActivitySyncCallbacks(context);

    await callbacks.reloadNote('note-4', 'test-sd');

    await jest.runAllTimersAsync();

    expect(mockEmbeddingIndexer.indexNote).not.toHaveBeenCalled();
  });

  it('skips indexing when no embeddingIndexer is provided', async () => {
    const { context } = createContextWithEmbeddingIndexer('true');
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { embeddingIndexer: _removed, ...contextWithoutIndexer } = context;
    const callbacks = createActivitySyncCallbacks(contextWithoutIndexer as ActivityCallbackContext);

    await callbacks.reloadNote('note-5', 'test-sd');

    await jest.runAllTimersAsync();
    // No error, no indexing — test passes if no throw occurs
  });
});

describe('createActivitySyncCallbacks - rich comment sync to SQL cache', () => {
  function setup(threads: Record<string, unknown>[]) {
    const noteDoc = {
      getMetadata: jest.fn().mockReturnValue({
        isTask: false,
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        title: null,
      }),
      hasMetadata: jest.fn().mockReturnValue(true),
      getRelationships: jest.fn().mockReturnValue({ blockers: [], discoveredFrom: [] }),
      getCommentThreads: jest.fn().mockReturnValue(threads),
    };
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn().mockReturnValue(noteDoc),
      getDocument: jest.fn().mockReturnValue(new Y.Doc()),
      getLoadedNotes: jest.fn().mockReturnValue([]),
      syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
      checkCRDTLogExists: jest.fn().mockResolvedValue(false),
    };
    const database = {
      getNote: jest.fn().mockResolvedValue({
        id: 'note-1',
        sdId: 'test-sd',
        title: 'Existing',
        folderId: 'folder-1',
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        contentText: 'old content',
      }),
      upsertNote: jest.fn().mockResolvedValue(undefined),
      upsertCommentThread: jest.fn().mockResolvedValue(undefined),
      getLinksToNote: jest.fn().mockResolvedValue([]),
      getNotes: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
        upsertTaskFromSync: jest.fn().mockResolvedValue({ id: 'test-task' }),
        syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
      }),
      getState: jest.fn().mockResolvedValue(null),
    };
    const context: ActivityCallbackContext = {
      sdId: 'test-sd',
      sdPath: '/test/sd/path',
      crdtManager: crdtManager as any,
      database: database as any,
    };
    return { database, callbacks: createActivitySyncCallbacks(context) };
  }

  const baseThread = {
    id: 'thread-1',
    noteId: 'note-1',
    anchorStart: new Uint8Array([1]),
    anchorEnd: new Uint8Array([2]),
    originalText: 'sel',
    authorId: 'a',
    authorName: 'A',
    authorHandle: '@a',
    content: '',
    created: 1,
    modified: 1,
    resolved: false,
  };

  it('carries contentJson of a remote thread into the cache', async () => {
    const contentJson = '{"type":"doc","content":[]}';
    const { database, callbacks } = setup([{ ...baseThread, contentJson }]);
    await callbacks.reloadNote('note-1', 'test-sd');
    expect(database.upsertCommentThread).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'thread-1', contentJson })
    );
  });

  it('caches null contentJson for a legacy remote thread', async () => {
    const { database, callbacks } = setup([{ ...baseThread, content: 'plain' }]);
    await callbacks.reloadNote('note-1', 'test-sd');
    expect(database.upsertCommentThread).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'thread-1', content: 'plain', contentJson: null })
    );
  });
});
