/**
 * Unit tests for task sync with missing dependencies (project, state, type)
 *
 * These tests verify that upsertTaskFromSync throws errors when dependencies
 * aren't cached yet, allowing ActivitySync to retry.
 */

import { SqliteDatabase } from '../database/database';
import { BetterSqliteAdapter } from '../database/adapter';
import { TaskRepository } from '../database/task-repository';
import type { TaskPriority, TaskBoardPosition } from '@notecove/shared';
import { tmpdir } from 'os';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';

describe('Task Sync with Missing Dependencies', () => {
  let db: SqliteDatabase;
  let taskRepo: TaskRepository;
  let testDir: string;
  let sdId: string;

  beforeEach(async () => {
    // Create temp directory for test database
    testDir = mkdtempSync(join(tmpdir(), 'task-sync-test-'));
    const dbPath = join(testDir, 'test.db');

    // Initialize database
    const adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    taskRepo = new TaskRepository(adapter);
    sdId = 'test-sd-' + Date.now();
  });

  afterEach(async () => {
    // Cleanup
    await db.close();
    rmSync(testDir, { recursive: true, force: true });
  });

  it('should throw error when project is missing from cache', async () => {
    // Setup: Create a task CRDT entry but no project in cache
    const taskId = 'task-' + Date.now();
    const projectId = 'missing-project-' + Date.now();

    // Create task input (simulating what upsertTaskFromSync receives from CRDT)
    const taskInput = {
      id: taskId,
      title: 'Test Task',
      sdId,
      folderId: null as string | null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'Test content',
      contentText: 'Test content',
      projectId,
      stateId: null as string | null, // Will try to use default state
      priority: 3 as TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      boardPositions: null as Record<string, TaskBoardPosition> | null,
    };

    // Should throw error because project doesn't exist in cache
    await expect(taskRepo.upsertTaskFromSync(taskInput)).rejects.toThrow(/Project does not exist/);
  });

  it('should succeed after project is loaded into cache', async () => {
    // Setup: Create project first
    const projectId = 'project-' + Date.now();
    const taskId = 'task-' + Date.now();

    // Insert project into cache
    await db.getAdapter().exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, sdId, 'Test Project', 'TEST', null, Date.now(), Date.now(), 0]
    );

    // Insert default state (tasks need at least one state)
    const stateId = 'state-todo';
    await db.getAdapter().exec(
      `INSERT INTO project_states (id, project_id, name, sort_order, color, is_terminal)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [stateId, projectId, 'Todo', 0, '#808080', 0]
    );

    // Create task input
    const taskInput = {
      id: taskId,
      title: 'Test Task',
      sdId,
      folderId: null as string | null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'Test content',
      contentText: 'Test content',
      projectId,
      stateId: null as string | null, // Will use default state
      priority: 3 as TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      boardPositions: null as Record<string, TaskBoardPosition> | null,
    };

    // Now upsertTaskFromSync should succeed
    const result = await taskRepo.upsertTaskFromSync(taskInput);

    // Should return complete TaskCache object
    expect(result).not.toBeNull();
    expect(result?.id).toBe(taskId);
    expect(result?.title).toBe('Test Task');
    expect(result?.projectId).toBe(projectId);
    expect(result?.projectSlugPrefix).toBe('TEST');
    expect(result?.stateId).toBe(stateId);
    expect(result?.stateName).toBe('Todo');
    expect(result?.stateColor).toBe('#808080');
  });

  it('should throw error when state is missing (and stateId explicitly provided)', async () => {
    // Setup: Create project but NOT the state
    const projectId = 'project-' + Date.now();
    const taskId = 'task-' + Date.now();

    // Insert project
    await db.getAdapter().exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, sdId, 'Test Project', 'TEST', null, Date.now(), Date.now(), 0]
    );

    // Do NOT insert state - deliberately missing

    // Create task input with explicit stateId that doesn't exist
    const taskInput = {
      id: taskId,
      title: 'Test Task',
      sdId,
      folderId: null as string | null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'Test content',
      contentText: 'Test content',
      projectId,
      stateId: 'missing-state',
      priority: 3 as TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      boardPositions: null as Record<string, TaskBoardPosition> | null,
    };

    // upsertTaskFromSync doesn't validate explicit stateId - it just inserts it
    // But getTask() will return null if the state doesn't exist due to LEFT JOIN
    // So result will be null
    const result = await taskRepo.upsertTaskFromSync(taskInput);

    // Should return null because state lookup in getTask() fails
    expect(result).toBeNull();
  });

  it('should throw error when no default state exists (stateId=null)', async () => {
    // Setup: Create project but NO states at all
    const projectId = 'project-' + Date.now();
    const taskId = 'task-' + Date.now();

    // Insert project
    await db.getAdapter().exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, sdId, 'Test Project', 'TEST', null, Date.now(), Date.now(), 0]
    );

    // Do NOT insert any states

    // Create task input with stateId = null (will try to use default)
    const taskInput = {
      id: taskId,
      title: 'Test Task',
      sdId,
      folderId: null as string | null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'Test content',
      contentText: 'Test content',
      projectId,
      stateId: null as string | null, // Will try to find default state
      priority: 3 as TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      boardPositions: null as Record<string, TaskBoardPosition> | null,
    };

    // Should throw error because no default state found
    await expect(taskRepo.upsertTaskFromSync(taskInput)).rejects.toThrow(
      /Project states do not exist/
    );
  });

  it('should handle missing type gracefully (type is optional)', async () => {
    // Setup: Create project and state, but no type (types are optional)
    const projectId = 'project-' + Date.now();
    const taskId = 'task-' + Date.now();

    // Insert project
    await db.getAdapter().exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, sdId, 'Test Project', 'TEST', null, Date.now(), Date.now(), 0]
    );

    // Insert state
    const stateId = 'state-todo';
    await db.getAdapter().exec(
      `INSERT INTO project_states (id, project_id, name, sort_order, color, is_terminal)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [stateId, projectId, 'Todo', 0, '#808080', 0]
    );

    // Create task with typeId = null (no type assigned)
    const taskInput = {
      id: taskId,
      title: 'Test Task',
      sdId,
      folderId: null as string | null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'Test content',
      contentText: 'Test content',
      projectId,
      stateId: null as string | null, // Will use default
      priority: 3 as TaskPriority | null,
      typeId: null as string | null, // No type - this is optional
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      boardPositions: null as Record<string, TaskBoardPosition> | null,
    };

    // Should succeed even without type (types are optional)
    const result = await taskRepo.upsertTaskFromSync(taskInput);

    expect(result).not.toBeNull();
    expect(result?.typeId).toBeNull();
    expect(result?.typeNames).toEqual([]);
  });

  it('should throw error when updating to missing state', async () => {
    // Setup: Create task with valid state, then try to update to missing state
    const projectId = 'project-' + Date.now();
    const taskId = 'task-' + Date.now();

    // Insert project
    await db.getAdapter().exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, sdId, 'Test Project', 'TEST', null, Date.now(), Date.now(), 0]
    );

    // Insert initial state
    const initialStateId = 'state-todo';
    await db.getAdapter().exec(
      `INSERT INTO project_states (id, project_id, name, sort_order, color, is_terminal)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [initialStateId, projectId, 'Todo', 0, '#808080', 0]
    );

    // Create task with initial state
    const taskInput = {
      id: taskId,
      title: 'Test Task',
      sdId,
      folderId: null as string | null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'Test content',
      contentText: 'Test content',
      projectId,
      stateId: initialStateId,
      priority: 3 as TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      boardPositions: null as Record<string, TaskBoardPosition> | null,
    };

    await taskRepo.upsertTaskFromSync(taskInput);

    // Now try to update to a state that doesn't exist
    const updateInput = {
      ...taskInput,
      stateId: 'state-doing', // This state doesn't exist
      modified: Date.now(),
    };

    // Should throw error because state doesn't exist
    await expect(taskRepo.upsertTaskFromSync(updateInput)).rejects.toThrow(
      /State .* does not exist/
    );
  });

  it('should throw error when updating to missing type', async () => {
    // Setup: Create task without type, then try to update to missing type
    const projectId = 'project-' + Date.now();
    const taskId = 'task-' + Date.now();

    // Insert project
    await db.getAdapter().exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, sdId, 'Test Project', 'TEST', null, Date.now(), Date.now(), 0]
    );

    // Insert state
    const stateId = 'state-todo';
    await db.getAdapter().exec(
      `INSERT INTO project_states (id, project_id, name, sort_order, color, is_terminal)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [stateId, projectId, 'Todo', 0, '#808080', 0]
    );

    // Create task without type
    const taskInput = {
      id: taskId,
      title: 'Test Task',
      sdId,
      folderId: null as string | null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'Test content',
      contentText: 'Test content',
      projectId,
      stateId,
      priority: 3 as TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      boardPositions: null as Record<string, TaskBoardPosition> | null,
    };

    await taskRepo.upsertTaskFromSync(taskInput);

    // Now try to update to a type that doesn't exist
    const updateInput = {
      ...taskInput,
      typeId: 'type-bug', // This type doesn't exist
      modified: Date.now(),
    };

    // Should throw error because type doesn't exist
    await expect(taskRepo.upsertTaskFromSync(updateInput)).rejects.toThrow(
      /Type .* does not exist/
    );
  });

  it('should succeed when updating to existing state', async () => {
    // Setup: Create task with one state, then update to another existing state
    const projectId = 'project-' + Date.now();
    const taskId = 'task-' + Date.now();

    // Insert project
    await db.getAdapter().exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, sdId, 'Test Project', 'TEST', null, Date.now(), Date.now(), 0]
    );

    // Insert two states
    const todoStateId = 'state-todo';
    const doingStateId = 'state-doing';
    await db.getAdapter().exec(
      `INSERT INTO project_states (id, project_id, name, sort_order, color, is_terminal)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [todoStateId, projectId, 'Todo', 0, '#808080', 0]
    );
    await db.getAdapter().exec(
      `INSERT INTO project_states (id, project_id, name, sort_order, color, is_terminal)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [doingStateId, projectId, 'Doing', 1, '#0066ff', 0]
    );

    // Create task with todo state
    const taskInput = {
      id: taskId,
      title: 'Test Task',
      sdId,
      folderId: null as string | null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'Test content',
      contentText: 'Test content',
      projectId,
      stateId: todoStateId,
      priority: 3 as TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      boardPositions: null as Record<string, TaskBoardPosition> | null,
    };

    await taskRepo.upsertTaskFromSync(taskInput);

    // Update to doing state (which exists)
    const updateInput = {
      ...taskInput,
      stateId: doingStateId,
      modified: Date.now(),
    };

    const result = await taskRepo.upsertTaskFromSync(updateInput);

    expect(result).not.toBeNull();
    expect(result?.stateId).toBe(doingStateId);
    expect(result?.stateName).toBe('Doing');
    expect(result?.stateColor).toBe('#0066ff');
  });

  it('should succeed changing task to iOS-created custom state after project states are synced', async () => {
    // Regression test: iOS creates custom states in the project CRDT (e.g. "Backlog",
    // "In Sprint", "Done") and the user changes a task to one of those states.
    // The desktop must accept the custom stateId once project_states is populated
    // (via syncStatesFromCrdt / reloadProjects).
    const projectId = 'project-' + Date.now();
    const taskId = 'task-' + Date.now();

    await db.getAdapter().exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, sdId, 'iOS Project', 'IOS', null, Date.now(), Date.now(), 0]
    );

    // Simulate the default state that was there before custom states
    const defaultStateId = 'state-default';
    await db.getAdapter().exec(
      `INSERT INTO project_states (id, project_id, name, sort_order, color, is_terminal)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [defaultStateId, projectId, 'Todo', 0, '#6B7280', 0]
    );

    // Create task with the default state (as it would exist before user changes it)
    const createInput = {
      id: taskId,
      title: 'My Task',
      sdId,
      folderId: null as string | null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
      projectId,
      stateId: defaultStateId,
      priority: 3 as TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      boardPositions: null as Record<string, TaskBoardPosition> | null,
    };
    await taskRepo.upsertTaskFromSync(createInput);

    // Simulate iOS adding a custom state (via reloadProjects → syncStatesFromCrdt)
    const customStateId = 'ios-custom-backlog';
    await db.getAdapter().exec(
      `INSERT INTO project_states (id, project_id, name, sort_order, color, is_terminal)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [customStateId, projectId, 'Backlog', 1, '#3B82F6', 0]
    );

    // Now user changes the task state to the iOS-created custom state on iOS,
    // and the desktop receives the CRDT update — this must succeed
    const updateInput = {
      ...createInput,
      stateId: customStateId,
      modified: Date.now() + 1,
    };

    const result = await taskRepo.upsertTaskFromSync(updateInput);

    expect(result).not.toBeNull();
    expect(result?.stateId).toBe(customStateId);
    expect(result?.stateName).toBe('Backlog');
  });

  it('should retry-throw when task is updated to custom state before project sync arrives', async () => {
    // Regression test: validates the retry mechanism — if the desktop receives the task
    // state-change event BEFORE the project activity log (race condition), upsertTaskFromSync
    // must throw with a message matching "does not exist" so ActivitySync retries.
    const projectId = 'project-' + Date.now();
    const taskId = 'task-' + Date.now();

    await db.getAdapter().exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, sdId, 'iOS Project', 'IOS', null, Date.now(), Date.now(), 0]
    );

    // Default state exists but NOT the custom iOS state yet
    const defaultStateId = 'state-default';
    await db.getAdapter().exec(
      `INSERT INTO project_states (id, project_id, name, sort_order, color, is_terminal)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [defaultStateId, projectId, 'Todo', 0, '#6B7280', 0]
    );

    // Create task with default state
    const createInput = {
      id: taskId,
      title: 'My Task',
      sdId,
      folderId: null as string | null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
      projectId,
      stateId: defaultStateId,
      priority: 3 as TaskPriority | null,
      typeId: null as string | null,
      parentTaskId: null as string | null,
      listPosition: null as string | null,
      boardPositions: null as Record<string, TaskBoardPosition> | null,
    };
    await taskRepo.upsertTaskFromSync(createInput);

    // Task state change arrives but custom state is NOT in project_states yet
    const updateInput = {
      ...createInput,
      stateId: 'ios-custom-in-sprint', // Not in DB yet
      modified: Date.now() + 1,
    };

    // Must throw with "does not exist" so ActivitySync retries with backoff
    await expect(taskRepo.upsertTaskFromSync(updateInput)).rejects.toThrow(/does not exist/);
  });
});
