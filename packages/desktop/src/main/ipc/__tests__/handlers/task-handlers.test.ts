/**
 * Task Handlers Tests (Phase 5)
 *
 * Tests for task storage separation:
 * - Task creation uses task storage paths
 * - Task updates work with task storage
 * - Task deletion works correctly
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  invokeHandler,
  createMockNoteDoc,
  type AllMocks,
} from './test-utils';
import type { CreateTaskInput, UpdateTaskInput } from '@notecove/shared';
import {
  collectCrdtLinkItems,
  rewriteTaskLinksInCrdts,
  permanentlyDeleteTask,
} from '../../handlers/task-handlers';

// Mock electron with handler registry
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
  },
  app: {
    getPath: jest.fn((name: string) => {
      if (name === 'userData') {
        return '/mock/user/data';
      }
      return `/mock/${name}`;
    }),
  },
}));

// Mock crypto and uuid
jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn((): string => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));

jest.mock('uuid', () => ({
  v4: jest.fn((): string => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

// Import handlers to register them
import { IPCHandlers } from '../../handlers';

describe('Task Handlers (Phase 5)', () => {
  let mocks: AllMocks;
  let realMocks: ReturnType<typeof castMocksToReal>;
  let handlers: IPCHandlers;

  beforeEach(() => {
    jest.clearAllMocks();
    clearHandlerRegistry();
    resetUuidCounter();
    mocks = createAllMocks();
    realMocks = castMocksToReal(mocks);

    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('Phase 5.1: Task creation uses task storage', () => {
    it('should create task and load through CRDT manager (which routes to task storage)', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const projectId = 'test-project';
      const folderId = 'test-folder';

      const input: CreateTaskInput = {
        sdId,
        projectId,
        folderId,
        stateId: 'backlog',
        title: 'Test Task',
      };

      const mockTask = {
        id: 'task-123',
        sdId,
        projectId,
        folderId,
        stateId: 'backlog',
        title: 'Test Task',
        created: Date.now(),
        modified: Date.now(),
        priority: 'medium' as const,
        deleted: false,
        typeId: null,
        color: null,
        parentTaskId: null,
        slug: '1',
        slugPrefix: 'TEST',
        contentPreview: '',
        contentText: '',
        hasUncompletedBlockers: false,
      };

      const mockPrepared = {
        id: 'task-123',
        sdId,
        folderId,
        stateId: 'backlog',
        priority: 3,
        title: 'Test Task',
        projectId,
        typeId: null,
        parentTaskId: null,
        assigneeId: null,
        content: undefined,
        contentPreview: '',
        contentText: '',
        listPosition: 'a0',
        created: mockTask.created,
        modified: mockTask.modified,
      };

      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.initializeNote = jest.fn();

      mocks.database.getTaskRepository.mockReturnValue({
        prepareTaskCreation: jest.fn().mockResolvedValue(mockPrepared),
        insertPreparedTask: jest.fn().mockResolvedValue(mockTask),
        getTask: jest.fn().mockResolvedValue(mockTask),
        listTasks: jest.fn().mockResolvedValue([]),
      } as any);

      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      mocks.crdtManager.loadNote.mockResolvedValue({} as any);
      mocks.crdtManager.unloadNote.mockResolvedValue(undefined);

      const result = await invokeHandler('task:create', mockEvent, input);

      // Verify task was created
      expect(result).toEqual(mockTask);

      // Verify CRDT manager was called with task ID and isTask flag
      // The isTask=true flag ensures correct storage path (tasks/)
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith('task-123', sdId, true);

      // Verify note doc was initialized with task properties
      expect(mockNoteDoc.initializeNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'task-123',
          sdId,
          folderId,
          projectId,
          stateId: 'backlog',
          isTask: true,
        })
      );

      // Verify note was unloaded after initialization
      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith('task-123');
    });
  });

  describe('Phase 5.2: Task updates work correctly', () => {
    it('should update task properties', async () => {
      const mockEvent = {} as any;
      const taskId = 'task-123';

      const updates: UpdateTaskInput = {
        title: 'Updated Task Title',
        stateId: 'in-progress',
      };

      const updatedTask = {
        id: taskId,
        sdId: 'test-sd',
        projectId: 'test-project',
        folderId: 'test-folder',
        stateId: 'in-progress',
        title: 'Updated Task Title',
        created: Date.now(),
        modified: Date.now(),
        priority: 'medium' as const,
        deleted: false,
        typeId: null,
        color: null,
        parentTaskId: null,
        slug: '1',
        slugPrefix: 'TEST',
        contentPreview: '',
        contentText: '',
        hasUncompletedBlockers: false,
      };

      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(updatedTask),
        updateTask: jest.fn().mockResolvedValue(updatedTask),
        getBlockedByTasks: jest.fn().mockResolvedValue([]),
        listTasks: jest.fn().mockResolvedValue([]),
      } as any);

      const result = (await invokeHandler('task:update', mockEvent, taskId, updates)) as any;

      // Verify task was updated
      expect(result).toEqual(updatedTask);
      expect(result.title).toBe('Updated Task Title');
      expect(result.stateId).toBe('in-progress');
    });

    it('should write through to CRDT for cross-instance sync', async () => {
      const mockEvent = {} as any;
      const taskId = 'task-456';

      const updates: UpdateTaskInput = {
        title: 'Synced Title',
        stateId: 'done',
        priority: 3 as any,
      };

      const updatedTask = {
        id: taskId,
        sdId: 'test-sd',
        projectId: 'test-project',
        folderId: null,
        stateId: 'done',
        title: 'Synced Title',
        created: Date.now(),
        modified: Date.now(),
        priority: 3 as any,
        deleted: false,
        typeId: null,
        color: null,
        parentTaskId: null,
        slug: '2',
        slugPrefix: 'TEST',
        contentPreview: '',
        contentText: '',
        hasUncompletedBlockers: false,
      };

      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(updatedTask),
        updateTask: jest.fn().mockResolvedValue(updatedTask),
        getBlockedByTasks: jest.fn().mockResolvedValue([]),
        listTasks: jest.fn().mockResolvedValue([]),
      } as any);

      await invokeHandler('task:update', mockEvent, taskId, updates);

      // Verify CRDT was loaded for the task
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(taskId, 'test-sd', true);

      // Verify metadata was written to CRDT
      const noteDoc = mocks.crdtManager.getNoteDoc();
      expect(noteDoc.updateMetadata).toHaveBeenCalledWith(
        expect.objectContaining({
          modified: expect.any(Number),
          stateId: 'done',
          priority: 3,
          title: 'Synced Title',
        })
      );

      // Verify CRDT was unloaded after update
      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith(taskId);
    });
  });

  describe('Phase 5.3: Task deletion works correctly', () => {
    it('should delete task', async () => {
      const mockEvent = {} as any;
      const taskId = 'task-123';

      const mockTask = {
        id: taskId,
        sdId: 'test-sd',
        projectId: 'test-project',
        folderId: 'test-folder',
        stateId: 'backlog',
        title: 'Test Task',
        created: Date.now(),
        modified: Date.now(),
        priority: 'medium' as const,
        deleted: false,
        typeId: null,
        color: null,
        parentTaskId: null,
        slug: '1',
        slugPrefix: 'TEST',
        contentPreview: '',
        contentText: '',
        hasUncompletedBlockers: false,
      };

      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(mockTask),
        deleteTask: jest.fn().mockResolvedValue(undefined),
        listTasks: jest.fn().mockResolvedValue([]),
      } as any);

      await invokeHandler('task:delete', mockEvent, taskId);

      // Verify task was deleted
      const taskRepo = mocks.database.getTaskRepository();
      expect(taskRepo.deleteTask).toHaveBeenCalledWith(taskId);
    });

    it('should write deletion to CRDT for cross-instance sync', async () => {
      const mockEvent = {} as any;
      const taskId = 'task-789';

      const mockTask = {
        id: taskId,
        sdId: 'test-sd',
        projectId: 'test-project',
        folderId: null,
        stateId: 'backlog',
        title: 'Task To Delete',
        created: Date.now(),
        modified: Date.now(),
        priority: 'medium' as const,
        deleted: false,
        typeId: null,
        color: null,
        parentTaskId: null,
        slug: '3',
        slugPrefix: 'TEST',
        contentPreview: '',
        contentText: '',
        hasUncompletedBlockers: false,
      };

      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(mockTask),
        deleteTask: jest.fn().mockResolvedValue(undefined),
        listTasks: jest.fn().mockResolvedValue([]),
      } as any);

      await invokeHandler('task:delete', mockEvent, taskId);

      // Verify CRDT was loaded for the task
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(taskId, 'test-sd', true);

      // Verify markDeleted was called on the CRDT document
      const noteDoc = mocks.crdtManager.getNoteDoc();
      expect(noteDoc.markDeleted).toHaveBeenCalled();

      // Verify CRDT was unloaded after deletion
      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith(taskId);

      // Verify SQL deletion also happened
      const taskRepo = mocks.database.getTaskRepository();
      expect(taskRepo.deleteTask).toHaveBeenCalledWith(taskId);
    });

    it('should throw error when deleting non-existent task', async () => {
      const mockEvent = {} as any;
      const taskId = 'non-existent-task';

      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
        deleteTask: jest.fn(),
      } as any);

      await expect(invokeHandler('task:delete', mockEvent, taskId)).rejects.toThrow(
        'Task not found'
      );

      // Verify deleteTask was not called
      const taskRepo = mocks.database.getTaskRepository();
      expect(taskRepo.deleteTask).not.toHaveBeenCalled();
    });
  });

  describe('Phase 5.4: Task content does not include title', () => {
    it('should not insert title into CRDT content on create', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const projectId = 'test-project';
      const folderId = 'test-folder';

      const input: CreateTaskInput = {
        sdId,
        projectId,
        folderId,
        stateId: 'backlog',
        title: 'Test Task Title',
        // No content provided
      };

      const mockTask = {
        id: 'task-no-title-dupe',
        sdId,
        projectId,
        folderId,
        stateId: 'backlog',
        title: 'Test Task Title',
        created: Date.now(),
        modified: Date.now(),
        priority: 'medium' as const,
        deleted: false,
        typeId: null,
        color: null,
        parentTaskId: null,
        slug: '1',
        slugPrefix: 'TEST',
        contentPreview: '',
        contentText: '',
        hasUncompletedBlockers: false,
      };

      const mockPreparedNoContent = {
        id: 'task-no-title-dupe',
        sdId,
        folderId,
        stateId: 'backlog',
        priority: 3,
        title: 'Test Task Title',
        projectId,
        typeId: null,
        parentTaskId: null,
        assigneeId: null,
        content: undefined,
        contentPreview: '',
        contentText: '',
        listPosition: 'a0',
        created: mockTask.created,
        modified: mockTask.modified,
      };

      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.initializeNote = jest.fn();

      // Track if transact was called (it shouldn't be for no content)
      const mockTransact = jest.fn();
      const mockDoc = {
        getXmlFragment: jest.fn(),
        transact: mockTransact,
      };

      mocks.database.getTaskRepository.mockReturnValue({
        prepareTaskCreation: jest.fn().mockResolvedValue(mockPreparedNoContent),
        insertPreparedTask: jest.fn().mockResolvedValue(mockTask),
        getTask: jest.fn().mockResolvedValue(mockTask),
        listTasks: jest.fn().mockResolvedValue([]),
      } as any);

      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      mocks.crdtManager.getDocument.mockReturnValue(mockDoc);
      mocks.crdtManager.loadNote.mockResolvedValue({} as any);
      mocks.crdtManager.unloadNote.mockResolvedValue(undefined);

      await invokeHandler('task:create', mockEvent, input);

      // Title should NOT be inserted into CRDT content
      // Since no content was provided, transact should not be called
      expect(mockTransact).not.toHaveBeenCalled();
    });

    it('should insert content (not title) into CRDT when content is provided', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const projectId = 'test-project';
      const folderId = 'test-folder';

      const input: CreateTaskInput = {
        sdId,
        projectId,
        folderId,
        stateId: 'backlog',
        title: 'Test Task Title',
        content: 'This is the task description',
      };

      const mockTask = {
        id: 'task-with-content',
        sdId,
        projectId,
        folderId,
        stateId: 'backlog',
        title: 'Test Task Title',
        created: Date.now(),
        modified: Date.now(),
        priority: 'medium' as const,
        deleted: false,
        typeId: null,
        color: null,
        parentTaskId: null,
        slug: '1',
        slugPrefix: 'TEST',
        contentPreview: '',
        contentText: 'This is the task description',
        hasUncompletedBlockers: false,
      };

      const mockPreparedWithContent = {
        id: 'task-with-content',
        sdId,
        folderId,
        stateId: 'backlog',
        priority: 3,
        title: 'Test Task Title',
        projectId,
        typeId: null,
        parentTaskId: null,
        assigneeId: null,
        content: 'This is the task description',
        contentPreview: 'This is the task description',
        contentText: 'This is the task description',
        listPosition: 'a0',
        created: mockTask.created,
        modified: mockTask.modified,
      };

      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.initializeNote = jest.fn();

      // Create a real Y.XmlElement to satisfy the instanceof check
      const Y = jest.requireActual('yjs');
      const realDoc = new Y.Doc();
      const realFragment = realDoc.getXmlFragment('content');
      const realParagraph = new Y.XmlElement('paragraph');
      realFragment.push([realParagraph]);

      // Track what was inserted
      const originalInsert = realParagraph.insert.bind(realParagraph);
      let insertedNodes: any[] = [];
      realParagraph.insert = jest.fn((pos: number, nodes: any[]) => {
        insertedNodes = nodes;
        return originalInsert(pos, nodes);
      }) as any;

      const mockDoc = {
        getXmlFragment: jest.fn().mockReturnValue(realFragment),
        transact: jest.fn((fn: () => void) => realDoc.transact(fn)),
      };

      mocks.database.getTaskRepository.mockReturnValue({
        prepareTaskCreation: jest.fn().mockResolvedValue(mockPreparedWithContent),
        insertPreparedTask: jest.fn().mockResolvedValue(mockTask),
        getTask: jest.fn().mockResolvedValue(mockTask),
        listTasks: jest.fn().mockResolvedValue([]),
      } as any);

      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      mocks.crdtManager.getDocument.mockReturnValue(mockDoc);
      mocks.crdtManager.loadNote.mockResolvedValue({} as any);
      mocks.crdtManager.unloadNote.mockResolvedValue(undefined);

      await invokeHandler('task:create', mockEvent, input);

      // transact should be called to add content
      expect(mockDoc.transact).toHaveBeenCalled();

      // Verify insert was called on the paragraph
      expect(realParagraph.insert).toHaveBeenCalled();

      // Verify the inserted text is the content, NOT the title
      expect(insertedNodes.length).toBe(1);
      const insertedNode = insertedNodes[0];
      expect(insertedNode.toString()).toBe('This is the task description');
      expect(insertedNode.toString()).not.toBe('Test Task Title');
    });
  });

  describe('Phase 5.5: CRDT-before-SQL ordering on task creation', () => {
    it('should initialize CRDT before inserting SQL record when creating a task', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const projectId = 'test-project';
      const folderId = 'test-folder';

      const input: CreateTaskInput = {
        sdId,
        projectId,
        folderId,
        stateId: 'backlog',
        title: 'CRDT Order Test Task',
      };

      const taskId = 'task-crdt-order-test';
      const mockPrepared = {
        id: taskId,
        sdId,
        folderId,
        stateId: 'backlog',
        priority: 3,
        title: 'CRDT Order Test Task',
        projectId,
        typeId: null,
        parentTaskId: null,
        assigneeId: null,
        content: undefined,
        contentPreview: '',
        contentText: '',
        listPosition: 'a0',
        created: Date.now(),
        modified: Date.now(),
      };

      const mockTask = {
        id: taskId,
        sdId,
        projectId,
        folderId,
        stateId: 'backlog',
        title: 'CRDT Order Test Task',
        created: mockPrepared.created,
        modified: mockPrepared.modified,
        priority: 'medium' as const,
        deleted: false,
        typeId: null,
        color: null,
        parentTaskId: null,
        slug: '1',
        slugPrefix: 'TEST',
        contentPreview: '',
        contentText: '',
        hasUncompletedBlockers: false,
      };

      const callOrder: string[] = [];

      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.initializeNote = jest.fn();

      mocks.database.getTaskRepository.mockReturnValue({
        prepareTaskCreation: jest.fn().mockImplementation(async () => {
          callOrder.push('prepareTaskCreation');
          return mockPrepared;
        }),
        insertPreparedTask: jest.fn().mockImplementation(async () => {
          callOrder.push('insertPreparedTask');
          return mockTask;
        }),
        getTask: jest.fn().mockResolvedValue(mockTask),
        listTasks: jest.fn().mockResolvedValue([]),
      } as any);

      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      mocks.crdtManager.loadNote.mockImplementation(async () => {
        callOrder.push('crdtManager.loadNote');
        return {} as any;
      });
      mocks.crdtManager.unloadNote.mockImplementation(async () => {
        callOrder.push('crdtManager.unloadNote');
      });

      const result = await invokeHandler('task:create', mockEvent, input);

      expect(result).toEqual(mockTask);

      // Verify all three phases ran
      expect(callOrder).toContain('prepareTaskCreation');
      expect(callOrder).toContain('crdtManager.loadNote');
      expect(callOrder).toContain('insertPreparedTask');

      // Core invariant: CRDT must be initialized before SQL insert
      expect(callOrder.indexOf('crdtManager.loadNote')).toBeLessThan(
        callOrder.indexOf('insertPreparedTask')
      );

      // CRDT must also be unloaded before SQL insert (persists CRDT to disk first)
      expect(callOrder.indexOf('crdtManager.unloadNote')).toBeLessThan(
        callOrder.indexOf('insertPreparedTask')
      );
    });
  });

  describe('task:resolveSlugPrefix (gh#130 ticket autolink)', () => {
    it('returns the full exact-match result from getTaskBySlug', async () => {
      const mockEvent = {} as any;
      const exactResult = {
        type: 'exact' as const,
        matches: [
          { taskId: 'task-1', title: 'Fix the thing', slug: { full: 'FOO-abc', short: 'abc' } },
        ],
      };

      mocks.database.getTaskRepository.mockReturnValue({
        getTaskBySlug: jest.fn().mockResolvedValue(exactResult),
      } as any);

      const result = await invokeHandler('task:resolveSlugPrefix', mockEvent, 'FOO', 'abc');

      expect(result).toEqual(exactResult);
    });

    it('returns the full ambiguous-match result (every candidate, not just the first)', async () => {
      const mockEvent = {} as any;
      const ambiguousResult = {
        type: 'ambiguous' as const,
        matches: [
          { taskId: 'task-1', title: 'First match', slug: { full: 'FOO-ab1', short: 'ab1' } },
          { taskId: 'task-2', title: 'Second match', slug: { full: 'FOO-ab2', short: 'ab2' } },
        ],
      };

      mocks.database.getTaskRepository.mockReturnValue({
        getTaskBySlug: jest.fn().mockResolvedValue(ambiguousResult),
      } as any);

      const result = await invokeHandler('task:resolveSlugPrefix', mockEvent, 'FOO', 'ab');

      expect(result).toEqual(ambiguousResult);
    });

    it('returns a not_found result with no matches', async () => {
      const mockEvent = {} as any;
      const notFoundResult = { type: 'not_found' as const, matches: [] };

      mocks.database.getTaskRepository.mockReturnValue({
        getTaskBySlug: jest.fn().mockResolvedValue(notFoundResult),
      } as any);

      const result = await invokeHandler('task:resolveSlugPrefix', mockEvent, 'FOO', 'zzz');

      expect(result).toEqual(notFoundResult);
    });

    it('passes the project slug prefix and partial id through unchanged', async () => {
      const mockEvent = {} as any;
      const getTaskBySlug = jest.fn().mockResolvedValue({ type: 'not_found', matches: [] });

      mocks.database.getTaskRepository.mockReturnValue({ getTaskBySlug } as any);

      await invokeHandler('task:resolveSlugPrefix', mockEvent, 'Foo', 'xyz123');

      expect(getTaskBySlug).toHaveBeenCalledWith('Foo', 'xyz123');
    });
  });
});

describe('rewriteTaskLinksInCrdts', () => {
  it('loads notes with isTask=false to use the correct notes/ storage path', async () => {
    const Y = await import('yjs');
    const doc = new Y.Doc();
    const items = [{ id: 'note-1', sdId: 'sd-1', isTask: false }];
    const mockNoteDoc = { doc, content: doc.getXmlFragment('content') };
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn().mockReturnValue(mockNoteDoc),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };
    const logger = { error: jest.fn() };

    await rewriteTaskLinksInCrdts(items, 'old-id', 'new-id', crdtManager as any, logger as any);

    expect(crdtManager.loadNote).toHaveBeenCalledWith('note-1', 'sd-1', false);
  });

  it('loads task bodies with isTask=true to use the correct tasks/ storage path', async () => {
    const Y = await import('yjs');
    const doc = new Y.Doc();
    const items = [{ id: 'task-body-1', sdId: 'sd-1', isTask: true }];
    const mockNoteDoc = { doc, content: doc.getXmlFragment('content') };
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn().mockReturnValue(mockNoteDoc),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };
    const logger = { error: jest.fn() };

    await rewriteTaskLinksInCrdts(items, 'old-id', 'new-id', crdtManager as any, logger as any);

    expect(crdtManager.loadNote).toHaveBeenCalledWith('task-body-1', 'sd-1', true);
  });

  it('rewrites [[T:oldId|title]] links in CRDT content', async () => {
    const Y = await import('yjs');
    const doc = new Y.Doc();
    const oldTaskId = '01arb3trfkh4ey5tzm2g00000a';
    const newTaskId = '01arb3trfkh4ey5tzm2g00000b';

    doc.transact(() => {
      const content = doc.getXmlFragment('content');
      const para = new Y.XmlElement('paragraph');
      const text = new Y.XmlText();
      text.insert(0, `See [[T:${oldTaskId}|My Task]] for context`);
      para.insert(0, [text]);
      content.insert(0, [para]);
    });

    const items = [{ id: 'note-1', sdId: 'sd-1', isTask: false }];
    const mockNoteDoc = { doc, content: doc.getXmlFragment('content') };
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn().mockReturnValue(mockNoteDoc),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };
    const logger = { error: jest.fn() };

    await rewriteTaskLinksInCrdts(items, oldTaskId, newTaskId, crdtManager as any, logger as any);

    const content = doc.getXmlFragment('content');
    const para = content.get(0) as InstanceType<typeof Y.XmlElement>;
    const textNode = para.get(0) as InstanceType<typeof Y.XmlText>;
    expect(textNode.toString()).toBe(`See [[T:${newTaskId}|My Task]] for context`);
  });
});

describe('collectCrdtLinkItems', () => {
  it('returns notes from note_task_links with isTask=false for actual notes', async () => {
    const adapter = {
      get: jest.fn().mockResolvedValue(null), // not a task
      all: jest.fn().mockResolvedValue([]), // no task bodies
    };
    const mockDb = {
      getNotesLinkingToTask: jest.fn().mockResolvedValue(['note-1']),
      getNote: jest
        .fn()
        .mockResolvedValue({ id: 'note-1', sdId: 'sd-1', title: 'My Note', deleted: false }),
      getAdapter: jest.fn().mockReturnValue(adapter),
    };

    const result = await collectCrdtLinkItems('task-a', mockDb as any);

    expect(result).toEqual([{ id: 'note-1', sdId: 'sd-1', isTask: false }]);
  });

  it('returns task bodies from LIKE query with isTask=true', async () => {
    const adapter = {
      get: jest.fn().mockResolvedValue(null), // unused in this path
      all: jest.fn().mockResolvedValue([{ id: 'task-body-1' }]),
    };
    const mockDb = {
      getNotesLinkingToTask: jest.fn().mockResolvedValue([]),
      getNote: jest
        .fn()
        .mockResolvedValue({ id: 'task-body-1', sdId: 'sd-2', title: 'Task B', deleted: false }),
      getAdapter: jest.fn().mockReturnValue(adapter),
    };

    const result = await collectCrdtLinkItems('task-a', mockDb as any);

    expect(result).toEqual([{ id: 'task-body-1', sdId: 'sd-2', isTask: true }]);
    // Verify LIKE query was used to find task bodies
    expect(adapter.all).toHaveBeenCalledWith(
      expect.stringContaining('LIKE'),
      expect.arrayContaining(['%task-a%'])
    );
  });

  it('deduplicates items that appear in both note_task_links and LIKE query', async () => {
    // A task body that's also indexed in note_task_links should only appear once
    const adapter = {
      get: jest.fn().mockResolvedValue({ note_id: 'task-body-1' }), // IS a task
      all: jest.fn().mockResolvedValue([{ id: 'task-body-1' }]),
    };
    const mockDb = {
      getNotesLinkingToTask: jest.fn().mockResolvedValue(['task-body-1']),
      getNote: jest
        .fn()
        .mockResolvedValue({ id: 'task-body-1', sdId: 'sd-1', title: 'Task B', deleted: false }),
      getAdapter: jest.fn().mockReturnValue(adapter),
    };

    const result = await collectCrdtLinkItems('task-a', mockDb as any);

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({ id: 'task-body-1', sdId: 'sd-1', isTask: true });
  });
});

describe('permanentlyDeleteTask page width cleanup', () => {
  it('removes the per-task page width row (wide page mode)', async () => {
    const deleteState = jest.fn().mockResolvedValue(undefined);
    const ctx = {
      crdtManager: {
        getVectorClock: jest.fn().mockReturnValue({}),
        unloadNote: jest.fn().mockResolvedValue(undefined),
      },
      database: {
        getTaskRepository: () => ({
          getTask: jest.fn().mockResolvedValue({ id: 'task-9', sdId: 'sd-1', deleted: true }),
          hardDeleteTask: jest.fn().mockResolvedValue(undefined),
        }),
        getStorageDir: jest.fn().mockResolvedValue(null),
        deleteState,
      },
      getDeletionLogger: undefined,
      broadcastToAll: jest.fn(),
    };

    await permanentlyDeleteTask(ctx as never, 'task-9' as never);

    expect(deleteState).toHaveBeenCalledWith('pageWidth:task-9');
  });

  it("never decrements another consumer's real note-doc ref-count (gh#131 code review Finding - Concurrency, applied project-wide)", async () => {
    // Same regression as permanentlyDeleteChannel's fix: permanentlyDeleteTask
    // never calls loadNote() of its own, so it must not call unloadNote()
    // either - doing so would steal a ref-count decrement from whichever
    // other consumer (e.g. an open editor window) actually loaded the note,
    // potentially destroying their doc out from under them.
    let refCount = 0;
    let destroyed = false;
    const fakeCrdtManager = {
      getVectorClock: jest.fn().mockReturnValue({}),
      loadNote: jest.fn(async () => {
        refCount++;
      }),
      unloadNote: jest.fn(async () => {
        refCount--;
        if (refCount <= 0) destroyed = true;
      }),
    };
    const ctx = {
      crdtManager: fakeCrdtManager,
      database: {
        getTaskRepository: () => ({
          getTask: jest.fn().mockResolvedValue({ id: 'task-10', sdId: 'sd-1', deleted: true }),
          hardDeleteTask: jest.fn().mockResolvedValue(undefined),
        }),
        getStorageDir: jest.fn().mockResolvedValue(null),
        deleteState: jest.fn().mockResolvedValue(undefined),
      },
      getDeletionLogger: undefined,
      broadcastToAll: jest.fn(),
    };

    // Simulate another consumer (e.g. a window with the note open) already
    // holding a real reference before the permanent delete runs.
    await fakeCrdtManager.loadNote();
    expect(refCount).toBe(1);

    await permanentlyDeleteTask(ctx as never, 'task-10' as never);

    expect(refCount).toBe(1);
    expect(destroyed).toBe(false);
  });
});
