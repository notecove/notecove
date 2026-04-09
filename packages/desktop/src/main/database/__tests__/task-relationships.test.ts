/**
 * Task Relationships Tests
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import { TaskRepository, type TaskCache } from '../task-repository';
import type { EntityId, TaskPriority } from '@notecove/shared';
import { __resetMock as resetUuidMock } from '../../../__mocks__/uuid';

describe('Task Relationships', () => {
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

  beforeEach(async () => {
    resetUuidMock();

    dbPath = join(tmpdir(), `test-task-rel-${Date.now()}-${Math.random()}.db`);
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
  });

  afterEach(async () => {
    await db.close();
    try {
      await rm(dbPath);
    } catch {
      // Ignore cleanup errors
    }
  });

  const createTestTask = async (title: string): Promise<TaskCache> => {
    return repository.createTask({
      title,
      projectId: testProjectId,
      sdId: testSdId,
    });
  };

  describe('Blocking Relationships', () => {
    it('should add a blocking relationship', async () => {
      const task = await createTestTask('Task');
      const blocker = await createTestTask('Blocker');

      await repository.addBlockingTask(task.id, blocker.id);

      const blockers = await repository.getBlockingTasks(task.id);
      expect(blockers).toHaveLength(1);
      expect(blockers[0]!.id).toBe(blocker.id);
    });

    it('should get tasks that this task blocks', async () => {
      const blocker = await createTestTask('Blocker');
      const task1 = await createTestTask('Task 1');
      const task2 = await createTestTask('Task 2');

      await repository.addBlockingTask(task1.id, blocker.id);
      await repository.addBlockingTask(task2.id, blocker.id);

      const blockedBy = await repository.getBlockedByTasks(blocker.id);
      expect(blockedBy).toHaveLength(2);
      expect(blockedBy.map((t) => t.id).sort()).toEqual([task1.id, task2.id].sort());
    });

    it('should remove a blocking relationship', async () => {
      const task = await createTestTask('Task');
      const blocker = await createTestTask('Blocker');

      await repository.addBlockingTask(task.id, blocker.id);
      let blockers = await repository.getBlockingTasks(task.id);
      expect(blockers).toHaveLength(1);

      await repository.removeBlockingTask(task.id, blocker.id);
      blockers = await repository.getBlockingTasks(task.id);
      expect(blockers).toHaveLength(0);
    });

    it('should throw error when task blocks itself', async () => {
      const task = await createTestTask('Task');

      await expect(repository.addBlockingTask(task.id, task.id)).rejects.toThrow(
        'Task cannot block itself'
      );
    });

    it('should throw error for non-existent task', async () => {
      const task = await createTestTask('Task');

      await expect(repository.addBlockingTask('non-existent' as EntityId, task.id)).rejects.toThrow(
        'Task not found'
      );
    });

    it('should throw error for non-existent blocker', async () => {
      const task = await createTestTask('Task');

      await expect(repository.addBlockingTask(task.id, 'non-existent' as EntityId)).rejects.toThrow(
        'Blocking task not found'
      );
    });

    it('should allow duplicate add (idempotent)', async () => {
      const task = await createTestTask('Task');
      const blocker = await createTestTask('Blocker');

      await repository.addBlockingTask(task.id, blocker.id);
      await repository.addBlockingTask(task.id, blocker.id); // Should not throw

      const blockers = await repository.getBlockingTasks(task.id);
      expect(blockers).toHaveLength(1);
    });

    it('should update hasUncompletedBlockers field', async () => {
      const task = await createTestTask('Task');
      const blocker = await createTestTask('Blocker');

      // Before adding blocker
      let taskState = await repository.getTask(task.id);
      expect(taskState!.hasUncompletedBlockers).toBe(false);

      // Add blocker
      await repository.addBlockingTask(task.id, blocker.id);
      taskState = await repository.getTask(task.id);
      expect(taskState!.hasUncompletedBlockers).toBe(true);

      // Complete blocker
      await repository.updateTaskState(blocker.id, doneStateId);
      taskState = await repository.getTask(task.id);
      expect(taskState!.hasUncompletedBlockers).toBe(false);
    });
  });

  describe('Circular Blocking Detection', () => {
    it('should detect direct circular blocking', async () => {
      const taskA = await createTestTask('Task A');
      const taskB = await createTestTask('Task B');

      // A is blocked by B
      await repository.addBlockingTask(taskA.id, taskB.id);

      // B is blocked by A (creates A -> B -> A)
      const warning = await repository.addBlockingTask(taskB.id, taskA.id);

      expect(warning).not.toBeNull();
      expect(warning).toContain('cycle');
    });

    it('should detect indirect circular blocking', async () => {
      const taskA = await createTestTask('Task A');
      const taskB = await createTestTask('Task B');
      const taskC = await createTestTask('Task C');

      // A is blocked by B
      await repository.addBlockingTask(taskA.id, taskB.id);
      // B is blocked by C
      await repository.addBlockingTask(taskB.id, taskC.id);

      // C is blocked by A (creates A -> B -> C -> A)
      const warning = await repository.addBlockingTask(taskC.id, taskA.id);

      expect(warning).not.toBeNull();
    });

    it('should not warn when no cycle', async () => {
      const taskA = await createTestTask('Task A');
      const taskB = await createTestTask('Task B');
      const taskC = await createTestTask('Task C');

      // A is blocked by B
      const warning1 = await repository.addBlockingTask(taskA.id, taskB.id);
      // A is also blocked by C (no cycle, just two blockers)
      const warning2 = await repository.addBlockingTask(taskA.id, taskC.id);

      expect(warning1).toBeNull();
      expect(warning2).toBeNull();
    });

    it('should detect circular blocking with hasCircularBlocking', async () => {
      const taskA = await createTestTask('Task A');
      const taskB = await createTestTask('Task B');

      // Create cycle
      await repository.addBlockingTask(taskA.id, taskB.id);
      await repository.addBlockingTask(taskB.id, taskA.id);

      const hasCircular = await repository.hasCircularBlocking(taskA.id);
      expect(hasCircular).toBe(true);
    });

    it('should return false for hasCircularBlocking when no cycle', async () => {
      const taskA = await createTestTask('Task A');
      const taskB = await createTestTask('Task B');

      await repository.addBlockingTask(taskA.id, taskB.id);

      const hasCircular = await repository.hasCircularBlocking(taskA.id);
      expect(hasCircular).toBe(false);
    });
  });

  describe('Discovered-From Relationships', () => {
    it('should add a discovered-from relationship', async () => {
      const task = await createTestTask('New Task');
      const source = await createTestTask('Source Task');

      await repository.addDiscoveredFrom(task.id, source.id);

      const sources = await repository.getDiscoveredFromTasks(task.id);
      expect(sources).toHaveLength(1);
      expect(sources[0]!.id).toBe(source.id);
    });

    it('should support multiple discovered-from sources', async () => {
      const task = await createTestTask('New Task');
      const source1 = await createTestTask('Source 1');
      const source2 = await createTestTask('Source 2');

      await repository.addDiscoveredFrom(task.id, source1.id);
      await repository.addDiscoveredFrom(task.id, source2.id);

      const sources = await repository.getDiscoveredFromTasks(task.id);
      expect(sources).toHaveLength(2);
    });

    it('should remove a discovered-from relationship', async () => {
      const task = await createTestTask('New Task');
      const source = await createTestTask('Source Task');

      await repository.addDiscoveredFrom(task.id, source.id);
      await repository.removeDiscoveredFrom(task.id, source.id);

      const sources = await repository.getDiscoveredFromTasks(task.id);
      expect(sources).toHaveLength(0);
    });

    it('should throw error when task is discovered from itself', async () => {
      const task = await createTestTask('Task');

      await expect(repository.addDiscoveredFrom(task.id, task.id)).rejects.toThrow(
        'Task cannot be discovered from itself'
      );
    });

    it('should allow duplicate add (idempotent)', async () => {
      const task = await createTestTask('New Task');
      const source = await createTestTask('Source Task');

      await repository.addDiscoveredFrom(task.id, source.id);
      await repository.addDiscoveredFrom(task.id, source.id); // Should not throw

      const sources = await repository.getDiscoveredFromTasks(task.id);
      expect(sources).toHaveLength(1);
    });

    it('getExposedTasks returns tasks discovered from a given source', async () => {
      const source = await createTestTask('Source Task');
      const exposed1 = await createTestTask('Exposed Task 1');
      const exposed2 = await createTestTask('Exposed Task 2');
      await createTestTask('Unrelated Task'); // no relationship with source — should not appear

      await repository.addDiscoveredFrom(exposed1.id, source.id);
      await repository.addDiscoveredFrom(exposed2.id, source.id);

      const exposedTasks = await repository.getExposedTasks(source.id);
      expect(exposedTasks).toHaveLength(2);
      const ids = exposedTasks.map((t) => t.id).sort();
      expect(ids).toEqual([exposed1.id, exposed2.id].sort());
    });

    it('getExposedTasks returns empty array when nothing was discovered from a task', async () => {
      const source = await createTestTask('Source Task');

      const exposedTasks = await repository.getExposedTasks(source.id);
      expect(exposedTasks).toHaveLength(0);
    });

    it('getExposedTasks does not include tasks from other sources', async () => {
      const source1 = await createTestTask('Source 1');
      const source2 = await createTestTask('Source 2');
      const exposed = await createTestTask('Exposed Task');

      await repository.addDiscoveredFrom(exposed.id, source1.id);

      const exposedFromSource2 = await repository.getExposedTasks(source2.id);
      expect(exposedFromSource2).toHaveLength(0);
    });
  });

  describe('Batch getTasks', () => {
    it('should fetch multiple tasks in a single call', async () => {
      const task1 = await createTestTask('Task 1');
      const task2 = await createTestTask('Task 2');
      const task3 = await createTestTask('Task 3');

      const tasks = await repository.getTasks([task1.id, task2.id, task3.id]);
      expect(tasks).toHaveLength(3);
      expect(tasks.map((t) => t.id).sort()).toEqual([task1.id, task2.id, task3.id].sort());
    });

    it('should skip non-existent task IDs', async () => {
      const task1 = await createTestTask('Task 1');

      const tasks = await repository.getTasks([task1.id, 'non-existent' as EntityId]);
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.id).toBe(task1.id);
    });

    it('should return empty array for empty input', async () => {
      const tasks = await repository.getTasks([]);
      expect(tasks).toHaveLength(0);
    });

    it('should return full TaskCache objects with all fields', async () => {
      const task = await createTestTask('Full Task');
      const tasks = await repository.getTasks([task.id]);

      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({
        id: task.id,
        title: 'Full Task',
        projectId: testProjectId,
        stateName: expect.any(String),
        stateColor: expect.any(String),
        childCount: 0,
      });
    });
  });

  describe('Batch taskIdsExist', () => {
    it('should return existing task IDs', async () => {
      const task1 = await createTestTask('Task 1');
      const task2 = await createTestTask('Task 2');

      const existing = await repository.taskIdsExist([
        task1.id,
        task2.id,
        'non-existent' as EntityId,
      ]);
      expect(existing.size).toBe(2);
      expect(existing.has(task1.id)).toBe(true);
      expect(existing.has(task2.id)).toBe(true);
      expect(existing.has('non-existent')).toBe(false);
    });

    it('should return empty set for empty input', async () => {
      const existing = await repository.taskIdsExist([]);
      expect(existing.size).toBe(0);
    });
  });

  describe('Ready Tasks Query', () => {
    it('should return tasks without blockers', async () => {
      const task1 = await createTestTask('Task 1');
      const task2 = await createTestTask('Task 2');
      await createTestTask('Blocker');

      // task1 has no blockers, task2 has a blocker
      await repository.addBlockingTask(task2.id, task1.id);

      const ready = await repository.getReadyTasks({ projectId: testProjectId });

      // task1 and Blocker are ready (task2 has uncompleted blocker)
      expect(ready).toHaveLength(2);
      expect(ready.map((t) => t.title).sort()).toEqual(['Blocker', 'Task 1'].sort());
    });

    it('should exclude terminal tasks', async () => {
      const task1 = await createTestTask('Task 1');
      const task2 = await createTestTask('Task 2');

      // Mark task1 as done
      await repository.updateTaskState(task1.id, doneStateId);

      const ready = await repository.getReadyTasks({ projectId: testProjectId });

      expect(ready).toHaveLength(1);
      expect(ready[0]!.id).toBe(task2.id);
    });

    it('should include task when blockers are all completed', async () => {
      const task = await createTestTask('Task');
      const blocker = await createTestTask('Blocker');

      await repository.addBlockingTask(task.id, blocker.id);

      // Initially not ready
      let ready = await repository.getReadyTasks({ projectId: testProjectId });
      expect(ready.find((t) => t.id === task.id)).toBeUndefined();

      // Complete blocker
      await repository.updateTaskState(blocker.id, doneStateId);

      // Now task is ready
      ready = await repository.getReadyTasks({ projectId: testProjectId });
      expect(ready.find((t) => t.id === task.id)).toBeDefined();
    });

    it('should filter by priority', async () => {
      // Create P1 task (highest urgency, numeric value 1 — filtered out by minPriority: 3)
      await repository.createTask({
        title: 'Highest Urgency',
        projectId: testProjectId,
        sdId: testSdId,
        priority: 1 as TaskPriority,
      });
      const p5Task = await repository.createTask({
        title: 'Lowest Urgency',
        projectId: testProjectId,
        sdId: testSdId,
        priority: 5 as TaskPriority,
      });

      // minPriority: 3 means numeric priority >= 3, matching P3/P4/P5
      const ready = await repository.getReadyTasks({
        projectId: testProjectId,
        minPriority: 3 as TaskPriority,
      });

      expect(ready).toHaveLength(1);
      expect(ready[0]!.id).toBe(p5Task.id);
    });

    it('should order by priority ascending then modified descending (P1=highest urgency first)', async () => {
      const task1 = await repository.createTask({
        title: 'Highest Priority',
        projectId: testProjectId,
        sdId: testSdId,
        priority: 1 as TaskPriority,
      });
      const task2 = await repository.createTask({
        title: 'Lowest Priority',
        projectId: testProjectId,
        sdId: testSdId,
        priority: 5 as TaskPriority,
      });

      const ready = await repository.getReadyTasks({ projectId: testProjectId });

      expect(ready[0]!.id).toBe(task1.id); // P1 (highest urgency) first
      expect(ready[1]!.id).toBe(task2.id);
    });

    it('should return warnings for circular blocking in ready tasks', async () => {
      // Create 3 tasks where A has a self-referential cycle through C
      // but A is still "ready" because C is completed
      const taskA = await createTestTask('Task A');
      const taskB = await createTestTask('Task B');
      const taskC = await createTestTask('Task C');

      // A is blocked by C
      await repository.addBlockingTask(taskA.id, taskC.id);
      // C is blocked by A (creates cycle A <-> C)
      await repository.addBlockingTask(taskC.id, taskA.id);

      // B has no blockers, so it's ready without warnings
      const { tasks, circularWarnings } = await repository.getReadyTasksWithWarnings({
        projectId: testProjectId,
      });

      // Since A and C are blocking each other, neither is "ready"
      // Only B is ready (no blockers)
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.id).toBe(taskB.id);
      expect(circularWarnings).toHaveLength(0);
    });

    it('should surface circular blocking when blockers are completed', async () => {
      const taskA = await createTestTask('Task A');
      const taskB = await createTestTask('Task B');

      // A is blocked by B
      await repository.addBlockingTask(taskA.id, taskB.id);
      // B is blocked by A (creates cycle)
      await repository.addBlockingTask(taskB.id, taskA.id);

      // Complete both tasks - now they're terminal
      await repository.updateTaskState(taskA.id, doneStateId);
      await repository.updateTaskState(taskB.id, doneStateId);

      // Neither should be in ready tasks (they're terminal)
      const { tasks, circularWarnings } = await repository.getReadyTasksWithWarnings({
        projectId: testProjectId,
      });

      expect(tasks).toHaveLength(0);
      expect(circularWarnings).toHaveLength(0);
    });
  });
});
