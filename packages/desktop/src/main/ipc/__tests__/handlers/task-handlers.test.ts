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
});
