/**
 * Task Repository Tests
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import { TaskRepository, type TaskCache } from '../task-repository';
import type { EntityId, CreateTaskInput, TaskPriority } from '@notecove/shared';
import { __resetMock as resetUuidMock } from '../../../__mocks__/uuid';

describe('TaskRepository', () => {
  let db: SqliteDatabase;
  let dbPath: string;
  let repository: TaskRepository;

  // Test data IDs
  const testSdId = 'sd-test-001' as EntityId;
  const testProjectId = 'project-test-001' as EntityId;
  const testFolderId = 'folder-test-001' as EntityId;

  // State IDs (created during setup)
  let triageStateId: string;
  let inProgressStateId: string;
  let doneStateId: string;

  // Type IDs
  let bugTypeId: string;
  let featureTypeId: string;

  beforeEach(async () => {
    // Reset EntityId mock counter
    resetUuidMock();

    // Create temporary database for each test
    dbPath = join(tmpdir(), `test-task-repo-${Date.now()}-${Math.random()}.db`);
    const adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    repository = new TaskRepository(adapter);

    // Setup test data: storage directory
    await adapter.exec(
      'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [testSdId, 'Test SD', '/test/path', testSdId, Date.now(), 1]
    );

    // Setup test data: folder
    await db.upsertFolder({
      id: testFolderId,
      name: 'Test Folder',
      parentId: null,
      sdId: testSdId,
      order: 0,
      deleted: false,
    });

    // Setup test data: project
    await adapter.exec(
      `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      [testProjectId, 'Test Project', 'test', testSdId, testFolderId, Date.now(), Date.now()]
    );

    // Setup test data: states
    triageStateId = 'state-triage';
    inProgressStateId = 'state-in-progress';
    doneStateId = 'state-done';

    await adapter.exec(
      `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [triageStateId, testProjectId, 'Triage', '#808080', 0, 0]
    );
    await adapter.exec(
      `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [inProgressStateId, testProjectId, 'In Progress', '#0000FF', 0, 1]
    );
    await adapter.exec(
      `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [doneStateId, testProjectId, 'Done', '#00FF00', 1, 2]
    );

    // Setup test data: types
    bugTypeId = 'type-bug';
    featureTypeId = 'type-feature';

    await adapter.exec(
      `INSERT INTO project_types (id, project_id, name, icon, sort_order)
       VALUES (?, ?, ?, ?, ?)`,
      [bugTypeId, testProjectId, 'Bug', '🐛', 0]
    );
    await adapter.exec(
      `INSERT INTO project_types (id, project_id, name, icon, sort_order)
       VALUES (?, ?, ?, ?, ?)`,
      [featureTypeId, testProjectId, 'Feature', '✨', 1]
    );
  });

  afterEach(async () => {
    await db.close();
    try {
      await rm(dbPath);
    } catch {
      // Ignore cleanup errors
    }
  });

  const createTestTaskInput = (overrides: Partial<CreateTaskInput> = {}): CreateTaskInput => ({
    title: 'Test Task',
    projectId: testProjectId,
    sdId: testSdId,
    ...overrides,
  });

  describe('createTask', () => {
    it('should create a task with minimal input', async () => {
      const task = await repository.createTask(createTestTaskInput());

      expect(task).toBeDefined();
      expect(task.id).toBeDefined();
      expect(task.title).toBe('Test Task');
      expect(task.projectId).toBe(testProjectId);
      expect(task.stateId).toBe(triageStateId); // First non-terminal state
      expect(task.stateName).toBe('Triage');
      expect(task.priority).toBe(3); // Default priority
      expect(task.deleted).toBe(false);
      expect(task.folderId).toBe(testFolderId); // Project default folder
    });

    it('should create a task with all fields', async () => {
      const task = await repository.createTask(
        createTestTaskInput({
          title: 'Full Task',
          stateId: inProgressStateId,
          priority: 5 as TaskPriority,
          typeId: bugTypeId,
          folderId: testFolderId,
          content: 'Task description content',
        })
      );

      expect(task.title).toBe('Full Task');
      expect(task.stateId).toBe(inProgressStateId);
      expect(task.stateName).toBe('In Progress');
      expect(task.priority).toBe(5);
      expect(task.typeId).toBe(bugTypeId);
      expect(task.typeNames).toEqual(['Bug']);
      expect(task.folderId).toBe(testFolderId);
    });

    it('should create a task with multiple types (typeIds)', async () => {
      const task = await repository.createTask(
        createTestTaskInput({
          title: 'Multi-type Task',
          typeIds: [bugTypeId, featureTypeId],
        })
      );

      expect(task.typeIds).toEqual([bugTypeId, featureTypeId]);
      // typeNames resolves all type names
      expect(task.typeNames).toEqual(['Bug', 'Feature']);
    });

    it('should store typeIds independently of typeId', async () => {
      const taskSingle = await repository.createTask(
        createTestTaskInput({ title: 'Single type', typeId: bugTypeId })
      );
      const taskMulti = await repository.createTask(
        createTestTaskInput({ title: 'Multi type', typeIds: [bugTypeId, featureTypeId] })
      );

      expect(taskSingle.typeIds).toEqual([bugTypeId]);
      expect(taskMulti.typeIds).toEqual([bugTypeId, featureTypeId]);
    });

    it('should throw error for non-existent type in typeIds', async () => {
      await expect(
        repository.createTask(
          createTestTaskInput({
            typeIds: [bugTypeId, 'non-existent-type'],
          })
        )
      ).rejects.toThrow('Type not found');
    });

    it('should throw error for non-existent project', async () => {
      await expect(
        repository.createTask(
          createTestTaskInput({
            projectId: 'non-existent-project' as EntityId,
          })
        )
      ).rejects.toThrow('Project not found');
    });

    it('should throw error for deleted project', async () => {
      // Mark project as deleted

      const adapter = db['adapter'] as BetterSqliteAdapter;
      await adapter.exec('UPDATE projects SET deleted = 1 WHERE id = ?', [testProjectId]);

      await expect(repository.createTask(createTestTaskInput())).rejects.toThrow(
        'Cannot create task in deleted project'
      );
    });

    it('should throw error for non-existent state', async () => {
      await expect(
        repository.createTask(
          createTestTaskInput({
            stateId: 'non-existent-state',
          })
        )
      ).rejects.toThrow('State not found');
    });

    it('should throw error for non-existent type', async () => {
      await expect(
        repository.createTask(
          createTestTaskInput({
            typeId: 'non-existent-type',
          })
        )
      ).rejects.toThrow('Type not found');
    });

    it('should create a child task', async () => {
      const parent = await repository.createTask(createTestTaskInput({ title: 'Parent Task' }));
      const child = await repository.createTask(
        createTestTaskInput({
          title: 'Child Task',
          parentTaskId: parent.id,
        })
      );

      expect(child.parentTaskId).toBe(parent.id);
    });

    it('should throw error for parent task in different project', async () => {
      // Create another project
      const otherProjectId = 'project-other' as EntityId;

      const adapter = db['adapter'] as BetterSqliteAdapter;
      await adapter.exec(
        `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
        [otherProjectId, 'Other Project', 'other', testSdId, testFolderId, Date.now(), Date.now()]
      );
      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        ['state-other-triage', otherProjectId, 'Triage', '#808080', 0, 0]
      );

      const parent = await repository.createTask(
        createTestTaskInput({ title: 'Parent in test project' })
      );

      await expect(
        repository.createTask({
          title: 'Child in other project',
          projectId: otherProjectId,
          sdId: testSdId,
          parentTaskId: parent.id,
        })
      ).rejects.toThrow('Parent task must be in the same project');
    });
  });

  describe('getTask', () => {
    it('should get a task by ID', async () => {
      const created = await repository.createTask(createTestTaskInput());
      const retrieved = await repository.getTask(created.id);

      expect(retrieved).toBeDefined();
      expect(retrieved!.id).toBe(created.id);
      expect(retrieved!.title).toBe('Test Task');
    });

    it('should return null for non-existent task', async () => {
      const retrieved = await repository.getTask('non-existent-id' as EntityId);
      expect(retrieved).toBeNull();
    });

    it('should include computed fields', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const retrieved = await repository.getTask(task.id);

      expect(retrieved).toBeDefined();
      expect(retrieved!.stateName).toBe('Triage');
      expect(retrieved!.stateColor).toBe('#808080');
      expect(retrieved!.isTerminal).toBe(false);
      expect(retrieved!.childCount).toBe(0);
      expect(retrieved!.hasUncompletedBlockers).toBe(false);
      expect(retrieved!.projectSlugPrefix).toBe('test');
    });

    it('should include contentText', async () => {
      const task = await repository.createTask(
        createTestTaskInput({ content: 'Some plain text task content' })
      );
      const retrieved = await repository.getTask(task.id);

      expect(retrieved).toBeDefined();
      expect(retrieved!.contentText).toBe('Some plain text task content');
    });
  });

  describe('updateTask', () => {
    it('should update task title', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const updated = await repository.updateTask(task.id, { title: 'Updated Title' });

      expect(updated.title).toBe('Updated Title');
    });

    it('should update task state', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const updated = await repository.updateTask(task.id, { stateId: inProgressStateId });

      expect(updated.stateId).toBe(inProgressStateId);
      expect(updated.stateName).toBe('In Progress');
    });

    it('should update task priority', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const updated = await repository.updateTask(task.id, { priority: 5 as TaskPriority });

      expect(updated.priority).toBe(5);
    });

    it('should update task type', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const updated = await repository.updateTask(task.id, { typeId: bugTypeId });

      expect(updated.typeId).toBe(bugTypeId);
      expect(updated.typeNames).toEqual(['Bug']);
    });

    it('should clear task type', async () => {
      const task = await repository.createTask(createTestTaskInput({ typeId: bugTypeId }));
      const updated = await repository.updateTask(task.id, { typeId: null });

      expect(updated.typeId).toBeNull();
      expect(updated.typeNames).toEqual([]);
    });

    it('should update task folder', async () => {
      // Create another folder
      const otherFolderId = 'folder-other' as EntityId;
      await db.upsertFolder({
        id: otherFolderId,
        name: 'Other Folder',
        parentId: null,
        sdId: testSdId,
        order: 1,
        deleted: false,
      });

      const task = await repository.createTask(createTestTaskInput());
      const updated = await repository.updateTask(task.id, { folderId: otherFolderId });

      expect(updated.folderId).toBe(otherFolderId);
    });

    it('should update task parent', async () => {
      const parent = await repository.createTask(createTestTaskInput({ title: 'Parent' }));
      const task = await repository.createTask(createTestTaskInput({ title: 'Child' }));

      const updated = await repository.updateTask(task.id, { parentTaskId: parent.id });

      expect(updated.parentTaskId).toBe(parent.id);
    });

    it('should throw error for non-existent task', async () => {
      await expect(
        repository.updateTask('non-existent-id' as EntityId, { title: 'Updated' })
      ).rejects.toThrow('Task not found');
    });

    it('should throw error for non-existent state', async () => {
      const task = await repository.createTask(createTestTaskInput());
      await expect(
        repository.updateTask(task.id, { stateId: 'non-existent-state' })
      ).rejects.toThrow('State not found');
    });

    it('should throw error for circular parent reference', async () => {
      const parent = await repository.createTask(createTestTaskInput({ title: 'Parent' }));
      const child = await repository.createTask(
        createTestTaskInput({ title: 'Child', parentTaskId: parent.id })
      );

      // Try to make parent a child of its own child
      await expect(repository.updateTask(parent.id, { parentTaskId: child.id })).rejects.toThrow(
        'Cannot set parent: would create circular reference'
      );
    });

    it('should throw error for self-referential parent', async () => {
      const task = await repository.createTask(createTestTaskInput());

      await expect(repository.updateTask(task.id, { parentTaskId: task.id })).rejects.toThrow(
        'Cannot set parent: would create circular reference'
      );
    });
  });

  describe('deleteTask', () => {
    it('should soft delete a task', async () => {
      const task = await repository.createTask(createTestTaskInput());
      await repository.deleteTask(task.id);

      const retrieved = await repository.getTask(task.id);
      expect(retrieved).toBeDefined();
      expect(retrieved!.deleted).toBe(true);
    });
  });

  describe('listTasks', () => {
    beforeEach(async () => {
      // Create several tasks for filtering tests
      await repository.createTask(
        createTestTaskInput({
          title: 'Task 1',
          priority: 1 as TaskPriority,
          stateId: triageStateId,
        })
      );
      await repository.createTask(
        createTestTaskInput({
          title: 'Task 2',
          priority: 3 as TaskPriority,
          stateId: inProgressStateId,
          typeId: bugTypeId,
        })
      );
      await repository.createTask(
        createTestTaskInput({
          title: 'Task 3',
          priority: 5 as TaskPriority,
          stateId: doneStateId,
          typeId: featureTypeId,
        })
      );
    });

    it('should list all non-deleted tasks', async () => {
      const tasks = await repository.listTasks();
      expect(tasks).toHaveLength(3);
    });

    it('should filter by project', async () => {
      const tasks = await repository.listTasks({ projectId: testProjectId });
      expect(tasks).toHaveLength(3);

      const noTasks = await repository.listTasks({ projectId: 'other-project' as EntityId });
      expect(noTasks).toHaveLength(0);
    });

    it('should filter by state', async () => {
      const tasks = await repository.listTasks({ stateId: inProgressStateId });
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.title).toBe('Task 2');
    });

    it('should filter by multiple states', async () => {
      const tasks = await repository.listTasks({
        stateIds: [triageStateId, inProgressStateId],
      });
      expect(tasks).toHaveLength(2);
    });

    it('should filter by priority', async () => {
      const tasks = await repository.listTasks({ priority: 3 as TaskPriority });
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.title).toBe('Task 2');
    });

    it('should filter by minimum priority', async () => {
      const tasks = await repository.listTasks({ minPriority: 3 as TaskPriority });
      expect(tasks).toHaveLength(2); // Task 2 (priority 3) and Task 3 (priority 5)
    });

    it('should filter by type', async () => {
      const tasks = await repository.listTasks({ typeId: bugTypeId });
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.title).toBe('Task 2');
    });

    it('should filter by multiple types (OR logic)', async () => {
      const tasks = await repository.listTasks({ typeIds: [bugTypeId, featureTypeId] });
      expect(tasks).toHaveLength(2);
      const titles = tasks.map((t) => t.title).sort();
      expect(titles).toEqual(['Task 2', 'Task 3']);
    });

    it('should filter to only tasks matching any of the given typeIds', async () => {
      const tasks = await repository.listTasks({ typeIds: [featureTypeId] });
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.title).toBe('Task 3');
    });

    it('should return task.typeIds as array even for single-type tasks', async () => {
      const tasks = await repository.listTasks({ typeId: bugTypeId });
      expect(tasks[0]!.typeIds).toEqual([bugTypeId]);
    });

    it('should return task.typeIds as empty array for untyped tasks', async () => {
      const tasks = await repository.listTasks({ stateId: triageStateId });
      expect(tasks[0]!.typeIds).toEqual([]);
    });

    it('should filter by terminal state', async () => {
      const terminalTasks = await repository.listTasks({ isTerminal: true });
      expect(terminalTasks).toHaveLength(1);
      expect(terminalTasks[0]!.title).toBe('Task 3');

      const nonTerminalTasks = await repository.listTasks({ isTerminal: false });
      expect(nonTerminalTasks).toHaveLength(2);
    });

    it('should filter by parent task', async () => {
      // Create parent and children
      const parent = await repository.createTask(createTestTaskInput({ title: 'Parent Task' }));
      await repository.createTask(
        createTestTaskInput({ title: 'Child 1', parentTaskId: parent.id })
      );
      await repository.createTask(
        createTestTaskInput({ title: 'Child 2', parentTaskId: parent.id })
      );

      // Filter children of parent
      const children = await repository.listTasks({ parentTaskId: parent.id });
      expect(children).toHaveLength(2);

      // Filter root tasks (no parent)
      const rootTasks = await repository.listTasks({ parentTaskId: null });
      expect(rootTasks).toHaveLength(4); // 3 from beforeEach + 1 parent
    });

    it('should include deleted tasks when requested', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Will be deleted' }));
      await repository.deleteTask(task.id);

      const withoutDeleted = await repository.listTasks();
      expect(withoutDeleted).toHaveLength(3);

      const withDeleted = await repository.listTasks({ deleted: true });
      expect(withDeleted).toHaveLength(1);
      expect(withDeleted[0]!.title).toBe('Will be deleted');
    });

    it('should respect limit', async () => {
      const tasks = await repository.listTasks({ limit: 2 });
      expect(tasks).toHaveLength(2);
    });

    it('should order by modified descending', async () => {
      const tasks = await repository.listTasks();
      // Most recently created should be first
      expect(tasks[0]!.title).toBe('Task 3');
      expect(tasks[2]!.title).toBe('Task 1');
    });
  });

  describe('searchTasks', () => {
    beforeEach(async () => {
      await repository.createTask(
        createTestTaskInput({
          title: 'Fix authentication bug',
          content: 'Users cannot login with email',
        })
      );
      await repository.createTask(
        createTestTaskInput({
          title: 'Add user profile page',
          content: 'Create a new page for user settings',
        })
      );
      await repository.createTask(
        createTestTaskInput({
          title: 'Update documentation',
          content: 'Add API reference docs',
        })
      );
    });

    it('should search by title', async () => {
      const tasks = await repository.searchTasks('authentication');
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.title).toBe('Fix authentication bug');
    });

    it('should search by content', async () => {
      const tasks = await repository.searchTasks('settings');
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.title).toBe('Add user profile page');
    });

    it('should search with prefix matching', async () => {
      const tasks = await repository.searchTasks('doc'); // Should match "documentation" and "docs"
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.title).toBe('Update documentation');
    });

    it('should filter search results by project', async () => {
      const tasks = await repository.searchTasks('user', { projectId: testProjectId });
      expect(tasks).toHaveLength(2); // "user" appears in auth bug (Users) and profile (user)
    });

    it('should exclude deleted tasks by default', async () => {
      const task = (await repository.searchTasks('authentication'))[0]!;
      await repository.deleteTask(task.id);

      const results = await repository.searchTasks('authentication');
      expect(results).toHaveLength(0);
    });

    it('should search by full task slug (project-id format)', async () => {
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Slug search test task' })
      );
      const slug = repository.formatSlug(task);

      // Search with full slug format: "test-{uniquePrefix}"
      const results = await repository.searchTasks(`test-${slug.uniquePrefix}`);
      expect(results.length).toBeGreaterThanOrEqual(1);
      expect(results.some((t) => t.id === task.id)).toBe(true);
    });

    it('should search by partial slug prefix', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Partial slug test' }));
      const slug = repository.formatSlug(task);

      // Search with just first 2 chars of the ID portion
      const partialPrefix = slug.uniquePrefix.substring(0, 2);
      const results = await repository.searchTasks(`test-${partialPrefix}`);
      expect(results.length).toBeGreaterThanOrEqual(1);
      expect(results.some((t) => t.id === task.id)).toBe(true);
    });

    it('should search by raw base64url ID without project prefix', async () => {
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Raw ID search test' })
      );
      const slug = repository.formatSlug(task);

      // Search with just the ID portion (containing uppercase chars)
      const results = await repository.searchTasks(slug.uniquePrefix);
      expect(results.length).toBeGreaterThanOrEqual(1);
      expect(results.some((t) => t.id === task.id)).toBe(true);
    });

    it('should filter slug search by project prefix', async () => {
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Project filter test' })
      );
      const slug = repository.formatSlug(task);

      // Search with wrong project prefix should not find the task
      const wrongProjectResults = await repository.searchTasks(`wrongproject-${slug.uniquePrefix}`);
      expect(wrongProjectResults.some((t) => t.id === task.id)).toBe(false);

      // Search with correct project prefix should find the task
      const correctResults = await repository.searchTasks(`test-${slug.uniquePrefix}`);
      expect(correctResults.some((t) => t.id === task.id)).toBe(true);
    });

    it('should handle FTS5 special characters in search query', async () => {
      // Create a task to ensure we have something to search
      await repository.createTask(
        createTestTaskInput({
          title: 'Test task for special chars',
          content: 'Testing special character handling',
        })
      );

      // These queries contain FTS5 special characters that would cause syntax errors
      // if not properly escaped: backtick, caret, asterisk, parentheses
      const specialQueries = [
        'test`query',
        'test^query',
        'test(query)',
        'test*query',
        '50,000',
        "it's",
        'test@email.com',
        'C++',
        ',',
      ];

      for (const query of specialQueries) {
        // Should not throw an error
        await expect(repository.searchTasks(query)).resolves.toBeDefined();
      }
    });
  });

  describe('getTaskBySlug', () => {
    it('should resolve exact slug match', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const slug = repository.formatSlug(task);

      const result = await repository.getTaskBySlug('test', slug.uniquePrefix);

      expect(result.type).toBe('exact');
      expect(result.matches).toHaveLength(1);
      expect(result.matches[0]!.taskId).toBe(task.id);
    });

    it('should return not_found for non-existent project', async () => {
      const result = await repository.getTaskBySlug('nonexistent', 'abc');
      expect(result.type).toBe('not_found');
      expect(result.matches).toHaveLength(0);
    });

    it('should return not_found for non-matching prefix', async () => {
      await repository.createTask(createTestTaskInput());
      const result = await repository.getTaskBySlug('test', 'zzzzzzz');
      expect(result.type).toBe('not_found');
    });

    it('should return ambiguous for multiple matches', async () => {
      // Create many tasks to increase chance of ambiguous prefix
      const tasks: TaskCache[] = [];
      for (let i = 0; i < 100; i++) {
        tasks.push(await repository.createTask(createTestTaskInput({ title: `Task ${i}` })));
      }

      // Find first char of any task's encoded ID
      const firstTask = tasks[0]!;
      const slug = repository.formatSlug(firstTask);
      const firstChar = slug.uniquePrefix.charAt(0);

      // Search with just the first character - likely to match multiple
      const result = await repository.getTaskBySlug('test', firstChar);

      // With 100 tasks and single char prefix, we expect multiple matches
      expect(result.matches.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('getChildTasks and getParentTask', () => {
    let parentTask: TaskCache;
    let childTask1: TaskCache;

    beforeEach(async () => {
      parentTask = await repository.createTask(createTestTaskInput({ title: 'Parent' }));
      childTask1 = await repository.createTask(
        createTestTaskInput({ title: 'Child 1', parentTaskId: parentTask.id })
      );
      // Create second child for proper child count testing
      await repository.createTask(
        createTestTaskInput({ title: 'Child 2', parentTaskId: parentTask.id })
      );
    });

    it('should get child tasks', async () => {
      const children = await repository.getChildTasks(parentTask.id);
      expect(children).toHaveLength(2);
      expect(children.map((c) => c.title).sort()).toEqual(['Child 1', 'Child 2']);
    });

    it('should return empty array for task with no children', async () => {
      const children = await repository.getChildTasks(childTask1.id);
      expect(children).toHaveLength(0);
    });

    it('should get parent task', async () => {
      const parent = await repository.getParentTask(childTask1.id);
      expect(parent).toBeDefined();
      expect(parent!.id).toBe(parentTask.id);
    });

    it('should return null for task with no parent', async () => {
      const parent = await repository.getParentTask(parentTask.id);
      expect(parent).toBeNull();
    });

    it('should update childCount correctly', async () => {
      const parent = await repository.getTask(parentTask.id);
      expect(parent!.childCount).toBe(2);
    });
  });

  describe('searchTasksWithSnippet', () => {
    it('should include metadata (folderId, created, modified, sdId) in search results', async () => {
      const taskInput = createTestTaskInput({
        title: 'Task with metadata for search',
        content: 'This task has specific timestamps and folder',
      });

      const task = await repository.createTask(taskInput);

      // Search for the task
      const results = await repository.searchTasksWithSnippet('metadata');

      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        type: 'task',
        taskId: task.id, // Task's noteId is the same as its id
        folderId: testFolderId, // Tasks are created in the test folder
        sdId: testSdId,
      });
      // Verify timestamps are not the old hardcoded 0 value
      expect(results[0]!.created).toBeGreaterThan(0);
      expect(results[0]!.modified).toBeGreaterThan(0);
    });
  });

  describe('formatSlug', () => {
    it('should format task slug correctly', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const slug = repository.formatSlug(task);

      expect(slug.short).toMatch(/^test-[a-zA-Z0-9_-]+$/);
      expect(slug.uniquePrefix).toBeDefined();
      expect(slug.uniquePrefix.length).toBeGreaterThanOrEqual(3); // Minimum 3 chars
      expect(slug.rest).toBeDefined();
      expect(slug.full).toMatch(/^test-[a-zA-Z0-9_-]+:[a-zA-Z0-9_-]*$/);
    });
  });

  describe('moveTaskToProject', () => {
    // Second project setup
    const targetProjectId = 'project-target-001' as EntityId;
    const targetFolderId = 'folder-target-001' as EntityId;
    let targetTriageId: string;
    let targetDoingId: string;
    let targetDoneId: string;
    let targetBugTypeId: string;

    beforeEach(async () => {
      // Create target folder
      await db.upsertFolder({
        id: targetFolderId,
        name: 'Target Folder',
        parentId: null,
        sdId: testSdId,
        order: 1,
        deleted: false,
      });

      // Create target project
      const adapter = (repository as unknown as { adapter: BetterSqliteAdapter }).adapter;
      await adapter.exec(
        `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
        [targetProjectId, 'Target Project', 'tgt', testSdId, targetFolderId, Date.now(), Date.now()]
      );

      // Create states for target project (same names as source for mapping tests)
      targetTriageId = 'tgt-state-triage';
      targetDoingId = 'tgt-state-doing';
      targetDoneId = 'tgt-state-done';

      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [targetTriageId, targetProjectId, 'Triage', '#808080', 0, 0]
      );
      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [targetDoingId, targetProjectId, 'Doing', '#0000FF', 0, 1]
      );
      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [targetDoneId, targetProjectId, 'Done', '#00FF00', 1, 2]
      );

      // Create a type for target project
      targetBugTypeId = 'tgt-type-bug';
      await adapter.exec(
        `INSERT INTO project_types (id, project_id, name, icon, sort_order)
         VALUES (?, ?, ?, ?, ?)`,
        [targetBugTypeId, targetProjectId, 'Bug', '🐛', 0]
      );
    });

    it('should move task to a different project with state mapped by name', async () => {
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Task to move', stateId: doneStateId })
      );

      const { task: result } = await repository.moveTaskToProject(task.id, targetProjectId);

      expect(result.projectId).toBe(targetProjectId);
      // "Done" exists in both projects, should be mapped by name
      expect(result.stateId).toBe(targetDoneId);
      expect(result.stateName).toBe('Done');
    });

    it('should use first non-terminal state when no name match found', async () => {
      // Put task in "In Progress" state (no match in target project)
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Task IP', stateId: inProgressStateId })
      );

      const { task: result } = await repository.moveTaskToProject(task.id, targetProjectId);

      expect(result.projectId).toBe(targetProjectId);
      // "In Progress" doesn't exist in target, should fall back to first non-terminal
      expect(result.stateId).toBe(targetTriageId);
    });

    it('should map type by name when match exists', async () => {
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Bug task', typeId: bugTypeId })
      );

      const { task: result } = await repository.moveTaskToProject(task.id, targetProjectId);

      expect(result.projectId).toBe(targetProjectId);
      // "Bug" exists in both projects
      expect(result.typeId).toBe(targetBugTypeId);
      expect(result.typeNames).toEqual(['Bug']);
    });

    it('should clear type when no name match found', async () => {
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Feature task', typeId: featureTypeId })
      );

      const { task: result } = await repository.moveTaskToProject(task.id, targetProjectId);

      expect(result.projectId).toBe(targetProjectId);
      // "Feature" doesn't exist in target
      expect(result.typeId).toBeNull();
    });

    it('should clear parentTaskId when parent is in original project', async () => {
      const parent = await repository.createTask(createTestTaskInput({ title: 'Parent task' }));
      const child = await repository.createTask(
        createTestTaskInput({ title: 'Child task', parentTaskId: parent.id })
      );

      expect(child.parentTaskId).toBe(parent.id);

      const { task: result } = await repository.moveTaskToProject(child.id, targetProjectId);

      expect(result.projectId).toBe(targetProjectId);
      expect(result.parentTaskId).toBeNull();
    });

    it('should use provided stateId override', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Override test' }));

      const { task: result } = await repository.moveTaskToProject(task.id, targetProjectId, {
        stateId: targetDoingId,
      });

      expect(result.projectId).toBe(targetProjectId);
      expect(result.stateId).toBe(targetDoingId);
    });

    it('should use provided typeId override', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Type override' }));

      const { task: result } = await repository.moveTaskToProject(task.id, targetProjectId, {
        typeId: targetBugTypeId,
      });

      expect(result.projectId).toBe(targetProjectId);
      expect(result.typeId).toBe(targetBugTypeId);
    });

    it('should assign target project default folder when task has no folder', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Folder test' }));
      // Strip the folder to simulate a task with no folder assigned
      const adapter = (repository as unknown as { adapter: BetterSqliteAdapter }).adapter;
      await adapter.exec('UPDATE notes SET folder_id = NULL WHERE id = ?', [task.id]);

      const { task: result } = await repository.moveTaskToProject(task.id, targetProjectId);

      expect(result.folderId).toBe(targetFolderId);
    });

    it('should preserve existing folder when task already has one', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Task with folder' }));
      // Task gets testFolderId from source project default
      expect(task.folderId).toBe(testFolderId);

      const { task: result } = await repository.moveTaskToProject(task.id, targetProjectId);

      expect(result.projectId).toBe(targetProjectId);
      // Should keep testFolderId, not move to targetFolderId
      expect(result.folderId).toBe(testFolderId);
    });

    it('should clear position and list_position when moving', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Position test' }));

      const { task: result } = await repository.moveTaskToProject(task.id, targetProjectId);

      expect(result.position).toBeNull();
      expect(result.listPosition).toBeNull();
    });

    it('should throw if task not found', async () => {
      await expect(
        repository.moveTaskToProject('nonexistent-id' as EntityId, targetProjectId)
      ).rejects.toThrow('Task not found');
    });

    it('should throw if target project not found', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Bad project' }));

      await expect(
        repository.moveTaskToProject(task.id, 'nonexistent-project' as EntityId)
      ).rejects.toThrow('Target project not found');
    });

    it('should not move subtasks (they stay in original project)', async () => {
      const parent = await repository.createTask(createTestTaskInput({ title: 'Parent to move' }));
      const child = await repository.createTask(
        createTestTaskInput({ title: 'Child stays', parentTaskId: parent.id })
      );

      const { affectedChildIds } = await repository.moveTaskToProject(parent.id, targetProjectId);

      // Should report affected child IDs
      expect(affectedChildIds).toContain(child.id);

      // Child should still be in original project
      const childAfter = await repository.getTask(child.id);
      expect(childAfter?.projectId).toBe(testProjectId);
      // Child's parentTaskId should be cleared since parent moved away
      expect(childAfter?.parentTaskId).toBeNull();
    });

    it('should preserve parentTaskId when preserveParent=true', async () => {
      const parent = await repository.createTask(createTestTaskInput({ title: 'Parent' }));
      const child = await repository.createTask(
        createTestTaskInput({ title: 'Child to move', parentTaskId: parent.id })
      );

      const { task: result } = await repository.moveTaskToProject(
        child.id,
        targetProjectId,
        {},
        {
          preserveParent: true,
        }
      );

      expect(result.projectId).toBe(targetProjectId);
      expect(result.parentTaskId).toBe(parent.id);
    });

    it('should not clear children parentTaskId when preserveParent=true', async () => {
      const parent = await repository.createTask(createTestTaskInput({ title: 'Parent to move' }));
      const child = await repository.createTask(
        createTestTaskInput({ title: 'Child stays', parentTaskId: parent.id })
      );

      const { affectedChildIds } = await repository.moveTaskToProject(
        parent.id,
        targetProjectId,
        {},
        { preserveParent: true }
      );

      expect(affectedChildIds).toHaveLength(0);

      const childAfter = await repository.getTask(child.id);
      expect(childAfter?.parentTaskId).toBe(parent.id);
    });

    it('should preserve folder when preserveFolder=true', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Folder preserve' }));
      const originalFolderId = task.folderId;

      const { task: result } = await repository.moveTaskToProject(
        task.id,
        targetProjectId,
        {},
        { preserveFolder: true }
      );

      expect(result.projectId).toBe(targetProjectId);
      expect(result.folderId).toBe(originalFolderId);
    });

    it('should assign target project default folder when task has no folder (default behavior)', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Folder move' }));
      // Strip the folder to simulate a task with no folder assigned
      const adapter = (repository as unknown as { adapter: BetterSqliteAdapter }).adapter;
      await adapter.exec('UPDATE notes SET folder_id = NULL WHERE id = ?', [task.id]);

      const { task: result } = await repository.moveTaskToProject(task.id, targetProjectId);

      expect(result.folderId).toBe(targetFolderId);
    });

    it('should move to default folder when preserveFolder=false even if task already has a folder', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Force move' }));
      expect(task.folderId).toBe(testFolderId);

      const { task: result } = await repository.moveTaskToProject(
        task.id,
        targetProjectId,
        {},
        { preserveFolder: false }
      );

      expect(result.projectId).toBe(targetProjectId);
      // preserveFolder: false explicitly overrides — moves to target project default
      expect(result.folderId).toBe(targetFolderId);
    });
  });

  describe('updateTask modified date', () => {
    it('should update notes.modified when stateId changes', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const originalModified = task.modified;
      await new Promise((resolve) => setTimeout(resolve, 2));

      const updated = await repository.updateTask(task.id, { stateId: inProgressStateId });

      expect(updated.modified).toBeGreaterThan(originalModified);
    });

    it('should update notes.modified when priority changes', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const originalModified = task.modified;
      await new Promise((resolve) => setTimeout(resolve, 2));

      const updated = await repository.updateTask(task.id, { priority: 1 as TaskPriority });

      expect(updated.modified).toBeGreaterThan(originalModified);
    });

    it('should update notes.modified when typeId changes', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const originalModified = task.modified;
      await new Promise((resolve) => setTimeout(resolve, 2));

      const updated = await repository.updateTask(task.id, { typeId: bugTypeId });

      expect(updated.modified).toBeGreaterThan(originalModified);
    });

    it('should update notes.modified when parentTaskId changes', async () => {
      const parent = await repository.createTask(createTestTaskInput({ title: 'Parent' }));
      const child = await repository.createTask(createTestTaskInput({ title: 'Child' }));
      const originalModified = child.modified;
      await new Promise((resolve) => setTimeout(resolve, 2));

      const updated = await repository.updateTask(child.id, { parentTaskId: parent.id });

      expect(updated.modified).toBeGreaterThan(originalModified);
    });

    it('should NOT update notes.modified when only position changes', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const originalModified = task.modified;
      await new Promise((resolve) => setTimeout(resolve, 2));

      const updated = await repository.updateTask(task.id, { position: 'a0' });

      expect(updated.modified).toBe(originalModified);
    });
  });

  describe('getReadyTasks', () => {
    it('should return tasks sorted by priority ascending (P1 first, P5 last)', async () => {
      // Create tasks with different priorities in non-sequential order
      await repository.createTask(
        createTestTaskInput({
          title: 'Medium',
          priority: 3 as TaskPriority,
          stateId: inProgressStateId,
        })
      );
      await repository.createTask(
        createTestTaskInput({
          title: 'Lowest',
          priority: 5 as TaskPriority,
          stateId: inProgressStateId,
        })
      );
      await repository.createTask(
        createTestTaskInput({
          title: 'Highest',
          priority: 1 as TaskPriority,
          stateId: inProgressStateId,
        })
      );

      const tasks = await repository.getReadyTasks({ projectId: testProjectId });
      expect(tasks).toHaveLength(3);
      // P1 (highest urgency) must come first
      expect(tasks[0]!.priority).toBe(1);
      expect(tasks[1]!.priority).toBe(3);
      expect(tasks[2]!.priority).toBe(5);
    });
  });

  describe('commentCount', () => {
    it('should return 0 when task has no comment threads', async () => {
      const task = await repository.createTask(createTestTaskInput());
      const retrieved = await repository.getTask(task.id);

      expect(retrieved).toBeDefined();
      expect(retrieved!.commentCount).toBe(0);
    });

    it('should count comment threads on a task', async () => {
      const task = await repository.createTask(createTestTaskInput());

      // Insert two comment threads for this task
      const adapter = (
        repository as unknown as { adapter: import('../adapter').BetterSqliteAdapter }
      ).adapter;
      await adapter.exec(
        `INSERT INTO comment_threads (id, note_id, anchor_start, anchor_end, original_text, author_id, author_name, author_handle, content, created, modified, resolved)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        [
          'thread-1',
          task.id,
          Buffer.from(''),
          Buffer.from(''),
          '',
          'user-1',
          'User One',
          '@user1',
          'First comment',
          Date.now(),
          Date.now(),
        ]
      );
      await adapter.exec(
        `INSERT INTO comment_threads (id, note_id, anchor_start, anchor_end, original_text, author_id, author_name, author_handle, content, created, modified, resolved)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        [
          'thread-2',
          task.id,
          Buffer.from(''),
          Buffer.from(''),
          '',
          'user-1',
          'User One',
          '@user1',
          'Second comment',
          Date.now(),
          Date.now(),
        ]
      );

      const retrieved = await repository.getTask(task.id);
      expect(retrieved!.commentCount).toBe(2);
    });

    it('should not count comment threads from other tasks', async () => {
      const task1 = await repository.createTask(createTestTaskInput({ title: 'Task 1' }));
      const task2 = await repository.createTask(createTestTaskInput({ title: 'Task 2' }));

      const adapter = (
        repository as unknown as { adapter: import('../adapter').BetterSqliteAdapter }
      ).adapter;
      await adapter.exec(
        `INSERT INTO comment_threads (id, note_id, anchor_start, anchor_end, original_text, author_id, author_name, author_handle, content, created, modified, resolved)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        [
          'thread-other',
          task2.id,
          Buffer.from(''),
          Buffer.from(''),
          '',
          'user-1',
          'User One',
          '@user1',
          'Comment on task2',
          Date.now(),
          Date.now(),
        ]
      );

      const retrieved = await repository.getTask(task1.id);
      expect(retrieved!.commentCount).toBe(0);
    });
  });

  describe('upsertTaskFromSync sdId update behavior', () => {
    const sdIdA = 'sd-aaa-001' as EntityId;
    const sdIdB = 'sd-bbb-002' as EntityId;
    const syncTaskId = 'sync-task-guard-001' as EntityId;

    // Build sync input lazily so triageStateId is resolved at test runtime
    const makeSyncInput = (overrides: { sdId: EntityId; modified: number }) => ({
      id: syncTaskId,
      title: 'Sync Task',
      folderId: null as string | null,
      created: 1000,
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
      projectId: testProjectId,
      stateId: triageStateId,
      priority: null as import('@notecove/shared').TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      folderListPosition: null as string | null,
      boardPositions: null as Record<string, import('@notecove/shared').TaskBoardPosition> | null,
      ...overrides,
    });

    beforeEach(async () => {
      // Register additional SDs used in these tests
      const adapter = db.getAdapter();
      await adapter.exec(
        'INSERT OR IGNORE INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [sdIdA, 'SD A', '/path/a', sdIdA, Date.now(), 1]
      );
      await adapter.exec(
        'INSERT OR IGNORE INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [sdIdB, 'SD B', '/path/b', sdIdB, Date.now(), 1]
      );
    });

    it('updates sdId in notes table when syncing a NEW task from a different SD', async () => {
      await repository.upsertTaskFromSync(makeSyncInput({ sdId: sdIdA, modified: 1000 }));

      const task = await repository.getTask(syncTaskId);
      expect(task?.sdId).toBe(sdIdA);
    });

    it('updates sdId in notes table when syncing EXISTING task with newer modified (migration propagation)', async () => {
      // Task starts in SD-A
      await repository.upsertTaskFromSync(makeSyncInput({ sdId: sdIdA, modified: 1000 }));

      // Migration: update arrives from SD-B with newer modified
      await repository.upsertTaskFromSync(makeSyncInput({ sdId: sdIdB, modified: 2000 }));

      const task = await repository.getTask(syncTaskId);
      expect(task?.sdId).toBe(sdIdB);
    });

    it('always updates sdId — no timestamp guard (last sync wins; CRDT layer owns ordering)', async () => {
      // Task is known in SD-B with modified=2000
      await repository.upsertTaskFromSync(makeSyncInput({ sdId: sdIdB, modified: 2000 }));

      // Older sync arrives — upsertTaskFromSync writes unconditionally
      await repository.upsertTaskFromSync(makeSyncInput({ sdId: sdIdA, modified: 999 }));

      const task = await repository.getTask(syncTaskId);
      expect(task?.sdId).toBe(sdIdA);
    });

    it('always updates sdId when modified is equal — no timestamp guard', async () => {
      await repository.upsertTaskFromSync(makeSyncInput({ sdId: sdIdB, modified: 2000 }));

      await repository.upsertTaskFromSync(makeSyncInput({ sdId: sdIdA, modified: 2000 }));

      const task = await repository.getTask(syncTaskId);
      expect(task?.sdId).toBe(sdIdA);
    });
  });

  describe('upsertTaskFromSync parentTaskId FK safety', () => {
    const taskId = 'task-fk-safety-001' as EntityId;
    const missingParentId = 'parent-does-not-exist-999' as EntityId;

    const makeSyncInput = (
      overrides: Partial<Parameters<typeof repository.upsertTaskFromSync>[0]> = {}
    ) => ({
      id: taskId,
      title: 'FK Safety Task',
      sdId: testSdId,
      folderId: null as string | null,
      created: 1000,
      modified: 1000,
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
      projectId: testProjectId,
      stateId: triageStateId,
      priority: null as import('@notecove/shared').TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      folderListPosition: null as string | null,
      boardPositions: null as Record<string, import('@notecove/shared').TaskBoardPosition> | null,
      ...overrides,
    });

    it('INSERT path: stores task with NULL parent when parentTaskId does not exist in DB', async () => {
      await expect(
        repository.upsertTaskFromSync(makeSyncInput({ parentTaskId: missingParentId }))
      ).resolves.not.toThrow();

      const task = await repository.getTask(taskId);
      expect(task).not.toBeNull();
      expect(task!.parentTaskId).toBeNull();
    });

    it('UPDATE path: does not throw and keeps existing parent when new parentTaskId does not exist in DB', async () => {
      // First insert: no parent
      await repository.upsertTaskFromSync(makeSyncInput({ modified: 1000 }));
      const inserted = await repository.getTask(taskId);
      expect(inserted!.parentTaskId).toBeNull();

      // Update: incoming sync has a parent that doesn't exist in DB
      await expect(
        repository.upsertTaskFromSync(
          makeSyncInput({ modified: 2000, parentTaskId: missingParentId })
        )
      ).resolves.not.toThrow();

      const updated = await repository.getTask(taskId);
      expect(updated!.parentTaskId).toBeNull(); // keeps NULL, not the invalid parent
    });

    it('UPDATE path: sets parent correctly when parentTaskId exists in DB', async () => {
      // Create a real parent task
      const parent = await repository.createTask(createTestTaskInput({ title: 'Real Parent' }));

      // Insert task without parent
      await repository.upsertTaskFromSync(makeSyncInput({ modified: 1000 }));

      // Update with a valid parent
      await repository.upsertTaskFromSync(
        makeSyncInput({ modified: 2000, parentTaskId: parent.id })
      );

      const updated = await repository.getTask(taskId);
      expect(updated!.parentTaskId).toBe(parent.id);
    });
  });

  describe('moveTaskToProjectCrossSD', () => {
    const targetSdId = 'sd-target-cross-001' as EntityId;
    const targetProjectId = 'project-cross-target-001' as EntityId;
    const targetFolderId = 'folder-cross-target-001' as EntityId;
    const newTaskId = 'new-task-cross-001' as EntityId;
    let targetTriageId: string;
    let targetDoingId: string;
    let targetBugTypeId: string;
    let adapter: BetterSqliteAdapter;

    beforeEach(async () => {
      adapter = (repository as unknown as { adapter: BetterSqliteAdapter }).adapter;

      // Register target SD
      await adapter.exec(
        'INSERT OR IGNORE INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [targetSdId, 'Target SD', '/path/target-sd', targetSdId, Date.now(), 1]
      );

      // Create target folder in the target SD
      await db.upsertFolder({
        id: targetFolderId,
        name: 'Cross Target Folder',
        parentId: null,
        sdId: targetSdId,
        order: 2,
        deleted: false,
      });

      // Create target project in the target SD
      await adapter.exec(
        `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
        [
          targetProjectId,
          'Cross Target Project',
          'ctx',
          targetSdId,
          targetFolderId,
          Date.now(),
          Date.now(),
        ]
      );

      // States for target project (same names as source for mapping)
      targetTriageId = 'ctx-state-triage';
      targetDoingId = 'ctx-state-doing';
      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [targetTriageId, targetProjectId, 'Triage', '#808080', 0, 0]
      );
      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [targetDoingId, targetProjectId, 'Doing', '#0000FF', 0, 1]
      );

      // Type for target project
      targetBugTypeId = 'ctx-type-bug';
      await adapter.exec(
        `INSERT INTO project_types (id, project_id, name, icon, sort_order)
         VALUES (?, ?, ?, ?, ?)`,
        [targetBugTypeId, targetProjectId, 'Bug', '🐛', 0]
      );
    });

    it('creates new task Y with the specified new ID in the target SD', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Cross SD Task' }));

      const result = await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      expect(result.id).toBe(newTaskId);
      expect(result.sdId).toBe(targetSdId);
    });

    it('new task Y is in the target project', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Cross SD Task' }));

      const result = await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      expect(result.projectId).toBe(targetProjectId);
    });

    it('maps state by name from source to target project', async () => {
      // Source task is in 'Triage' state — target project has 'Triage' too
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Cross SD State Map', stateId: triageStateId })
      );

      const result = await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      expect(result.stateId).toBe(targetTriageId);
    });

    it('falls back to first non-terminal state when no name match', async () => {
      // Source task has 'In Progress' state — target doesn't have that state name
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Cross SD Fallback', stateId: inProgressStateId })
      );

      const result = await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      // Falls back to first non-terminal (Triage, sort_order 0)
      expect(result.stateId).toBe(targetTriageId);
    });

    it('maps type by name from source to target project', async () => {
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Cross SD Type Map', typeId: bugTypeId })
      );

      const result = await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      expect(result.typeId).toBe(targetBugTypeId);
    });

    it('clears type when no matching type in target project', async () => {
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Cross SD No Type', typeId: featureTypeId })
      );

      const result = await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      expect(result.typeId).toBeNull();
    });

    it("Y uses target project's default folder", async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Cross SD Folder' }));

      const result = await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      expect(result.folderId).toBe(targetFolderId);
    });

    it('preserves original created timestamp from X in Y', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Cross SD Created' }));
      const originalCreated = task.created;

      const result = await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      expect(result.created).toBe(originalCreated);
    });

    it("Y's modified is greater than or equal to X's modified", async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Cross SD Modified' }));

      const result = await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      expect(result.modified).toBeGreaterThanOrEqual(task.modified);
    });

    it('soft-deletes X (marks deleted=true in SQL)', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Cross SD Deleted' }));

      await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      const oldTask = await repository.getTask(task.id);
      expect(oldTask?.deleted).toBe(true);
    });

    it('Y is not deleted', async () => {
      const task = await repository.createTask(
        createTestTaskInput({ title: 'Cross SD Not Deleted' })
      );

      const result = await repository.moveTaskToProjectCrossSD(task.id, newTaskId, targetProjectId);

      expect(result.deleted).toBe(false);
    });

    it('accepts state override', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Cross SD Override' }));

      const result = await repository.moveTaskToProjectCrossSD(
        task.id,
        newTaskId,
        targetProjectId,
        {
          stateId: targetDoingId,
        }
      );

      expect(result.stateId).toBe(targetDoingId);
    });

    it('throws if source task not found', async () => {
      await expect(
        repository.moveTaskToProjectCrossSD(
          'nonexistent-id' as EntityId,
          newTaskId,
          targetProjectId
        )
      ).rejects.toThrow();
    });

    it('throws if target project not found', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Cross SD Error' }));

      await expect(
        repository.moveTaskToProjectCrossSD(task.id, newTaskId, 'nonexistent-project' as EntityId)
      ).rejects.toThrow();
    });
  });

  describe('upsertTaskFromSync deletion propagation despite timestamp guard', () => {
    const taskId = crypto.randomUUID() as EntityId;

    const makeDeletionSyncInput = (
      overrides: Partial<Parameters<typeof repository.upsertTaskFromSync>[0]> = {}
    ) => ({
      id: taskId,
      title: 'Concurrent Task',
      sdId: testSdId,
      folderId: null as string | null,
      created: 1000,
      modified: 1000,
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
      projectId: testProjectId,
      stateId: triageStateId,
      priority: null as import('@notecove/shared').TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      folderListPosition: null as string | null,
      boardPositions: null as Record<string, import('@notecove/shared').TaskBoardPosition> | null,
      ...overrides,
    });

    it('propagates deleted=true even when input.modified equals existingTask.modified', async () => {
      await repository.upsertTaskFromSync(
        makeDeletionSyncInput({ modified: 1000, deleted: false })
      );
      await repository.upsertTaskFromSync(makeDeletionSyncInput({ modified: 1000, deleted: true }));

      const task = await repository.getTask(taskId);
      expect(task?.deleted).toBe(true);
    });

    it('propagates deleted=true from a merged CRDT state — no timestamp guard', async () => {
      // Instance A updated title at T2; Instance B deleted at T1.
      // After CRDT merge, Yjs LWW on `modified` picks T2 (higher value), title is 'Updated Title'.
      // The fully-merged CRDT state is: deleted=true, title='Updated Title', modified=2000.
      // upsertTaskFromSync is called once with the merged result — no guard needed.
      await repository.upsertTaskFromSync(
        makeDeletionSyncInput({ modified: 2000, deleted: true, title: 'Updated Title' })
      );

      const task = await repository.getTask(taskId);
      expect(task?.deleted).toBe(true);
      expect(task?.title).toBe('Updated Title');
      expect(task?.modified).toBe(2000);
    });

    it('does not resurrect a deleted task when input.deleted=false arrives later', async () => {
      await repository.upsertTaskFromSync(makeDeletionSyncInput({ modified: 1000, deleted: true }));
      await repository.upsertTaskFromSync(
        makeDeletionSyncInput({ modified: 2000, deleted: false })
      );

      const task = await repository.getTask(taskId);
      expect(task?.deleted).toBe(true);
    });
  });

  describe('getTaskIdsForProject', () => {
    it('should only return IDs for non-deleted tasks', async () => {
      // Create two tasks
      const activeTask = await repository.createTask(createTestTaskInput({ title: 'Active Task' }));
      const deletedTask = await repository.createTask(
        createTestTaskInput({ title: 'Deleted Task' })
      );

      // Soft-delete one of them
      await repository.deleteTask(deletedTask.id);

      // getTaskIdsForProject should only return the active task
      const ids = await repository.getTaskIdsForProject(testProjectId);

      expect(ids).toContain(activeTask.id);
      expect(ids).not.toContain(deletedTask.id);
    });

    it('should return an empty array when all tasks are deleted', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'To Delete' }));
      await repository.deleteTask(task.id);

      const ids = await repository.getTaskIdsForProject(testProjectId);
      expect(ids).toHaveLength(0);
    });
  });

  describe('getRecentTasks', () => {
    const NOW = 1_700_000_000_000;
    const DAY_MS = 24 * 60 * 60 * 1000;

    it('returns tasks modified within the given days window', async () => {
      const hotTask = await repository.createTask(createTestTaskInput({ title: 'Hot Task' }));
      const coldTask = await repository.createTask(createTestTaskInput({ title: 'Cold Task' }));

      // Manually set modified timestamps via adapter
      const adapter = (
        repository as unknown as {
          adapter: { exec: (sql: string, params: unknown[]) => Promise<void> };
        }
      ).adapter;
      await adapter.exec('UPDATE notes SET modified = ? WHERE id = ?', [
        NOW - 2 * DAY_MS,
        hotTask.id,
      ]);
      await adapter.exec('UPDATE notes SET modified = ? WHERE id = ?', [
        NOW - 40 * DAY_MS,
        coldTask.id,
      ]);
      await adapter.exec('UPDATE tasks SET modified = ? WHERE note_id = ?', [
        NOW - 2 * DAY_MS,
        hotTask.id,
      ]);
      await adapter.exec('UPDATE tasks SET modified = ? WHERE note_id = ?', [
        NOW - 40 * DAY_MS,
        coldTask.id,
      ]);

      const tasks = await repository.getRecentTasks({ days: 7, limit: 50, now: NOW });
      const ids = tasks.map((t) => t.id);
      expect(ids).toContain(hotTask.id);
      expect(ids).not.toContain(coldTask.id);
    });

    it('excludes deleted tasks', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Recent Task' }));
      await repository.deleteTask(task.id);

      const adapter = (
        repository as unknown as {
          adapter: { exec: (sql: string, params: unknown[]) => Promise<void> };
        }
      ).adapter;
      await adapter.exec('UPDATE notes SET modified = ? WHERE id = ?', [NOW - 1 * DAY_MS, task.id]);
      await adapter.exec('UPDATE tasks SET modified = ? WHERE note_id = ?', [
        NOW - 1 * DAY_MS,
        task.id,
      ]);

      const tasks = await repository.getRecentTasks({ days: 7, limit: 50, now: NOW });
      expect(tasks.map((t) => t.id)).not.toContain(task.id);
    });

    it('respects the limit parameter', async () => {
      await repository.createTask(createTestTaskInput({ title: 'Task A' }));
      await repository.createTask(createTestTaskInput({ title: 'Task B' }));
      await repository.createTask(createTestTaskInput({ title: 'Task C' }));

      const adapter = (
        repository as unknown as {
          adapter: { exec: (sql: string, params: unknown[]) => Promise<void> };
        }
      ).adapter;
      await adapter.exec('UPDATE notes SET modified = ?', [NOW - 1 * DAY_MS]);
      await adapter.exec('UPDATE tasks SET modified = ?', [NOW - 1 * DAY_MS]);

      const tasks = await repository.getRecentTasks({ days: 7, limit: 2, now: NOW });
      expect(tasks.length).toBeLessThanOrEqual(2);
    });

    it('returns empty array when no tasks are recent', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Old Task' }));
      const adapter = (
        repository as unknown as {
          adapter: { exec: (sql: string, params: unknown[]) => Promise<void> };
        }
      ).adapter;
      await adapter.exec('UPDATE notes SET modified = ? WHERE id = ?', [
        NOW - 40 * DAY_MS,
        task.id,
      ]);
      await adapter.exec('UPDATE tasks SET modified = ? WHERE note_id = ?', [
        NOW - 40 * DAY_MS,
        task.id,
      ]);

      const tasks = await repository.getRecentTasks({ days: 7, limit: 50, now: NOW });
      expect(tasks.map((t) => t.id)).not.toContain(task.id);
    });

    it('uses 7-day default when days is not specified', async () => {
      const tasks = await repository.getRecentTasks({ limit: 50, now: NOW });
      expect(Array.isArray(tasks)).toBe(true);
    });
  });

  describe('getColdTasks', () => {
    const NOW = 1_700_000_000_000;
    const DAY_MS = 24 * 60 * 60 * 1000;

    it('returns tasks not modified within the coldDays window', async () => {
      const hotTask = await repository.createTask(createTestTaskInput({ title: 'Hot Task' }));
      const coldTask = await repository.createTask(createTestTaskInput({ title: 'Cold Task' }));

      const adapter = (
        repository as unknown as {
          adapter: { exec: (sql: string, params: unknown[]) => Promise<void> };
        }
      ).adapter;
      await adapter.exec('UPDATE notes SET modified = ? WHERE id = ?', [
        NOW - 3 * DAY_MS,
        hotTask.id,
      ]);
      await adapter.exec('UPDATE notes SET modified = ? WHERE id = ?', [
        NOW - 40 * DAY_MS,
        coldTask.id,
      ]);
      await adapter.exec('UPDATE tasks SET modified = ? WHERE note_id = ?', [
        NOW - 3 * DAY_MS,
        hotTask.id,
      ]);
      await adapter.exec('UPDATE tasks SET modified = ? WHERE note_id = ?', [
        NOW - 40 * DAY_MS,
        coldTask.id,
      ]);

      const tasks = await repository.getColdTasks({ coldDays: 30, limit: 50, now: NOW });
      const ids = tasks.map((t) => t.id);
      expect(ids).toContain(coldTask.id);
      expect(ids).not.toContain(hotTask.id);
    });

    it('excludes deleted tasks', async () => {
      const task = await repository.createTask(createTestTaskInput({ title: 'Cold Deleted Task' }));
      await repository.deleteTask(task.id);

      const adapter = (
        repository as unknown as {
          adapter: { exec: (sql: string, params: unknown[]) => Promise<void> };
        }
      ).adapter;
      await adapter.exec('UPDATE notes SET modified = ? WHERE id = ?', [
        NOW - 40 * DAY_MS,
        task.id,
      ]);
      await adapter.exec('UPDATE tasks SET modified = ? WHERE note_id = ?', [
        NOW - 40 * DAY_MS,
        task.id,
      ]);

      const tasks = await repository.getColdTasks({ coldDays: 30, limit: 50, now: NOW });
      expect(tasks.map((t) => t.id)).not.toContain(task.id);
    });

    it('respects the limit parameter', async () => {
      const t1 = await repository.createTask(createTestTaskInput({ title: 'Cold A' }));
      const t2 = await repository.createTask(createTestTaskInput({ title: 'Cold B' }));
      const t3 = await repository.createTask(createTestTaskInput({ title: 'Cold C' }));

      const adapter = (
        repository as unknown as {
          adapter: { exec: (sql: string, params: unknown[]) => Promise<void> };
        }
      ).adapter;
      for (const id of [t1.id, t2.id, t3.id]) {
        await adapter.exec('UPDATE notes SET modified = ? WHERE id = ?', [NOW - 40 * DAY_MS, id]);
        await adapter.exec('UPDATE tasks SET modified = ? WHERE note_id = ?', [
          NOW - 40 * DAY_MS,
          id,
        ]);
      }

      const tasks = await repository.getColdTasks({ coldDays: 30, limit: 2, now: NOW });
      expect(tasks.length).toBeLessThanOrEqual(2);
    });

    it('uses 30-day default when coldDays is not specified', async () => {
      const tasks = await repository.getColdTasks({ limit: 50, now: NOW });
      expect(Array.isArray(tasks)).toBe(true);
    });
  });
});
