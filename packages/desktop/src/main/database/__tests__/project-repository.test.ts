/**
 * Project Repository Tests
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import { ProjectRepository, type ProjectCache } from '../project-repository';
import { TaskRepository } from '../task-repository';
import type { EntityId, StateConfig } from '@notecove/shared';
import { DEFAULT_STATES, DEFAULT_TYPES } from '@notecove/shared';
import { __resetMock as resetUuidMock } from '../../../__mocks__/uuid';

describe('ProjectRepository', () => {
  let db: SqliteDatabase;
  let dbPath: string;
  let adapter: BetterSqliteAdapter;
  let repository: ProjectRepository;

  // Test data IDs
  const testSdId = 'sd-test-001' as EntityId;
  const testFolderId = 'folder-test-001' as EntityId;

  beforeEach(async () => {
    resetUuidMock();

    dbPath = join(tmpdir(), `test-project-repo-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    repository = new ProjectRepository(adapter);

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
  });

  afterEach(async () => {
    await db.close();
    try {
      await rm(dbPath);
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('createProject', () => {
    it('should create a project with valid input', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      expect(project).toBeDefined();
      expect(project.id).toBeDefined();
      expect(project.name).toBe('My Project');
      expect(project.slugPrefix).toBe('MYPROJ');
      expect(project.sdId).toBe(testSdId);
      expect(project.deleted).toBe(false);
    });

    it('should create default states', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      const states = await repository.getStates(project.id);
      expect(states).toHaveLength(DEFAULT_STATES.length);
      expect(states.map((s) => s.name)).toEqual(DEFAULT_STATES.map((s) => s.name));
    });

    it('should create default types', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      const types = await repository.getTypes(project.id);
      expect(types).toHaveLength(DEFAULT_TYPES.length);
      expect(types.map((t) => t.name)).toEqual(DEFAULT_TYPES.map((t) => t.name));
    });

    it('should allow custom states', async () => {
      const customStates = [
        { id: 'new', name: 'New', color: '#FF0000', isTerminal: false, order: 0 },
        { id: 'closed', name: 'Closed', color: '#00FF00', isTerminal: true, order: 1 },
      ];

      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
        states: customStates,
      });

      const states = await repository.getStates(project.id);
      expect(states).toHaveLength(2);
      expect(states.map((s) => s.name)).toEqual(['New', 'Closed']);
    });

    it('should uppercase slug prefix', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'myproj',
        sdId: testSdId,
      });

      expect(project.slugPrefix).toBe('MYPROJ');
    });

    it('should set default folder', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
        defaultFolderId: testFolderId,
      });

      expect(project.defaultFolderId).toBe(testFolderId);
    });

    it('should reject invalid slug prefix - too long', async () => {
      await expect(
        repository.createProject({
          name: 'My Project',
          slugPrefix: 'verylongprefix',
          sdId: testSdId,
        })
      ).rejects.toThrow('at most 10 characters');
    });

    it('should strip hyphens (auto-transform to uppercase)', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'my-proj',
        sdId: testSdId,
      });
      expect(project.slugPrefix).toBe('MYPROJ');
    });

    it('should reject duplicate slug prefix in same SD', async () => {
      await repository.createProject({
        name: 'Project 1',
        slugPrefix: 'PROJ',
        sdId: testSdId,
      });

      await expect(
        repository.createProject({
          name: 'Project 2',
          slugPrefix: 'PROJ',
          sdId: testSdId,
        })
      ).rejects.toThrow('already in use');
    });

    it('should allow same slug prefix in different SD', async () => {
      const otherSdId = 'sd-other' as EntityId;
      await adapter.exec(
        'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [otherSdId, 'Other SD', '/other/path', otherSdId, Date.now(), 0]
      );

      await repository.createProject({
        name: 'Project 1',
        slugPrefix: 'PROJ',
        sdId: testSdId,
      });

      const project2 = await repository.createProject({
        name: 'Project 2',
        slugPrefix: 'PROJ',
        sdId: otherSdId,
      });

      expect(project2.slugPrefix).toBe('PROJ');
    });
  });

  describe('getProject', () => {
    it('should get project by ID', async () => {
      const created = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      const retrieved = await repository.getProject(created.id);

      expect(retrieved).toBeDefined();
      expect(retrieved!.id).toBe(created.id);
      expect(retrieved!.name).toBe('My Project');
    });

    it('should return null for non-existent project', async () => {
      const retrieved = await repository.getProject('non-existent' as EntityId);
      expect(retrieved).toBeNull();
    });

    it('should include counts', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      expect(project.stateCount).toBe(DEFAULT_STATES.length);
      expect(project.typeCount).toBe(DEFAULT_TYPES.length);
      expect(project.taskCount).toBe(0);
      expect(project.activeTaskCount).toBe(0);
    });
  });

  describe('getProjectBySlug', () => {
    it('should get project by slug prefix', async () => {
      const created = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      const retrieved = await repository.getProjectBySlug(testSdId, 'MYPROJ');

      expect(retrieved).toBeDefined();
      expect(retrieved!.id).toBe(created.id);
    });

    it('should be case insensitive (auto-uppercases lookup)', async () => {
      await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      const retrieved = await repository.getProjectBySlug(testSdId, 'myproj');

      expect(retrieved).toBeDefined();
    });

    it('should not return deleted projects', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      await repository.deleteProject(project.id);

      const retrieved = await repository.getProjectBySlug(testSdId, 'MYPROJ');
      expect(retrieved).toBeNull();
    });
  });

  describe('updateProject', () => {
    it('should update project name', async () => {
      const project = await repository.createProject({
        name: 'Old Name',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      const updated = await repository.updateProject(project.id, { name: 'New Name' });

      expect(updated.name).toBe('New Name');
    });

    it('should update default folder', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      const updated = await repository.updateProject(project.id, {
        defaultFolderId: testFolderId,
      });

      expect(updated.defaultFolderId).toBe(testFolderId);
    });

    it('should throw error for non-existent project', async () => {
      await expect(
        repository.updateProject('non-existent' as EntityId, { name: 'New Name' })
      ).rejects.toThrow('Project not found');
    });
  });

  describe('deleteProject and restoreProject', () => {
    it('should soft delete a project', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      await repository.deleteProject(project.id);

      const retrieved = await repository.getProject(project.id);
      expect(retrieved).toBeDefined();
      expect(retrieved!.deleted).toBe(true);
    });

    it('should restore a deleted project', async () => {
      const project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });

      await repository.deleteProject(project.id);
      const restored = await repository.restoreProject(project.id);

      expect(restored.deleted).toBe(false);
    });
  });

  describe('listProjects', () => {
    beforeEach(async () => {
      await repository.createProject({
        name: 'Project 1',
        slugPrefix: 'PROJ1',
        sdId: testSdId,
      });
      await repository.createProject({
        name: 'Project 2',
        slugPrefix: 'PROJ2',
        sdId: testSdId,
      });
    });

    it('should list all projects in SD', async () => {
      const projects = await repository.listProjects(testSdId);
      expect(projects).toHaveLength(2);
    });

    it('should exclude deleted projects by default', async () => {
      const projects = await repository.listProjects(testSdId);
      const project1 = projects.find((p) => p.slugPrefix === 'PROJ1')!;
      await repository.deleteProject(project1.id);

      const activeProjects = await repository.listProjects(testSdId);
      expect(activeProjects).toHaveLength(1);
    });

    it('should include deleted projects when requested', async () => {
      const projects = await repository.listProjects(testSdId);
      const project1 = projects.find((p) => p.slugPrefix === 'PROJ1')!;
      await repository.deleteProject(project1.id);

      const allProjects = await repository.listProjects(testSdId, true);
      expect(allProjects).toHaveLength(2);
    });

    it('should return projects in sort_order ASC after reorderProjects', async () => {
      const projects = await repository.listProjects(testSdId);
      const proj1 = projects.find((p) => p.slugPrefix === 'PROJ1')!;
      const proj2 = projects.find((p) => p.slugPrefix === 'PROJ2')!;

      // Reverse order: PROJ2 first, PROJ1 second
      await repository.reorderProjects([proj2.id, proj1.id]);

      const reordered = await repository.listProjects(testSdId);
      expect(reordered[0]!.id).toBe(proj2.id);
      expect(reordered[1]!.id).toBe(proj1.id);
    });

    it('should respect sort_order from CRDT upsert', async () => {
      const projects = await repository.listProjects(testSdId);
      const proj1 = projects.find((p) => p.slugPrefix === 'PROJ1')!;
      const proj2 = projects.find((p) => p.slugPrefix === 'PROJ2')!;

      // Simulate what syncProjectsToDb does: direct sort_order update
      await adapter.exec(`UPDATE projects SET sort_order = ? WHERE id = ?`, [0, proj2.id]);
      await adapter.exec(`UPDATE projects SET sort_order = ? WHERE id = ?`, [1, proj1.id]);

      const reordered = await repository.listProjects(testSdId);
      expect(reordered[0]!.id).toBe(proj2.id);
      expect(reordered[1]!.id).toBe(proj1.id);
    });

    // ========================================================================
    // CLAU-77e: Tests for reorder + listProjects ordering
    // ========================================================================

    it('should return projects sorted by sort_order after direct sort_order update', async () => {
      const projects = await repository.listProjects(testSdId);
      const p1 = projects.find((p) => p.slugPrefix === 'PROJ1')!;
      const p2 = projects.find((p) => p.slugPrefix === 'PROJ2')!;

      // Directly update sort_order to simulate what syncProjectsToDb does
      await adapter.exec('UPDATE projects SET sort_order = 0 WHERE id = ?', [p2.id]);
      await adapter.exec('UPDATE projects SET sort_order = 1 WHERE id = ?', [p1.id]);

      const reordered = await repository.listProjects(testSdId);
      expect(reordered[0]!.id).toBe(p2.id);
      expect(reordered[1]!.id).toBe(p1.id);
    });

    it('should return projects in correct sort_order when called without filter', async () => {
      const projects = await repository.listProjects(testSdId);
      const p1 = projects.find((p) => p.slugPrefix === 'PROJ1')!;
      const p2 = projects.find((p) => p.slugPrefix === 'PROJ2')!;

      // Directly update sort_order to simulate CRDT sync
      await adapter.exec('UPDATE projects SET sort_order = 0 WHERE id = ?', [p1.id]);
      await adapter.exec('UPDATE projects SET sort_order = 1 WHERE id = ?', [p2.id]);

      const result = await repository.listProjects(undefined, true);
      expect(result).toHaveLength(2);
      expect(result[0]!.id).toBe(p1.id);
      expect(result[1]!.id).toBe(p2.id);
    });

    it('should sort by sort_order with modified as tiebreaker', async () => {
      const projects = await repository.listProjects(testSdId);
      const p1 = projects.find((p) => p.slugPrefix === 'PROJ1')!;
      const p2 = projects.find((p) => p.slugPrefix === 'PROJ2')!;

      // Set same sort_order for both (tiebreaker test)
      const now = Date.now();
      await adapter.run('UPDATE projects SET sort_order = 10, modified = ? WHERE id = ?', [
        now,
        p1.id,
      ]);
      await adapter.run('UPDATE projects SET sort_order = 10, modified = ? WHERE id = ?', [
        now + 1000,
        p2.id,
      ]);

      const result = await repository.listProjects(testSdId);
      // Modified DESC tiebreaker: p2 (later modified) should come first
      expect(result[0]!.id).toBe(p2.id);
      expect(result[1]!.id).toBe(p1.id);
    });

    it('should preserve sort_order across restart (simulated)', async () => {
      // This tests the full path: update sort_order → listProjects
      // Simulating what happens on app restart (CRDT sync → DB → listProjects)
      const projects = await repository.listProjects(testSdId);
      const p1 = projects.find((p) => p.slugPrefix === 'PROJ1')!;
      const p2 = projects.find((p) => p.slugPrefix === 'PROJ2')!;

      // Simulate CRDT sync updating sort_order in DB
      await adapter.exec('UPDATE projects SET sort_order = 0 WHERE id = ?', [p2.id]);
      await adapter.exec('UPDATE projects SET sort_order = 1 WHERE id = ?', [p1.id]);

      // On "restart" the app would call listProjects which reads from DB
      const afterRestart = await repository.listProjects(testSdId);
      expect(afterRestart[0]!.id).toBe(p2.id);
      expect(afterRestart[1]!.id).toBe(p1.id);
    });
  });

  describe('State Configuration', () => {
    let project: ProjectCache;

    beforeEach(async () => {
      project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });
    });

    it('should get states ordered by sort_order', async () => {
      const states = await repository.getStates(project.id);
      expect(states[0]!.order).toBeLessThan(states[1]!.order);
      expect(states[1]!.order).toBeLessThan(states[2]!.order);
    });

    it('should add state at end', async () => {
      const newState = await repository.addState(project.id, {
        id: 'review',
        name: 'Review',
        color: '#FFA500',
        isTerminal: false,
      });

      expect(newState.order).toBe(DEFAULT_STATES.length);

      const states = await repository.getStates(project.id);
      expect(states).toHaveLength(DEFAULT_STATES.length + 1);
    });

    it('should update state', async () => {
      const states = await repository.getStates(project.id);
      const firstState = states[0]!;

      const updated = await repository.updateState(project.id, firstState.id, {
        name: 'Updated Name',
        color: '#FF0000',
      });

      expect(updated.name).toBe('Updated Name');
      expect(updated.color).toBe('#FF0000');
    });

    it('should prevent removing state with tasks', async () => {
      const taskRepository = new TaskRepository(adapter);
      await taskRepository.createTask({
        title: 'Test Task',
        projectId: project.id,
        sdId: testSdId,
      });

      const states = await repository.getStates(project.id);
      const todoState = states.find((s) => s.id === 'todo')!;

      await expect(repository.removeState(project.id, todoState.id)).rejects.toThrow(
        'tasks are using it'
      );
    });

    it('should remove state without tasks', async () => {
      // Add a state that has no tasks
      const newState = await repository.addState(project.id, {
        id: 'unused',
        name: 'Unused',
        color: '#000000',
        isTerminal: false,
      });

      await repository.removeState(project.id, newState.id);

      const states = await repository.getStates(project.id);
      expect(states.find((s) => s.id === 'unused')).toBeUndefined();
    });

    it('should reorder states', async () => {
      const states = await repository.getStates(project.id);
      const originalOrder = states.map((s) => s.id);
      const reversedOrder = [...originalOrder].reverse();

      await repository.reorderStates(project.id, reversedOrder);

      const reordered = await repository.getStates(project.id);
      expect(reordered.map((s) => s.id)).toEqual(reversedOrder);
    });
  });

  describe('Type Configuration', () => {
    let project: ProjectCache;

    beforeEach(async () => {
      project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });
    });

    it('should get types ordered by sort_order', async () => {
      const types = await repository.getTypes(project.id);
      expect(types[0]!.order).toBeLessThan(types[1]!.order);
    });

    it('should add type at end', async () => {
      const newType = await repository.addType(project.id, {
        id: 'docs',
        name: 'Documentation',
        icon: '📝',
      });

      expect(newType.order).toBe(DEFAULT_TYPES.length);
    });

    it('should update type', async () => {
      const types = await repository.getTypes(project.id);
      const firstType = types[0]!;

      const updated = await repository.updateType(project.id, firstType.id, {
        name: 'Updated Name',
        icon: '🔥',
      });

      expect(updated.name).toBe('Updated Name');
      expect(updated.icon).toBe('🔥');
    });

    it('should prevent removing type with tasks', async () => {
      const taskRepository = new TaskRepository(adapter);
      await taskRepository.createTask({
        title: 'Test Task',
        projectId: project.id,
        sdId: testSdId,
        typeId: 'feature',
      });

      await expect(repository.removeType(project.id, 'feature')).rejects.toThrow(
        'tasks are using it'
      );
    });

    it('should remove type without tasks', async () => {
      const newType = await repository.addType(project.id, {
        id: 'unused',
        name: 'Unused',
      });

      await repository.removeType(project.id, newType.id);

      const types = await repository.getTypes(project.id);
      expect(types.find((t) => t.id === 'unused')).toBeUndefined();
    });

    it('should reorder types', async () => {
      const types = await repository.getTypes(project.id);
      const originalOrder = types.map((t) => t.id);
      const reversedOrder = [...originalOrder].reverse();

      await repository.reorderTypes(project.id, reversedOrder);

      const reordered = await repository.getTypes(project.id);
      expect(reordered.map((t) => t.id)).toEqual(reversedOrder);
    });
  });

  describe('syncStatesFromCrdt', () => {
    let project: ProjectCache;
    let taskRepository: TaskRepository;

    beforeEach(async () => {
      project = await repository.createProject({
        name: 'My Project',
        slugPrefix: 'MYPROJ',
        sdId: testSdId,
      });
      taskRepository = new TaskRepository(adapter);
    });

    it('should reassign tasks with removed state to first non-terminal state', async () => {
      // Create a task in the "doing" state
      const states = await repository.getStates(project.id);
      const doingState = states.find((s) => s.name === 'Doing')!;
      const todoState = states.find((s) => s.name === 'To Do')!;

      const task = await taskRepository.createTask({
        title: 'Test Task',
        projectId: project.id,
        sdId: testSdId,
        stateId: doingState.id,
      });

      // Sync with states that don't include "Doing"
      const newStates: StateConfig[] = [
        { id: todoState.id, name: 'To Do', color: todoState.color, isTerminal: false, order: 0 },
        { id: 'done', name: 'Done', color: '#00FF00', isTerminal: true, order: 1 },
      ];

      await repository.syncStatesFromCrdt(project.id, newStates);

      // Task should have been reassigned to "To Do" (first non-terminal state)
      const updatedTask = await taskRepository.getTask(task.id);
      expect(updatedTask).toBeDefined();
      expect(updatedTask!.stateId).toBe(todoState.id);
    });

    it('should not modify tasks whose state still exists', async () => {
      const states = await repository.getStates(project.id);
      const todoState = states.find((s) => s.name === 'To Do')!;

      const task = await taskRepository.createTask({
        title: 'Test Task',
        projectId: project.id,
        sdId: testSdId,
      });

      // Sync with same states
      const newStates: StateConfig[] = states.map((s) => ({
        id: s.id,
        name: s.name,
        color: s.color,
        isTerminal: s.isTerminal,
        order: s.order,
      }));

      await repository.syncStatesFromCrdt(project.id, newStates);

      const updatedTask = await taskRepository.getTask(task.id);
      expect(updatedTask!.stateId).toBe(todoState.id);
    });

    it('should handle case where all states are terminal by using first state', async () => {
      const task = await taskRepository.createTask({
        title: 'Test Task',
        projectId: project.id,
        sdId: testSdId,
      });

      // Sync with only terminal states (edge case)
      const newStates: StateConfig[] = [
        { id: 'closed', name: 'Closed', color: '#00FF00', isTerminal: true, order: 0 },
        { id: 'wontfix', name: "Won't Fix", color: '#FF0000', isTerminal: true, order: 1 },
      ];

      await repository.syncStatesFromCrdt(project.id, newStates);

      // Task should fall back to first state overall
      const updatedTask = await taskRepository.getTask(task.id);
      expect(updatedTask!.stateId).toBe('closed');
    });
  });

  describe('syncTypesFromCrdt', () => {
    let project: ProjectCache;
    let taskRepository: TaskRepository;

    beforeEach(async () => {
      project = await repository.createProject({
        name: 'Type Test Project',
        slugPrefix: 'TYPTEST',
        sdId: testSdId,
      });
      taskRepository = new TaskRepository(adapter);
    });

    it('should nullify type_id on tasks whose type no longer exists after sync', async () => {
      // Create a task with a type
      const types = await repository.getTypes(project.id);
      const bugType = types[0]!;

      const task = await taskRepository.createTask({
        title: 'Test Task',
        projectId: project.id,
        sdId: testSdId,
        typeId: bugType.id,
      });

      // Verify task has the type set
      const before = await taskRepository.getTask(task.id);
      expect(before!.typeId).toBe(bugType.id);

      // Sync without that type (simulate it being deleted)
      const remainingTypes = types.filter((t) => t.id !== bugType.id);

      await repository.syncTypesFromCrdt(project.id, remainingTypes);

      // Give the background cleanup a moment to run
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Task's type_id should be nullified
      const after = await taskRepository.getTask(task.id);
      expect(after!.typeId).toBeNull();
    });

    it('should not modify tasks whose type still exists after sync', async () => {
      const types = await repository.getTypes(project.id);
      const bugType = types[0]!;

      const task = await taskRepository.createTask({
        title: 'Test Task',
        projectId: project.id,
        sdId: testSdId,
        typeId: bugType.id,
      });

      // Sync with same types (getTypes already returns TypeConfig[])
      const sameTypes = [...types];

      await repository.syncTypesFromCrdt(project.id, sameTypes);
      await new Promise((resolve) => setTimeout(resolve, 50));

      const after = await taskRepository.getTask(task.id);
      expect(after!.typeId).toBe(bugType.id);
    });
  });
});
