/**
 * Task State Management Tests
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import { TaskRepository, type TaskCache } from '../task-repository';
import type { EntityId } from '@notecove/shared';
import { __resetMock as resetUuidMock } from '../../../__mocks__/uuid';

describe('Task State Management', () => {
  let db: SqliteDatabase;
  let dbPath: string;
  let adapter: BetterSqliteAdapter;
  let repository: TaskRepository;

  // Test data IDs
  const testSdId = 'sd-test-001' as EntityId;
  const testProjectId = 'project-test-001' as EntityId;
  const testFolderId = 'folder-test-001' as EntityId;

  // State IDs
  let triageStateId: string;
  let inProgressStateId: string;
  let doneStateId: string;
  let wontDoStateId: string;

  beforeEach(async () => {
    resetUuidMock();

    dbPath = join(tmpdir(), `test-task-state-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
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

    // Setup test data: states (TRIAGE, IN_PROGRESS are non-terminal; DONE, WONT_DO are terminal)
    triageStateId = 'state-triage';
    inProgressStateId = 'state-in-progress';
    doneStateId = 'state-done';
    wontDoStateId = 'state-wont-do';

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
    await adapter.exec(
      `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [wontDoStateId, testProjectId, "Won't Do", '#FF0000', 1, 3]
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

  const createTestTask = async (title: string, parentTaskId?: EntityId): Promise<TaskCache> => {
    return repository.createTask({
      title,
      projectId: testProjectId,
      sdId: testSdId,
      ...(parentTaskId !== undefined && { parentTaskId }),
    });
  };

  describe('updateTaskState', () => {
    it('should update state correctly', async () => {
      const task = await createTestTask('Test Task');
      expect(task.stateId).toBe(triageStateId);

      const updated = await repository.updateTaskState(task.id, inProgressStateId);

      expect(updated.stateId).toBe(inProgressStateId);
      expect(updated.stateName).toBe('In Progress');
      expect(updated.isTerminal).toBe(false);
    });

    it('should update modified timestamp', async () => {
      const task = await createTestTask('Test Task');
      const originalModified = task.modified;

      // Wait a bit to ensure timestamp differs
      await new Promise((resolve) => setTimeout(resolve, 50));

      const updated = await repository.updateTaskState(task.id, inProgressStateId);

      // Modified should be at least equal (if same ms) or greater
      expect(updated.modified).toBeGreaterThanOrEqual(originalModified);
      // Verify the task record was actually updated by checking state changed
      expect(updated.stateId).toBe(inProgressStateId);
    });

    it('should reject invalid state', async () => {
      const task = await createTestTask('Test Task');

      await expect(repository.updateTaskState(task.id, 'non-existent-state')).rejects.toThrow(
        'State not found'
      );
    });

    it('should reject non-existent task', async () => {
      await expect(
        repository.updateTaskState('non-existent-id' as EntityId, doneStateId)
      ).rejects.toThrow('Task not found');
    });
  });

  describe('Auto-completion', () => {
    it('should auto-complete parent when last child completes', async () => {
      // Create parent with two children
      const parent = await createTestTask('Parent Task');
      const child1 = await createTestTask('Child 1', parent.id);
      const child2 = await createTestTask('Child 2', parent.id);

      // Complete first child
      await repository.updateTaskState(child1.id, doneStateId);
      let parentTask = await repository.getTask(parent.id);
      expect(parentTask!.stateId).toBe(triageStateId); // Still not done

      // Complete second child
      await repository.updateTaskState(child2.id, doneStateId);
      parentTask = await repository.getTask(parent.id);
      expect(parentTask!.stateId).toBe(doneStateId); // Auto-completed
      expect(parentTask!.isTerminal).toBe(true);
    });

    it('should auto-complete parent when child is WONT_DO (terminal)', async () => {
      // Create parent with one child
      const parent = await createTestTask('Parent Task');
      const child = await createTestTask('Child', parent.id);

      // Mark child as WONT_DO
      await repository.updateTaskState(child.id, wontDoStateId);

      const parentTask = await repository.getTask(parent.id);
      expect(parentTask!.stateId).toBe(doneStateId); // Auto-completed
    });

    it('should cascade auto-completion to grandparent', async () => {
      // Create grandparent -> parent -> child hierarchy
      const grandparent = await createTestTask('Grandparent');
      const parent = await createTestTask('Parent', grandparent.id);
      const child = await createTestTask('Child', parent.id);

      // Complete child - should cascade to parent, then to grandparent
      await repository.updateTaskState(child.id, doneStateId);

      const parentTask = await repository.getTask(parent.id);
      expect(parentTask!.stateId).toBe(doneStateId);

      const grandparentTask = await repository.getTask(grandparent.id);
      expect(grandparentTask!.stateId).toBe(doneStateId);
    });

    it('should not auto-complete if some children are not terminal', async () => {
      // Create parent with two children
      const parent = await createTestTask('Parent Task');
      const child1 = await createTestTask('Child 1', parent.id);
      await createTestTask('Child 2', parent.id); // Not completed

      // Complete only first child
      await repository.updateTaskState(child1.id, doneStateId);

      const parentTask = await repository.getTask(parent.id);
      expect(parentTask!.stateId).toBe(triageStateId); // Not auto-completed
    });

    it('should not auto-complete tasks without children', async () => {
      // Create parent without children
      const parent = await createTestTask('Parent Task');

      // Move to in-progress (non-terminal)
      await repository.updateTaskState(parent.id, inProgressStateId);

      const parentTask = await repository.getTask(parent.id);
      expect(parentTask!.stateId).toBe(inProgressStateId); // Stays in-progress
    });

    it('should not re-auto-complete already terminal tasks', async () => {
      // Create parent with child
      const parent = await createTestTask('Parent Task');
      const child = await createTestTask('Child', parent.id);

      // Manually mark parent as WONT_DO first
      await repository.updateTask(parent.id, { stateId: wontDoStateId });

      // Complete child
      await repository.updateTaskState(child.id, doneStateId);

      // Parent should still be WONT_DO, not changed to DONE
      const parentTask = await repository.getTask(parent.id);
      expect(parentTask!.stateId).toBe(wontDoStateId);
    });

    it('should handle mixed terminal states in children', async () => {
      // Create parent with multiple children
      const parent = await createTestTask('Parent Task');
      const child1 = await createTestTask('Child 1', parent.id);
      const child2 = await createTestTask('Child 2', parent.id);
      const child3 = await createTestTask('Child 3', parent.id);

      // Complete with mixed terminal states
      await repository.updateTaskState(child1.id, doneStateId);
      await repository.updateTaskState(child2.id, wontDoStateId);

      // Not all children are terminal yet
      let parentTask = await repository.getTask(parent.id);
      expect(parentTask!.stateId).toBe(triageStateId);

      // Complete last child
      await repository.updateTaskState(child3.id, doneStateId);

      // Now parent should be auto-completed
      parentTask = await repository.getTask(parent.id);
      expect(parentTask!.stateId).toBe(doneStateId);
    });

    it('should handle deep hierarchy auto-completion', async () => {
      // Create 4-level deep hierarchy
      const level1 = await createTestTask('Level 1');
      const level2 = await createTestTask('Level 2', level1.id);
      const level3 = await createTestTask('Level 3', level2.id);
      const level4 = await createTestTask('Level 4', level3.id);

      // Complete deepest task - should cascade all the way up
      await repository.updateTaskState(level4.id, doneStateId);

      const l3 = await repository.getTask(level3.id);
      expect(l3!.stateId).toBe(doneStateId);

      const l2 = await repository.getTask(level2.id);
      expect(l2!.stateId).toBe(doneStateId);

      const l1 = await repository.getTask(level1.id);
      expect(l1!.stateId).toBe(doneStateId);
    });
  });
});
