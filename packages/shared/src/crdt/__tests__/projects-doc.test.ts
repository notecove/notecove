/**
 * Tests for ProjectsDoc - singleton CRDT document containing all projects for an SD
 */

import { ProjectsDoc } from '../projects-doc.js';
import { DEFAULT_STATES, DEFAULT_TYPES } from '../../types/project-types.js';
import * as Y from 'yjs';

describe('ProjectsDoc', () => {
  const testSdId = 'test-sd-id';

  describe('constructor and static methods', () => {
    it('should create empty projects doc', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(projectsDoc.doc).toBeInstanceOf(Y.Doc);
      expect(projectsDoc.projects).toBeInstanceOf(Y.Map);
      expect(projectsDoc.hasProjects()).toBe(false);
    });

    it('should create projects doc with existing doc', () => {
      const existingDoc = new Y.Doc();
      const projectsDoc = new ProjectsDoc(testSdId, existingDoc);
      expect(projectsDoc.doc).toBe(existingDoc);
    });

    it('should create via static create method', () => {
      const projectsDoc = ProjectsDoc.create(testSdId);
      expect(projectsDoc.doc).toBeInstanceOf(Y.Doc);
      expect(projectsDoc.hasProjects()).toBe(false);
    });

    it('should create from update', () => {
      const doc1 = new ProjectsDoc(testSdId);
      doc1.createProject({
        name: 'Test Project',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const update = Y.encodeStateAsUpdate(doc1.doc);

      const doc2 = ProjectsDoc.fromUpdate(testSdId, update);
      expect(doc2.hasProjects()).toBe(true);
      expect(doc2.extractAllProjects()).toHaveLength(1);
    });

    it('should apply update', () => {
      const doc1 = new ProjectsDoc(testSdId);
      doc1.createProject({
        name: 'Project 1',
        slugPrefix: 'P1',
        sdId: testSdId,
      });

      const update = Y.encodeStateAsUpdate(doc1.doc);

      const doc2 = new ProjectsDoc(testSdId);
      doc2.applyUpdate(update);

      expect(doc2.hasProjects()).toBe(true);
      expect(doc2.extractAllProjects()).toHaveLength(1);
    });
  });

  describe('hasProjects', () => {
    it('should return false for empty doc', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(projectsDoc.hasProjects()).toBe(false);
    });

    it('should return true when projects exist', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      projectsDoc.createProject({
        name: 'Test Project',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });
      expect(projectsDoc.hasProjects()).toBe(true);
    });
  });

  describe('createProject', () => {
    it('should create project with defaults', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test Project',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      expect(project.name).toBe('Test Project');
      expect(project.slugPrefix).toBe('TEST');
      expect(project.sdId).toBe(testSdId);
      expect(project.deleted).toBe(false);
      expect(project.defaultFolderId).toBeNull();
      expect(typeof project.id).toBe('string');
      expect(project.id.length).toBeGreaterThan(0);

      const states = projectsDoc.extractStates(project.id);
      expect(states).toHaveLength(DEFAULT_STATES.length);
      expect(states[0]!.id).toBe('todo');

      const types = projectsDoc.extractTypes(project.id);
      expect(types).toHaveLength(DEFAULT_TYPES.length);
      expect(types[0]!.id).toBe('feature');
    });

    it('should create project with custom states and types', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const customStates = [
        { id: 'open', name: 'Open', color: '#ff0000', isTerminal: false, order: 0 },
        { id: 'closed', name: 'Closed', color: '#00ff00', isTerminal: true, order: 1 },
      ];
      const customTypes = [{ id: 'task', name: 'Task', order: 0 }];

      const project = projectsDoc.createProject({
        name: 'Custom Project',
        slugPrefix: 'CUSTOM',
        sdId: testSdId,
        states: customStates,
        types: customTypes,
      });

      const states = projectsDoc.extractStates(project.id);
      expect(states).toHaveLength(2);
      expect(states[0]!.id).toBe('open');

      const types = projectsDoc.extractTypes(project.id);
      expect(types).toHaveLength(1);
      expect(types[0]!.id).toBe('task');
    });

    it('should create project with default folder', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const folderId = 'test-folder';
      const project = projectsDoc.createProject({
        name: 'Project with Folder',
        slugPrefix: 'FOLDER',
        sdId: testSdId,
        defaultFolderId: folderId,
      });

      expect(project.defaultFolderId).toBe(folderId);
    });

    it('should create multiple projects', () => {
      const projectsDoc = new ProjectsDoc(testSdId);

      const project1 = projectsDoc.createProject({
        name: 'Project 1',
        slugPrefix: 'P1',
        sdId: testSdId,
      });

      const project2 = projectsDoc.createProject({
        name: 'Project 2',
        slugPrefix: 'P2',
        sdId: testSdId,
      });

      expect(project1.id).not.toBe(project2.id);
      expect(projectsDoc.extractAllProjects()).toHaveLength(2);
    });
  });

  describe('createProjectFromData', () => {
    it('should create project from existing data', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const existingData = {
        id: 'existing-project-id',
        name: 'Existing Project',
        slugPrefix: 'EXIST',
        sdId: testSdId,
        defaultFolderId: 'folder-123',
        deleted: false,
        created: 1000,
        modified: 2000,
        states: [{ id: 'state1', name: 'State 1', color: '#ff0000', isTerminal: false, order: 0 }],
        types: [{ id: 'type1', name: 'Type 1', order: 0 }],
        boards: [],
      };

      projectsDoc.createProjectFromData(existingData);

      const project = projectsDoc.extractProject(existingData.id);
      expect(project).not.toBeNull();
      expect(project!.id).toBe('existing-project-id');
      expect(project!.name).toBe('Existing Project');
      expect(project!.created).toBe(1000);
      expect(project!.modified).toBe(2000);

      const states = projectsDoc.extractStates(existingData.id);
      expect(states).toHaveLength(1);
      expect(states[0]!.id).toBe('state1');
    });

    it('should create project from data with boards', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const boardData = {
        id: 'board-1',
        name: 'Test Board',
        columns: [
          {
            id: 'col-1',
            stateId: 'todo',
            name: 'To Do',
            order: 0,
          },
        ],
        order: 0,
        created: 1000,
        modified: 2000,
      };

      projectsDoc.createProjectFromData({
        id: 'project-with-boards',
        name: 'Project',
        slugPrefix: 'PROJ',
        sdId: testSdId,
        defaultFolderId: null,
        deleted: false,
        created: 1000,
        modified: 2000,
        states: DEFAULT_STATES,
        types: DEFAULT_TYPES,
        boards: [boardData],
      });

      const boards = projectsDoc.extractBoards('project-with-boards');
      expect(boards).toHaveLength(1);
      expect(boards[0]!.id).toBe('board-1');
      expect(boards[0]!.columns).toHaveLength(1);
    });
  });

  describe('updateProject', () => {
    it('should update project name', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Original Name',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.updateProject(project.id, { name: 'New Name' });

      const updated = projectsDoc.extractProject(project.id);
      expect(updated!.name).toBe('New Name');
    });

    it('should update default folder', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.updateProject(project.id, { defaultFolderId: 'new-folder' });

      const updated = projectsDoc.extractProject(project.id);
      expect(updated!.defaultFolderId).toBe('new-folder');
    });

    it('should throw error for non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(() => {
        projectsDoc.updateProject('non-existent', { name: 'New Name' });
      }).toThrow('Project not found');
    });
  });

  describe('deleteProject and restoreProject', () => {
    it('should mark project as deleted', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.deleteProject(project.id);

      const deleted = projectsDoc.extractProject(project.id);
      expect(deleted!.deleted).toBe(true);
    });

    it('should restore deleted project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.deleteProject(project.id);
      projectsDoc.restoreProject(project.id);

      const restored = projectsDoc.extractProject(project.id);
      expect(restored!.deleted).toBe(false);
    });

    it('should throw error when deleting non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(() => {
        projectsDoc.deleteProject('non-existent');
      }).toThrow('Project not found');
    });

    it('should throw error when restoring non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(() => {
        projectsDoc.restoreProject('non-existent');
      }).toThrow('Project not found');
    });
  });

  describe('extractProject', () => {
    it('should return null for non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.extractProject('non-existent');
      expect(project).toBeNull();
    });

    it('should extract project by id', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const created = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const extracted = projectsDoc.extractProject(created.id);
      expect(extracted).not.toBeNull();
      expect(extracted!.id).toBe(created.id);
      expect(extracted!.name).toBe('Test');
    });
  });

  describe('extractAllProjects', () => {
    it('should return empty array for no projects', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(projectsDoc.extractAllProjects()).toEqual([]);
    });

    it('should extract all projects', () => {
      const projectsDoc = new ProjectsDoc(testSdId);

      projectsDoc.createProject({ name: 'Project 1', slugPrefix: 'P1', sdId: testSdId });
      projectsDoc.createProject({ name: 'Project 2', slugPrefix: 'P2', sdId: testSdId });
      projectsDoc.createProject({ name: 'Project 3', slugPrefix: 'P3', sdId: testSdId });

      const projects = projectsDoc.extractAllProjects();
      expect(projects).toHaveLength(3);
      expect(projects.map((p) => p.name).sort()).toEqual(['Project 1', 'Project 2', 'Project 3']);
    });

    it('should include deleted projects', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.deleteProject(project.id);

      const projects = projectsDoc.extractAllProjects();
      expect(projects).toHaveLength(1);
      expect(projects[0]!.deleted).toBe(true);
    });
  });

  describe('state management', () => {
    it('should add state to project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
        states: [],
      });

      projectsDoc.addState(project.id, {
        id: 'new-state',
        name: 'New State',
        color: '#ff0000',
        isTerminal: false,
        order: 0,
      });

      const states = projectsDoc.extractStates(project.id);
      expect(states).toHaveLength(1);
      expect(states[0]!.id).toBe('new-state');
    });

    it('should update state in project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.updateState(project.id, 'todo', { name: 'Updated Todo' });

      const states = projectsDoc.extractStates(project.id);
      const todoState = states.find((s) => s.id === 'todo');
      expect(todoState!.name).toBe('Updated Todo');
    });

    it('should remove state from project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const initialLength = projectsDoc.extractStates(project.id).length;
      projectsDoc.removeState(project.id, 'todo');

      const states = projectsDoc.extractStates(project.id);
      expect(states.length).toBe(initialLength - 1);
      expect(states.find((s) => s.id === 'todo')).toBeUndefined();
    });

    it('should extract states for project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const states = projectsDoc.extractStates(project.id);
      expect(states.length).toBeGreaterThan(0);
      expect(states[0]).toHaveProperty('id');
      expect(states[0]).toHaveProperty('name');
    });

    it('should throw error when managing states for non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(() => {
        projectsDoc.addState('non-existent', {
          id: 'state',
          name: 'State',
          color: '#ff0000',
          isTerminal: false,
          order: 0,
        });
      }).toThrow('Project not found');
    });
  });

  describe('type management', () => {
    it('should add type to project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
        types: [],
      });

      projectsDoc.addType(project.id, {
        id: 'new-type',
        name: 'New Type',
        icon: '🎯',
        order: 0,
      });

      const types = projectsDoc.extractTypes(project.id);
      expect(types).toHaveLength(1);
      expect(types[0]!.id).toBe('new-type');
      expect(types[0]!.icon).toBe('🎯');
    });

    it('should update type in project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.updateType(project.id, 'feature', { name: 'Updated Feature', icon: '🚀' });

      const types = projectsDoc.extractTypes(project.id);
      const featureType = types.find((t) => t.id === 'feature');
      expect(featureType!.name).toBe('Updated Feature');
      expect(featureType!.icon).toBe('🚀');
    });

    it('should remove type from project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const initialLength = projectsDoc.extractTypes(project.id).length;
      projectsDoc.removeType(project.id, 'feature');

      const types = projectsDoc.extractTypes(project.id);
      expect(types.length).toBe(initialLength - 1);
      expect(types.find((t) => t.id === 'feature')).toBeUndefined();
    });

    it('should extract types for project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const types = projectsDoc.extractTypes(project.id);
      expect(types.length).toBeGreaterThan(0);
      expect(types[0]).toHaveProperty('id');
      expect(types[0]).toHaveProperty('name');
    });

    it('should throw error when managing types for non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(() => {
        projectsDoc.addType('non-existent', {
          id: 'type',
          name: 'Type',
          order: 0,
        });
      }).toThrow('Project not found');
    });
  });

  describe('board management', () => {
    it('should add board to project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.addBoard(project.id, {
        id: 'board-1',
        name: 'Test Board',
        columns: [
          {
            id: 'col-1',
            stateId: 'todo',
            name: 'To Do',
            order: 0,
          },
        ],
        order: 0,
      });

      const boards = projectsDoc.extractBoards(project.id);
      expect(boards).toHaveLength(1);
      expect(boards[0]!.id).toBe('board-1');
      expect(boards[0]!.name).toBe('Test Board');
      expect(boards[0]!.columns).toHaveLength(1);
    });

    it('should update board in project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.addBoard(project.id, {
        id: 'board-1',
        name: 'Original Name',
        columns: [],
        order: 0,
      });

      projectsDoc.updateBoard(project.id, 'board-1', { name: 'Updated Name' });

      const boards = projectsDoc.extractBoards(project.id);
      expect(boards[0]!.name).toBe('Updated Name');
    });

    it('should remove board from project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.addBoard(project.id, {
        id: 'board-1',
        name: 'Board 1',
        columns: [],
        order: 0,
      });

      projectsDoc.removeBoard(project.id, 'board-1');

      const boards = projectsDoc.extractBoards(project.id);
      expect(boards).toHaveLength(0);
    });

    it('should extract boards for project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const boards = projectsDoc.extractBoards(project.id);
      expect(Array.isArray(boards)).toBe(true);
    });

    it('should throw error when managing boards for non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(() => {
        projectsDoc.addBoard('non-existent', {
          id: 'board',
          name: 'Board',
          columns: [],
          order: 0,
        });
      }).toThrow('Project not found');
    });
  });

  describe('column sort (GH #54)', () => {
    const sortJson = JSON.stringify({ criteria: [{ key: 'priority', direction: 'asc' }] });

    function docWithColumn(column: Record<string, unknown> = {}) {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });
      projectsDoc.addBoard(project.id, {
        id: 'board-1',
        name: 'Board',
        boardType: 'custom',
        columns: [{ id: 'col-1', name: 'Col', order: 0, ...column }],
        order: 0,
      } as never);
      return { projectsDoc, projectId: project.id };
    }

    it('stores the sort when a column is added', () => {
      const { projectsDoc, projectId } = docWithColumn({ sort: sortJson });
      expect(projectsDoc.extractBoards(projectId)[0]!.columns[0]!.sort).toBe(sortJson);
    });

    it('reads a column written without a sort as unsorted', () => {
      const { projectsDoc, projectId } = docWithColumn();
      const column = projectsDoc.extractBoards(projectId)[0]!.columns[0]!;
      expect(column.sort).toBeUndefined();
      expect('sort' in column).toBe(false);
    });

    it('sets the sort on an existing column', () => {
      const { projectsDoc, projectId } = docWithColumn();
      projectsDoc.updateColumn(projectId, 'board-1', 'col-1', { sort: sortJson });
      expect(projectsDoc.extractBoards(projectId)[0]!.columns[0]!.sort).toBe(sortJson);
    });

    it('leaves the sort alone when updating other column fields', () => {
      const { projectsDoc, projectId } = docWithColumn({ sort: sortJson });
      projectsDoc.updateColumn(projectId, 'board-1', 'col-1', { name: 'Renamed' });
      expect(projectsDoc.extractBoards(projectId)[0]!.columns[0]!.sort).toBe(sortJson);
    });

    it('clears the sort when updated with an empty string', () => {
      const { projectsDoc, projectId } = docWithColumn({ sort: sortJson });
      projectsDoc.updateColumn(projectId, 'board-1', 'col-1', { sort: '' });
      const column = projectsDoc.extractBoards(projectId)[0]!.columns[0]!;
      expect(column.sort).toBeUndefined();
    });

    it('syncs the sort to another doc', () => {
      const { projectsDoc, projectId } = docWithColumn();
      projectsDoc.updateColumn(projectId, 'board-1', 'col-1', { sort: sortJson });
      const other = new ProjectsDoc(testSdId);
      other.applyUpdate(Y.encodeStateAsUpdate(projectsDoc.doc));
      expect(other.extractBoards(projectId)[0]!.columns[0]!.sort).toBe(sortJson);
    });
  });

  describe('getDefaultStateId', () => {
    it('should return first non-terminal state', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const defaultStateId = projectsDoc.getDefaultStateId(project.id);
      expect(defaultStateId).toBe('todo');
    });

    it('should return first state if all are terminal', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
        states: [{ id: 'done', name: 'Done', color: '#00ff00', isTerminal: true, order: 0 }],
      });

      const defaultStateId = projectsDoc.getDefaultStateId(project.id);
      expect(defaultStateId).toBe('done');
    });

    it('should return null for non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const defaultStateId = projectsDoc.getDefaultStateId('non-existent');
      expect(defaultStateId).toBeNull();
    });
  });

  describe('CRDT synchronization', () => {
    it('should sync projects between two docs', () => {
      const doc1 = new ProjectsDoc(testSdId);
      const doc2 = new ProjectsDoc(testSdId);

      // Create project in doc1
      const project = doc1.createProject({
        name: 'Synced Project',
        slugPrefix: 'SYNC',
        sdId: testSdId,
      });

      // Apply update to doc2
      const update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      // Verify doc2 has the project
      const synced = doc2.extractProject(project.id);
      expect(synced).not.toBeNull();
      expect(synced!.name).toBe('Synced Project');
    });

    it('should merge concurrent project creations', () => {
      const doc1 = new ProjectsDoc(testSdId);
      const doc2 = new ProjectsDoc(testSdId);

      // Create different projects concurrently
      const project1 = doc1.createProject({
        name: 'Project 1',
        slugPrefix: 'P1',
        sdId: testSdId,
      });

      const project2 = doc2.createProject({
        name: 'Project 2',
        slugPrefix: 'P2',
        sdId: testSdId,
      });

      // Sync both ways
      const update1 = Y.encodeStateAsUpdate(doc1.doc);
      const update2 = Y.encodeStateAsUpdate(doc2.doc);

      doc1.applyUpdate(update2);
      doc2.applyUpdate(update1);

      // Both docs should have both projects
      expect(doc1.extractAllProjects()).toHaveLength(2);
      expect(doc2.extractAllProjects()).toHaveLength(2);

      expect(doc1.extractProject(project1.id)).not.toBeNull();
      expect(doc1.extractProject(project2.id)).not.toBeNull();
      expect(doc2.extractProject(project1.id)).not.toBeNull();
      expect(doc2.extractProject(project2.id)).not.toBeNull();
    });

    it('should sync project updates', () => {
      const doc1 = new ProjectsDoc(testSdId);
      const doc2 = new ProjectsDoc(testSdId);

      // Create and sync initial project
      const project = doc1.createProject({
        name: 'Original',
        slugPrefix: 'ORIG',
        sdId: testSdId,
      });

      let update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      // Update in doc1
      doc1.updateProject(project.id, { name: 'Updated' });

      // Sync to doc2
      update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      // Verify update synced
      const synced = doc2.extractProject(project.id);
      expect(synced!.name).toBe('Updated');
    });
  });

  describe('purgeProject', () => {
    it('should set purged and deleted to true on metadata', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test Project',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.purgeProject(project.id);

      const purged = projectsDoc.extractProject(project.id);
      expect(purged!.purged).toBe(true);
      expect(purged!.deleted).toBe(true);
    });

    it('should set purged on an already-deleted (archived) project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Archived Project',
        slugPrefix: 'ARCH',
        sdId: testSdId,
      });

      projectsDoc.deleteProject(project.id);
      projectsDoc.purgeProject(project.id);

      const purged = projectsDoc.extractProject(project.id);
      expect(purged!.purged).toBe(true);
      expect(purged!.deleted).toBe(true);
    });

    it('should update modified timestamp', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const beforeModified = project.modified;

      // Small delay to ensure timestamp differs
      jest.useFakeTimers();
      jest.advanceTimersByTime(100);

      projectsDoc.purgeProject(project.id);

      const purged = projectsDoc.extractProject(project.id);
      expect(purged!.modified).toBeGreaterThanOrEqual(beforeModified);

      jest.useRealTimers();
    });

    it('should throw error for non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(() => {
        projectsDoc.purgeProject('non-existent');
      }).toThrow('Project not found');
    });

    it('extractProject should return purged: false by default', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Normal Project',
        slugPrefix: 'NORM',
        sdId: testSdId,
      });

      const extracted = projectsDoc.extractProject(project.id);
      expect(extracted!.purged).toBe(false);
    });

    it('restoreProject should throw when project is purged', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Purged Project',
        slugPrefix: 'PURG',
        sdId: testSdId,
      });

      projectsDoc.purgeProject(project.id);

      expect(() => {
        projectsDoc.restoreProject(project.id);
      }).toThrow('Cannot restore a purged project');
    });

    it('should sync purged flag between two docs', () => {
      const doc1 = new ProjectsDoc(testSdId);
      const doc2 = new ProjectsDoc(testSdId);

      const project = doc1.createProject({
        name: 'Synced Project',
        slugPrefix: 'SYNC',
        sdId: testSdId,
      });

      // Sync initial state
      let update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      // Purge on doc1
      doc1.purgeProject(project.id);

      // Sync to doc2
      update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      // Verify doc2 sees purged
      const synced = doc2.extractProject(project.id);
      expect(synced!.purged).toBe(true);
      expect(synced!.deleted).toBe(true);
    });
  });

  describe('project description', () => {
    it('should create project with description', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'With Description',
        slugPrefix: 'DESC',
        sdId: testSdId,
        description: 'A test project description',
      });

      expect(project.description).toBe('A test project description');
    });

    it('should default description to null when not provided', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'No Description',
        slugPrefix: 'NODESC',
        sdId: testSdId,
      });

      expect(project.description).toBeNull();
    });

    it('should update project description', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.updateProject(project.id, { description: 'New description' });

      const updated = projectsDoc.extractProject(project.id);
      expect(updated!.description).toBe('New description');
    });

    it('should clear project description with null', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
        description: 'Initial description',
      });

      projectsDoc.updateProject(project.id, { description: null });

      const updated = projectsDoc.extractProject(project.id);
      expect(updated!.description).toBeNull();
    });

    it('should sync description between docs', () => {
      const doc1 = new ProjectsDoc(testSdId);
      const doc2 = new ProjectsDoc(testSdId);

      const project = doc1.createProject({
        name: 'Synced',
        slugPrefix: 'SYNC',
        sdId: testSdId,
        description: 'Synced description',
      });

      const update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      const synced = doc2.extractProject(project.id);
      expect(synced!.description).toBe('Synced description');
    });
  });

  describe('project order', () => {
    // ========================================================================
    // CLAU-qa6: Tests for reorder persistence path
    // ========================================================================

    it('extractAllProjects should return projects sorted by order', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const p1 = projectsDoc.createProject({ name: 'First', slugPrefix: 'P1', sdId: testSdId });
      const p2 = projectsDoc.createProject({ name: 'Second', slugPrefix: 'P2', sdId: testSdId });
      const p3 = projectsDoc.createProject({ name: 'Third', slugPrefix: 'P3', sdId: testSdId });

      // Reorder to p3, p1, p2
      projectsDoc.reorderProjects([p3.id, p1.id, p2.id]);

      // extractAllProjects should return sorted by order
      const allProjects = projectsDoc.extractAllProjects();
      expect(allProjects).toHaveLength(3);
      expect(allProjects[0]!.id).toBe(p3.id);
      expect(allProjects[1]!.id).toBe(p1.id);
      expect(allProjects[2]!.id).toBe(p2.id);
    });

    it('extractAllProjects should sort correctly after multiple reorders', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const p1 = projectsDoc.createProject({ name: 'P1', slugPrefix: 'P1', sdId: testSdId });
      const p2 = projectsDoc.createProject({ name: 'P2', slugPrefix: 'P2', sdId: testSdId });
      const p3 = projectsDoc.createProject({ name: 'P3', slugPrefix: 'P3', sdId: testSdId });

      // First reorder
      projectsDoc.reorderProjects([p3.id, p2.id, p1.id]);
      let allProjects = projectsDoc.extractAllProjects();
      expect(allProjects[0]!.id).toBe(p3.id);
      expect(allProjects[1]!.id).toBe(p2.id);
      expect(allProjects[2]!.id).toBe(p1.id);

      // Second reorder
      projectsDoc.reorderProjects([p1.id, p3.id, p2.id]);
      allProjects = projectsDoc.extractAllProjects();
      expect(allProjects[0]!.id).toBe(p1.id);
      expect(allProjects[1]!.id).toBe(p3.id);
      expect(allProjects[2]!.id).toBe(p2.id);
    });

    it('extractAllProjects should handle empty reorder gracefully', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const p1 = projectsDoc.createProject({ name: 'P1', slugPrefix: 'P1', sdId: testSdId });
      const p2 = projectsDoc.createProject({ name: 'P2', slugPrefix: 'P2', sdId: testSdId });

      projectsDoc.reorderProjects([]);
      const allProjects = projectsDoc.extractAllProjects();
      // Should still return both projects, unsorted by order (both still have original order values)
      expect(allProjects).toHaveLength(2);
    });

    it('extractAllProjects should handle partial reorder gracefully', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const p1 = projectsDoc.createProject({ name: 'P1', slugPrefix: 'P1', sdId: testSdId });
      const p2 = projectsDoc.createProject({ name: 'P2', slugPrefix: 'P2', sdId: testSdId });
      const p3 = projectsDoc.createProject({ name: 'P3', slugPrefix: 'P3', sdId: testSdId });

      // Only reorder two of three projects
      projectsDoc.reorderProjects([p3.id, p1.id]);
      const allProjects = projectsDoc.extractAllProjects();
      expect(allProjects).toHaveLength(3);
      expect(allProjects[0]!.id).toBe(p3.id);
      expect(allProjects[1]!.id).toBe(p1.id);
    });

    it('should set order to 0 when creating first project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'First Project',
        slugPrefix: 'FIRST',
        sdId: testSdId,
      });

      expect(project.order).toBe(0);
    });

    it('should auto-increment order for subsequent projects', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const p1 = projectsDoc.createProject({
        name: 'Project 1',
        slugPrefix: 'P1',
        sdId: testSdId,
      });
      const p2 = projectsDoc.createProject({
        name: 'Project 2',
        slugPrefix: 'P2',
        sdId: testSdId,
      });
      const p3 = projectsDoc.createProject({
        name: 'Project 3',
        slugPrefix: 'P3',
        sdId: testSdId,
      });

      expect(p1.order).toBe(0);
      expect(p2.order).toBe(1);
      expect(p3.order).toBe(2);
    });

    it('should default order to 0 for projects without order field (backward compat)', () => {
      // Simulate a project created by an older client without the order field
      const projectsDoc = new ProjectsDoc(testSdId);
      projectsDoc.doc.transact(() => {
        const projectMap = new Y.Map<unknown>();
        const metadataMap = new Y.Map<unknown>();
        metadataMap.set('id', 'old-project');
        metadataMap.set('name', 'Old Project');
        metadataMap.set('slugPrefix', 'OLD');
        metadataMap.set('sdId', testSdId);
        metadataMap.set('deleted', false);
        metadataMap.set('purged', false);
        metadataMap.set('created', Date.now());
        metadataMap.set('modified', Date.now());
        // Deliberately NOT setting 'order'
        projectMap.set('metadata', metadataMap);
        projectMap.set('states', new Y.Array());
        projectMap.set('types', new Y.Array());
        projectMap.set('boards', new Y.Array());
        projectsDoc.projects.set('old-project', projectMap);
      });

      const project = projectsDoc.extractProject('old-project');
      expect(project).not.toBeNull();
      expect(project!.order).toBe(0);
    });

    it('should reorder projects', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const p1 = projectsDoc.createProject({
        name: 'Project 1',
        slugPrefix: 'P1',
        sdId: testSdId,
      });
      const p2 = projectsDoc.createProject({
        name: 'Project 2',
        slugPrefix: 'P2',
        sdId: testSdId,
      });
      const p3 = projectsDoc.createProject({
        name: 'Project 3',
        slugPrefix: 'P3',
        sdId: testSdId,
      });

      // Reorder: P3, P1, P2
      projectsDoc.reorderProjects([p3.id, p1.id, p2.id]);

      const updated1 = projectsDoc.extractProject(p1.id);
      const updated2 = projectsDoc.extractProject(p2.id);
      const updated3 = projectsDoc.extractProject(p3.id);

      expect(updated3!.order).toBe(0);
      expect(updated1!.order).toBe(1);
      expect(updated2!.order).toBe(2);
    });

    it('should preserve order through createProjectFromData', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      projectsDoc.createProjectFromData({
        id: 'proj-with-order',
        name: 'Ordered Project',
        slugPrefix: 'ORD',
        sdId: testSdId,
        description: null,
        defaultFolderId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 2000,
        order: 5,
        states: [],
        types: [],
        boards: [],
      });

      const project = projectsDoc.extractProject('proj-with-order');
      expect(project!.order).toBe(5);
    });

    it('should sync order between two docs', () => {
      const doc1 = new ProjectsDoc(testSdId);
      const doc2 = new ProjectsDoc(testSdId);

      const p1 = doc1.createProject({
        name: 'Project 1',
        slugPrefix: 'P1',
        sdId: testSdId,
      });
      const p2 = doc1.createProject({
        name: 'Project 2',
        slugPrefix: 'P2',
        sdId: testSdId,
      });

      // Reorder in doc1
      doc1.reorderProjects([p2.id, p1.id]);

      // Sync to doc2
      const update = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update);

      const synced1 = doc2.extractProject(p1.id);
      const synced2 = doc2.extractProject(p2.id);

      expect(synced2!.order).toBe(0);
      expect(synced1!.order).toBe(1);
    });
  });

  describe('invariant snapshot and violation checks', () => {
    it('should return no violations when no snapshot exists (first load)', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      projectsDoc.createProject({ name: 'P1', slugPrefix: 'P1', sdId: testSdId });

      const violations = projectsDoc.checkInvariantViolations();
      expect(violations).toEqual([]);
    });

    it('should capture snapshot of current project IDs and modified timestamps', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const p1 = projectsDoc.createProject({ name: 'P1', slugPrefix: 'P1', sdId: testSdId });
      const p2 = projectsDoc.createProject({ name: 'P2', slugPrefix: 'P2', sdId: testSdId });

      projectsDoc.captureInvariantSnapshot();

      // After capturing, checking with same state should return no violations
      const violations = projectsDoc.checkInvariantViolations();
      expect(violations).toEqual([]);

      // Verify projects are still extractable (snapshot doesn't affect state)
      expect(projectsDoc.extractProject(p1.id)).not.toBeNull();
      expect(projectsDoc.extractProject(p2.id)).not.toBeNull();
    });

    it('should detect missing project ID after reload', () => {
      // Create doc with two projects, snapshot, then simulate reload with only one
      const projectsDoc = new ProjectsDoc(testSdId);
      const p1 = projectsDoc.createProject({ name: 'P1', slugPrefix: 'P1', sdId: testSdId });
      projectsDoc.createProject({ name: 'P2', slugPrefix: 'P2', sdId: testSdId });

      projectsDoc.captureInvariantSnapshot();

      // Simulate a corrupt reload: create a new doc with only one project
      const corruptDoc = new Y.Doc();
      const corruptProjects = corruptDoc.getMap('projects');
      corruptDoc.transact(() => {
        const projectMap = new Y.Map<unknown>();
        const metadataMap = new Y.Map<unknown>();
        metadataMap.set('id', p1.id);
        metadataMap.set('name', 'P1');
        metadataMap.set('slugPrefix', 'P1');
        metadataMap.set('sdId', testSdId);
        metadataMap.set('deleted', false);
        metadataMap.set('purged', false);
        metadataMap.set('created', Date.now());
        metadataMap.set('modified', Date.now());
        projectMap.set('metadata', metadataMap);
        projectMap.set('states', new Y.Array());
        projectMap.set('types', new Y.Array());
        projectMap.set('boards', new Y.Array());
        corruptProjects.set(p1.id, projectMap);
      });

      // NOTE: In real Yjs, applyUpdate is a CRDT merge, so it won't remove entries.
      // This test verifies the detection logic works when entries ARE somehow missing.
      // We test this by creating a fresh doc and transferring the snapshot.
      const freshDoc = new ProjectsDoc(testSdId);
      const fp1 = freshDoc.createProject({ name: 'P1', slugPrefix: 'P1', sdId: testSdId });
      freshDoc.createProject({ name: 'P2', slugPrefix: 'P2', sdId: testSdId });
      freshDoc.captureInvariantSnapshot();

      // Now delete directly from Y.Map to simulate corruption (bypassing CRDT safety)
      freshDoc.projects.delete(fp1.id);

      const violations = freshDoc.checkInvariantViolations();
      expect(violations.length).toBeGreaterThanOrEqual(1);

      const idViolation = violations.find((v) => v.type === 'id-missing');
      expect(idViolation).toBeDefined();
      expect(idViolation!.details).toContain(fp1.id);
    });

    it('should detect project count decrease', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const p1 = projectsDoc.createProject({ name: 'P1', slugPrefix: 'P1', sdId: testSdId });
      projectsDoc.createProject({ name: 'P2', slugPrefix: 'P2', sdId: testSdId });

      projectsDoc.captureInvariantSnapshot();

      // Remove a project entry directly to simulate data loss
      projectsDoc.projects.delete(p1.id);

      const violations = projectsDoc.checkInvariantViolations();
      const countViolation = violations.find((v) => v.type === 'count-decreased');
      expect(countViolation).toBeDefined();
      expect(countViolation!.details).toContain('2');
      expect(countViolation!.details).toContain('1');
    });

    it('should detect modified timestamp regression', () => {
      const projectsDoc = new ProjectsDoc(testSdId);

      // Create project with a known modified timestamp
      projectsDoc.createProjectFromData({
        id: 'proj-1',
        name: 'P1',
        slugPrefix: 'P1',
        sdId: testSdId,
        description: null,
        defaultFolderId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 5000,
        states: [],
        types: [],
        boards: [],
      });

      projectsDoc.captureInvariantSnapshot();

      // Simulate timestamp regression by directly modifying the Y.Map
      const projectMap = projectsDoc.projects.get('proj-1')!;
      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', 3000); // regressed from 5000 to 3000

      const violations = projectsDoc.checkInvariantViolations();
      const tsViolation = violations.find((v) => v.type === 'modified-regressed');
      expect(tsViolation).toBeDefined();
      expect(tsViolation!.details).toContain('proj-1');
      expect(tsViolation!.details).toContain('5000');
      expect(tsViolation!.details).toContain('3000');
    });

    it('should report multiple violations simultaneously', () => {
      const projectsDoc = new ProjectsDoc(testSdId);

      projectsDoc.createProjectFromData({
        id: 'proj-1',
        name: 'P1',
        slugPrefix: 'P1',
        sdId: testSdId,
        description: null,
        defaultFolderId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 5000,
        states: [],
        types: [],
        boards: [],
      });

      projectsDoc.createProjectFromData({
        id: 'proj-2',
        name: 'P2',
        slugPrefix: 'P2',
        sdId: testSdId,
        description: null,
        defaultFolderId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 8000,
        states: [],
        types: [],
        boards: [],
      });

      projectsDoc.captureInvariantSnapshot();

      // Delete one project AND regress timestamp on the other
      projectsDoc.projects.delete('proj-1');
      const projectMap = projectsDoc.projects.get('proj-2')!;
      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', 2000);

      const violations = projectsDoc.checkInvariantViolations();

      // Should have: count-decreased, id-missing, modified-regressed
      const types = violations.map((v) => v.type);
      expect(types).toContain('count-decreased');
      expect(types).toContain('id-missing');
      expect(types).toContain('modified-regressed');
      expect(violations.length).toBe(3);
    });

    it('should not report violations when projects are added (count increases)', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      projectsDoc.createProject({ name: 'P1', slugPrefix: 'P1', sdId: testSdId });

      projectsDoc.captureInvariantSnapshot();

      // Add a new project — this should be fine
      projectsDoc.createProject({ name: 'P2', slugPrefix: 'P2', sdId: testSdId });

      const violations = projectsDoc.checkInvariantViolations();
      expect(violations).toEqual([]);
    });

    it('should not report violations when modified timestamp advances', () => {
      const projectsDoc = new ProjectsDoc(testSdId);

      projectsDoc.createProjectFromData({
        id: 'proj-1',
        name: 'P1',
        slugPrefix: 'P1',
        sdId: testSdId,
        description: null,
        defaultFolderId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 5000,
        states: [],
        types: [],
        boards: [],
      });

      projectsDoc.captureInvariantSnapshot();

      // Advance the modified timestamp — this should be fine
      projectsDoc.updateProject('proj-1', { name: 'Updated P1' });

      const violations = projectsDoc.checkInvariantViolations();
      expect(violations).toEqual([]);
    });
  });

  describe('field visibility', () => {
    it('should return all fields as true by default for a new project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const visibility = projectsDoc.extractFieldVisibility(project.id);
      expect(visibility.slug).toBe(true);
      expect(visibility.typeBadge).toBe(true);
      expect(visibility.tags).toBe(true);
      expect(visibility.folderPath).toBe(true);
      expect(visibility.priority).toBe(true);
      expect(visibility.modifiedTime).toBe(true);
      expect(visibility.relationships).toBe(true);
      expect(visibility.discussion).toBe(true);
    });

    it('should set a field to false and extract it back', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.setFieldVisibility(project.id, 'priority', false);

      const visibility = projectsDoc.extractFieldVisibility(project.id);
      expect(visibility.priority).toBe(false);
      expect(visibility.slug).toBe(true);
    });

    it('should set multiple fields independently', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.setFieldVisibility(project.id, 'tags', false);
      projectsDoc.setFieldVisibility(project.id, 'discussion', false);
      projectsDoc.setFieldVisibility(project.id, 'relationships', false);

      const visibility = projectsDoc.extractFieldVisibility(project.id);
      expect(visibility.tags).toBe(false);
      expect(visibility.discussion).toBe(false);
      expect(visibility.relationships).toBe(false);
      expect(visibility.slug).toBe(true);
      expect(visibility.priority).toBe(true);
    });

    it('should re-enable a field after disabling', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const project = projectsDoc.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      projectsDoc.setFieldVisibility(project.id, 'slug', false);
      projectsDoc.setFieldVisibility(project.id, 'slug', true);

      const visibility = projectsDoc.extractFieldVisibility(project.id);
      expect(visibility.slug).toBe(true);
    });

    it('should merge fieldVisibility across two CRDT instances', () => {
      const doc1 = new ProjectsDoc(testSdId);
      const project = doc1.createProject({
        name: 'Test',
        slugPrefix: 'TEST',
        sdId: testSdId,
      });

      const update1 = Y.encodeStateAsUpdate(doc1.doc);
      const doc2 = new ProjectsDoc(testSdId);
      doc2.applyUpdate(update1);

      doc1.setFieldVisibility(project.id, 'priority', false);
      doc2.setFieldVisibility(project.id, 'tags', false);

      const update2 = Y.encodeStateAsUpdate(doc1.doc);
      doc2.applyUpdate(update2);
      const update3 = Y.encodeStateAsUpdate(doc2.doc);
      doc1.applyUpdate(update3);

      const vis1 = doc1.extractFieldVisibility(project.id);
      const vis2 = doc2.extractFieldVisibility(project.id);
      expect(vis1.priority).toBe(false);
      expect(vis1.tags).toBe(false);
      expect(vis2.priority).toBe(false);
      expect(vis2.tags).toBe(false);
    });

    it('should throw when setting field visibility on non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      expect(() => {
        projectsDoc.setFieldVisibility('non-existent', 'priority', false);
      }).toThrow('Project not found');
    });

    it('should return defaults for non-existent project', () => {
      const projectsDoc = new ProjectsDoc(testSdId);
      const visibility = projectsDoc.extractFieldVisibility('non-existent');
      expect(visibility.slug).toBe(true);
      expect(visibility.priority).toBe(true);
    });
  });
});
