import { ProjectDoc } from '../project-doc.js';
import { DEFAULT_STATES, DEFAULT_TYPES } from '../../types/project-types.js';
import * as Y from 'yjs';

describe('ProjectDoc', () => {
  const testSdId = 'test-sd-id';
  const testSlugPrefix = 'testproj';

  describe('create', () => {
    it('should create a new project with defaults', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Test Project',
        slugPrefix: testSlugPrefix,
        sdId: testSdId,
      });

      const project = projectDoc.extractProject();
      expect(project.name).toBe('Test Project');
      expect(project.slugPrefix).toBe(testSlugPrefix);
      expect(project.sdId).toBe(testSdId);
      expect(project.deleted).toBe(false);
      expect(project.defaultFolderId).toBeNull();
      expect(typeof project.id).toBe('string');
      expect(project.id).toHaveLength(36); // UUID format

      const states = projectDoc.extractStates();
      expect(states).toHaveLength(DEFAULT_STATES.length);
      expect(states[0]!.id).toBe('todo');

      const types = projectDoc.extractTypes();
      expect(types).toHaveLength(DEFAULT_TYPES.length);
      expect(types[0]!.id).toBe('feature');
    });

    it('should create a project with custom states and types', () => {
      const customStates = [
        { id: 'open', name: 'Open', color: '#ff0000', isTerminal: false, order: 0 },
        { id: 'closed', name: 'Closed', color: '#00ff00', isTerminal: true, order: 1 },
      ];
      const customTypes = [{ id: 'task', name: 'Task', order: 0 }];

      const projectDoc = ProjectDoc.create({
        name: 'Custom Project',
        slugPrefix: 'custom',
        sdId: testSdId,
        states: customStates,
        types: customTypes,
      });

      const states = projectDoc.extractStates();
      expect(states).toHaveLength(2);
      expect(states[0]!.id).toBe('open');
      expect(states[1]!.id).toBe('closed');

      const types = projectDoc.extractTypes();
      expect(types).toHaveLength(1);
      expect(types[0]!.id).toBe('task');
    });

    it('should create a project with default folder', () => {
      const folderId = 'test-folder-id';
      const projectDoc = ProjectDoc.create({
        name: 'Project with Folder',
        slugPrefix: 'withfolder',
        sdId: testSdId,
        defaultFolderId: folderId,
      });

      const project = projectDoc.extractProject();
      expect(project.defaultFolderId).toBe(folderId);
    });
  });

  describe('hasMetadata', () => {
    it('should return true for initialized project', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
      });

      expect(projectDoc.hasMetadata()).toBe(true);
    });

    it('should return false for empty project', () => {
      const projectDoc = new ProjectDoc('test-id');
      expect(projectDoc.hasMetadata()).toBe(false);
    });
  });

  describe('getDefaultStateId', () => {
    it('should return first non-terminal state', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
      });

      const defaultStateId = projectDoc.getDefaultStateId();
      expect(defaultStateId).toBe('todo');
    });

    it('should return first state if all are terminal', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
        states: [{ id: 'done', name: 'Done', color: '#00ff00', isTerminal: true, order: 0 }],
      });

      const defaultStateId = projectDoc.getDefaultStateId();
      expect(defaultStateId).toBe('done');
    });
  });

  describe('updateProject', () => {
    it('should update project name', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Original Name',
        slugPrefix: 'test',
        sdId: testSdId,
      });

      projectDoc.updateProject({ name: 'New Name' });

      const project = projectDoc.extractProject();
      expect(project.name).toBe('New Name');
    });

    it('should update default folder', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
      });

      projectDoc.updateProject({ defaultFolderId: 'new-folder' });

      const project = projectDoc.extractProject();
      expect(project.defaultFolderId).toBe('new-folder');
    });

    it('should clear default folder with null', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
        defaultFolderId: 'some-folder',
      });

      projectDoc.updateProject({ defaultFolderId: null });

      const project = projectDoc.extractProject();
      expect(project.defaultFolderId).toBeNull();
    });
  });

  describe('markDeleted / markRestored', () => {
    it('should mark project as deleted', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
      });

      projectDoc.markDeleted();

      const project = projectDoc.extractProject();
      expect(project.deleted).toBe(true);
    });

    it('should restore deleted project', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
      });

      projectDoc.markDeleted();
      projectDoc.markRestored();

      const project = projectDoc.extractProject();
      expect(project.deleted).toBe(false);
    });
  });

  describe('state mutations', () => {
    let projectDoc: ProjectDoc;

    beforeEach(() => {
      projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
      });
    });

    it('should add a new state', () => {
      projectDoc.addState({
        id: 'review',
        name: 'In Review',
        color: '#ffcc00',
        isTerminal: false,
        order: 10,
      });

      const states = projectDoc.extractStates();
      const reviewState = states.find((s) => s.id === 'review');
      expect(reviewState).toBeDefined();
      expect(reviewState!.name).toBe('In Review');
    });

    it('should update an existing state', () => {
      projectDoc.updateState('todo', { name: 'To Do (Updated)', color: '#0000ff' });

      const states = projectDoc.extractStates();
      const todoState = states.find((s) => s.id === 'todo');
      expect(todoState!.name).toBe('To Do (Updated)');
      expect(todoState!.color).toBe('#0000ff');
    });

    it('should remove a state', () => {
      const initialCount = projectDoc.extractStates().length;
      projectDoc.removeState('doing');

      const states = projectDoc.extractStates();
      expect(states).toHaveLength(initialCount - 1);
      expect(states.find((s) => s.id === 'doing')).toBeUndefined();
    });

    it('should reorder states', () => {
      projectDoc.reorderStates(['done', 'doing', 'todo']);

      const states = projectDoc.extractStates();
      expect(states[0]!.id).toBe('done');
      expect(states[1]!.id).toBe('doing');
      expect(states[2]!.id).toBe('todo');
    });
  });

  describe('type mutations', () => {
    let projectDoc: ProjectDoc;

    beforeEach(() => {
      projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
      });
    });

    it('should add a new type', () => {
      projectDoc.addType({
        id: 'epic',
        name: 'Epic',
        icon: 'epic-icon',
        order: 10,
      });

      const types = projectDoc.extractTypes();
      const epicType = types.find((t) => t.id === 'epic');
      expect(epicType).toBeDefined();
      expect(epicType!.name).toBe('Epic');
      expect(epicType!.icon).toBe('epic-icon');
    });

    it('should update an existing type', () => {
      projectDoc.updateType('feature', { name: 'Feature Request', icon: 'star' });

      const types = projectDoc.extractTypes();
      const featureType = types.find((t) => t.id === 'feature');
      expect(featureType!.name).toBe('Feature Request');
      expect(featureType!.icon).toBe('star');
    });

    it('should remove a type', () => {
      const initialCount = projectDoc.extractTypes().length;
      projectDoc.removeType('chore');

      const types = projectDoc.extractTypes();
      expect(types).toHaveLength(initialCount - 1);
      expect(types.find((t) => t.id === 'chore')).toBeUndefined();
    });

    it('should reorder types', () => {
      projectDoc.reorderTypes(['chore', 'bug', 'feature']);

      const types = projectDoc.extractTypes();
      expect(types[0]!.id).toBe('chore');
      expect(types[1]!.id).toBe('bug');
      expect(types[2]!.id).toBe('feature');
    });
  });

  describe('board mutations', () => {
    let projectDoc: ProjectDoc;

    beforeEach(() => {
      projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
      });
    });

    it('should add a state-based board', () => {
      projectDoc.addBoard({
        id: 'main-board',
        name: 'Main Board',
        boardType: 'state-based',
        columns: [
          { id: 'col-todo', name: 'To Do', stateId: 'todo', order: 0 },
          { id: 'col-doing', name: 'Doing', stateId: 'doing', order: 1 },
          { id: 'col-done', name: 'Done', stateId: 'done', order: 2 },
        ],
      });

      const boards = projectDoc.extractBoards();
      expect(boards).toHaveLength(1);
      expect(boards[0]!.name).toBe('Main Board');
      expect(boards[0]!.boardType).toBe('state-based');
      expect(boards[0]!.columns).toHaveLength(3);
    });

    it('should add a custom board with filters', () => {
      projectDoc.addBoard({
        id: 'priority-board',
        name: 'High Priority',
        boardType: 'custom',
        columns: [{ id: 'col-high', name: 'High', filter: '{"priority": 5}', order: 0 }],
      });

      const boards = projectDoc.extractBoards();
      const priorityBoard = boards.find((b) => b.id === 'priority-board');
      expect(priorityBoard).toBeDefined();
      expect(priorityBoard!.columns[0]!.filter).toBe('{"priority": 5}');
    });

    it('should update a board', () => {
      projectDoc.addBoard({
        id: 'test-board',
        name: 'Test Board',
        boardType: 'state-based',
        columns: [],
      });

      projectDoc.updateBoard('test-board', { name: 'Updated Board' });

      const boards = projectDoc.extractBoards();
      expect(boards[0]!.name).toBe('Updated Board');
    });

    it('should remove a board', () => {
      projectDoc.addBoard({
        id: 'board-to-remove',
        name: 'Board to Remove',
        boardType: 'state-based',
        columns: [],
      });

      projectDoc.removeBoard('board-to-remove');

      const boards = projectDoc.extractBoards();
      expect(boards).toHaveLength(0);
    });
  });

  describe('column mutations', () => {
    let projectDoc: ProjectDoc;

    beforeEach(() => {
      projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
      });
      // Add a board to test column operations
      projectDoc.addBoard({
        id: 'test-board',
        name: 'Test Board',
        boardType: 'state-based',
        columns: [
          { id: 'col-1', name: 'Column 1', stateId: 'todo', order: 0, color: '#ff0000' },
          { id: 'col-2', name: 'Column 2', stateId: 'doing', order: 1 },
        ],
      });
    });

    it('should add a column to a board', () => {
      projectDoc.addColumn('test-board', {
        id: 'col-3',
        name: 'Column 3',
        stateId: 'done',
        order: 2,
        color: '#00ff00',
      });

      const boards = projectDoc.extractBoards();
      const board = boards.find((b) => b.id === 'test-board');
      expect(board!.columns).toHaveLength(3);
      const newColumn = board!.columns.find((c) => c.id === 'col-3');
      expect(newColumn).toBeDefined();
      expect(newColumn!.name).toBe('Column 3');
      expect(newColumn!.stateId).toBe('done');
      expect(newColumn!.color).toBe('#00ff00');
    });

    it('should add a column with filter for custom boards', () => {
      projectDoc.addBoard({
        id: 'custom-board',
        name: 'Custom Board',
        boardType: 'custom',
        columns: [],
      });

      projectDoc.addColumn('custom-board', {
        id: 'filter-col',
        name: 'High Priority',
        filter: '{"priority": 5}',
        order: 0,
      });

      const boards = projectDoc.extractBoards();
      const board = boards.find((b) => b.id === 'custom-board');
      expect(board!.columns[0]!.filter).toBe('{"priority": 5}');
    });

    it('should update a column', () => {
      projectDoc.updateColumn('test-board', 'col-1', {
        name: 'Updated Column',
        color: '#0000ff',
      });

      const boards = projectDoc.extractBoards();
      const board = boards.find((b) => b.id === 'test-board');
      const column = board!.columns.find((c) => c.id === 'col-1');
      expect(column!.name).toBe('Updated Column');
      expect(column!.color).toBe('#0000ff');
      // stateId should remain unchanged
      expect(column!.stateId).toBe('todo');
    });

    it('should remove a column', () => {
      projectDoc.removeColumn('test-board', 'col-1');

      const boards = projectDoc.extractBoards();
      const board = boards.find((b) => b.id === 'test-board');
      expect(board!.columns).toHaveLength(1);
      expect(board!.columns.find((c) => c.id === 'col-1')).toBeUndefined();
      expect(board!.columns.find((c) => c.id === 'col-2')).toBeDefined();
    });

    it('should reorder columns', () => {
      projectDoc.addColumn('test-board', {
        id: 'col-3',
        name: 'Column 3',
        stateId: 'done',
        order: 2,
      });

      // Reorder: 3, 1, 2
      projectDoc.reorderColumns('test-board', ['col-3', 'col-1', 'col-2']);

      const boards = projectDoc.extractBoards();
      const board = boards.find((b) => b.id === 'test-board');
      // Columns are sorted by order when extracted
      expect(board!.columns[0]!.id).toBe('col-3');
      expect(board!.columns[1]!.id).toBe('col-1');
      expect(board!.columns[2]!.id).toBe('col-2');
    });

    it('should not affect other boards when modifying columns', () => {
      projectDoc.addBoard({
        id: 'other-board',
        name: 'Other Board',
        boardType: 'state-based',
        columns: [{ id: 'other-col', name: 'Other Column', order: 0 }],
      });

      projectDoc.removeColumn('test-board', 'col-1');

      const boards = projectDoc.extractBoards();
      const otherBoard = boards.find((b) => b.id === 'other-board');
      expect(otherBoard!.columns).toHaveLength(1);
    });
  });

  describe('serialization', () => {
    it('should encode and decode state', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Serialize Test',
        slugPrefix: 'serial',
        sdId: testSdId,
      });

      projectDoc.addState({
        id: 'custom',
        name: 'Custom State',
        color: '#123456',
        isTerminal: false,
        order: 10,
      });

      const update = projectDoc.encodeStateAsUpdate();

      // Create new doc and apply update
      const projectId = projectDoc.extractProject().id;
      const newProjectDoc = ProjectDoc.fromUpdate(projectId, update);

      const project = newProjectDoc.extractProject();
      expect(project.name).toBe('Serialize Test');
      expect(project.slugPrefix).toBe('serial');

      const states = newProjectDoc.extractStates();
      expect(states.find((s) => s.id === 'custom')).toBeDefined();
    });

    it('should merge updates from different instances', () => {
      // Create two independent ProjectDocs from the same initial state
      const original = ProjectDoc.create({
        name: 'Merge Test',
        slugPrefix: 'merge',
        sdId: testSdId,
      });

      const projectId = original.extractProject().id;
      const update = original.encodeStateAsUpdate();

      const doc1 = ProjectDoc.fromUpdate(projectId, update);
      const doc2 = ProjectDoc.fromUpdate(projectId, update);

      // Make different changes
      doc1.addState({ id: 'state1', name: 'State 1', color: '#111', isTerminal: false, order: 10 });
      doc2.addState({ id: 'state2', name: 'State 2', color: '#222', isTerminal: false, order: 11 });

      // Merge doc2 changes into doc1
      const doc2Update = doc2.encodeStateAsUpdate();
      doc1.applyUpdate(doc2Update);

      // Both states should exist
      const states = doc1.extractStates();
      expect(states.find((s) => s.id === 'state1')).toBeDefined();
      expect(states.find((s) => s.id === 'state2')).toBeDefined();
    });
  });

  describe('destroy', () => {
    it('should destroy the underlying Yjs doc', () => {
      const projectDoc = ProjectDoc.create({
        name: 'Test',
        slugPrefix: 'test',
        sdId: testSdId,
      });

      projectDoc.destroy();

      // After destroy, the doc should be destroyed
      expect(projectDoc.doc.isDestroyed).toBe(true);
    });
  });
});
