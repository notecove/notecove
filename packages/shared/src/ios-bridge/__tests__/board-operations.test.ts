/**
 * Tests for iOS Bridge Board & Column CRUD Operations
 */

import { ProjectsDoc } from '../../crdt/projects-doc.js';
import { NoteDoc } from '../../crdt/note-doc.js';
import type { NoteMetadata } from '../../types.js';
import { createProjectsDoc, createProject, extractProjects } from '../project-operations.js';
import { openProjectsDocs, projectsVectorClocks, openNotes } from '../state.js';

// These will be implemented in Phase 3
import {
  addBoard,
  updateBoard,
  removeBoard,
  addBoardColumn,
  updateBoardColumn,
  removeBoardColumn,
  reorderBoardColumns,
} from '../project-operations.js';

import {
  updateTaskBoardPosition,
  removeTaskBoardPosition,
  extractTaskBoardPositions,
} from '../task-operations.js';

describe('Board CRUD Operations', () => {
  const TEST_SD_ID = 'test-sd-boards';
  const TEST_PROJECT_ID = 'project-board-test-001';

  beforeEach(() => {
    openProjectsDocs.clear();
    projectsVectorClocks.clear();

    // Create a project with initial states but no boards
    createProjectsDoc(TEST_SD_ID);
    createProject(
      TEST_SD_ID,
      TEST_PROJECT_ID,
      'Test Project',
      'tst',
      null, // description
      null, // defaultFolderId
      [
        { id: 'todo', name: 'To Do', color: '#6B7280', isTerminal: false, order: 0 },
        { id: 'doing', name: 'Doing', color: '#3B82F6', isTerminal: false, order: 1 },
        { id: 'done', name: 'Done', color: '#22C55E', isTerminal: true, order: 2 },
      ],
      [{ id: 'feature', name: 'Feature', icon: null, order: 0 }],
      []
    );
  });

  describe('addBoard', () => {
    it('should add a state-based board to a project and return update', () => {
      const result = addBoard(TEST_SD_ID, TEST_PROJECT_ID, {
        id: 'board-1',
        name: 'Main Board',
        boardType: 'state-based',
        columns: [
          { id: 'col-1', name: 'To Do', stateId: 'todo', color: '#6B7280', order: 0 },
          { id: 'col-2', name: 'Doing', stateId: 'doing', color: '#3B82F6', order: 1 },
          { id: 'col-3', name: 'Done', stateId: 'done', color: '#22C55E', order: 2 },
        ],
      });

      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(0);

      // Verify board exists in CRDT
      const projects = extractProjects(TEST_SD_ID);
      const project = projects.projects.find((p) => p.id === TEST_PROJECT_ID);
      expect(project!.boards).toHaveLength(1);
      expect(project!.boards[0]!.id).toBe('board-1');
      expect(project!.boards[0]!.name).toBe('Main Board');
      expect(project!.boards[0]!.boardType).toBe('state-based');
      expect(project!.boards[0]!.columns).toHaveLength(3);
    });

    it('should add a custom board to a project', () => {
      const result = addBoard(TEST_SD_ID, TEST_PROJECT_ID, {
        id: 'board-custom',
        name: 'Priority Board',
        boardType: 'custom',
        columns: [
          {
            id: 'col-high',
            name: 'High Priority',
            filter: '{"priorities":[4,5]}',
            color: '#EF4444',
            order: 0,
          },
          {
            id: 'col-low',
            name: 'Low Priority',
            filter: '{"priorities":[1,2,3]}',
            color: '#6B7280',
            order: 1,
          },
        ],
      });

      expect(typeof result).toBe('string');

      const projects = extractProjects(TEST_SD_ID);
      const project = projects.projects.find((p) => p.id === TEST_PROJECT_ID);
      expect(project!.boards).toHaveLength(1);
      expect(project!.boards[0]!.boardType).toBe('custom');
      expect(project!.boards[0]!.columns[0]!.filter).toBe('{"priorities":[4,5]}');
    });

    it('should throw if project not found', () => {
      expect(() =>
        addBoard(TEST_SD_ID, 'nonexistent', {
          id: 'board-x',
          name: 'X',
          boardType: 'state-based',
          columns: [],
        })
      ).toThrow('Project not found');
    });

    it('should throw if SD not open', () => {
      expect(() =>
        addBoard('bad-sd', TEST_PROJECT_ID, {
          id: 'board-x',
          name: 'X',
          boardType: 'state-based',
          columns: [],
        })
      ).toThrow('not open');
    });
  });

  describe('updateBoard', () => {
    beforeEach(() => {
      addBoard(TEST_SD_ID, TEST_PROJECT_ID, {
        id: 'board-1',
        name: 'Main Board',
        boardType: 'state-based',
        columns: [{ id: 'col-1', name: 'To Do', stateId: 'todo', order: 0 }],
      });
    });

    it('should update board name', () => {
      const result = updateBoard(TEST_SD_ID, TEST_PROJECT_ID, 'board-1', {
        name: 'Renamed Board',
      });

      expect(typeof result).toBe('string');

      const projects = extractProjects(TEST_SD_ID);
      const project = projects.projects.find((p) => p.id === TEST_PROJECT_ID);
      expect(project!.boards[0]!.name).toBe('Renamed Board');
    });

    it('should update board type', () => {
      updateBoard(TEST_SD_ID, TEST_PROJECT_ID, 'board-1', { boardType: 'custom' });

      const projects = extractProjects(TEST_SD_ID);
      const project = projects.projects.find((p) => p.id === TEST_PROJECT_ID);
      expect(project!.boards[0]!.boardType).toBe('custom');
    });

    it('should throw if SD not open', () => {
      expect(() => updateBoard('bad-sd', TEST_PROJECT_ID, 'board-1', { name: 'X' })).toThrow(
        'not open'
      );
    });
  });

  describe('removeBoard', () => {
    beforeEach(() => {
      addBoard(TEST_SD_ID, TEST_PROJECT_ID, {
        id: 'board-1',
        name: 'Main Board',
        boardType: 'state-based',
        columns: [],
      });
      addBoard(TEST_SD_ID, TEST_PROJECT_ID, {
        id: 'board-2',
        name: 'Secondary',
        boardType: 'custom',
        columns: [],
      });
    });

    it('should remove board by ID', () => {
      const result = removeBoard(TEST_SD_ID, TEST_PROJECT_ID, 'board-1');

      expect(typeof result).toBe('string');

      const projects = extractProjects(TEST_SD_ID);
      const project = projects.projects.find((p) => p.id === TEST_PROJECT_ID);
      expect(project!.boards).toHaveLength(1);
      expect(project!.boards[0]!.id).toBe('board-2');
    });

    it('should throw if SD not open', () => {
      expect(() => removeBoard('bad-sd', TEST_PROJECT_ID, 'board-1')).toThrow('not open');
    });
  });
});

describe('Column CRUD Operations', () => {
  const TEST_SD_ID = 'test-sd-columns';
  const TEST_PROJECT_ID = 'project-col-test-001';
  const TEST_BOARD_ID = 'board-1';

  beforeEach(() => {
    openProjectsDocs.clear();
    projectsVectorClocks.clear();

    createProjectsDoc(TEST_SD_ID);
    createProject(TEST_SD_ID, TEST_PROJECT_ID, 'Test Project', 'tst', null, null, [], [], []);
    addBoard(TEST_SD_ID, TEST_PROJECT_ID, {
      id: TEST_BOARD_ID,
      name: 'Main Board',
      boardType: 'state-based',
      columns: [
        { id: 'col-1', name: 'To Do', stateId: 'todo', color: '#6B7280', order: 0 },
        { id: 'col-2', name: 'Done', stateId: 'done', color: '#22C55E', order: 1 },
      ],
    });
  });

  describe('addBoardColumn', () => {
    it('should add a column to a board', () => {
      const result = addBoardColumn(TEST_SD_ID, TEST_PROJECT_ID, TEST_BOARD_ID, {
        id: 'col-3',
        name: 'In Progress',
        stateId: 'doing',
        color: '#3B82F6',
        order: 2,
      });

      expect(typeof result).toBe('string');

      const projects = extractProjects(TEST_SD_ID);
      const project = projects.projects.find((p) => p.id === TEST_PROJECT_ID);
      const board = project!.boards.find((b) => b.id === TEST_BOARD_ID);
      expect(board!.columns).toHaveLength(3);
      expect(board!.columns.find((c) => c.id === 'col-3')!.name).toBe('In Progress');
    });

    it('should throw if SD not open', () => {
      expect(() =>
        addBoardColumn('bad-sd', TEST_PROJECT_ID, TEST_BOARD_ID, {
          id: 'x',
          name: 'X',
          order: 0,
        })
      ).toThrow('not open');
    });
  });

  describe('updateBoardColumn', () => {
    it('should update column name and color', () => {
      const result = updateBoardColumn(TEST_SD_ID, TEST_PROJECT_ID, TEST_BOARD_ID, 'col-1', {
        name: 'Backlog',
        color: '#9333EA',
      });

      expect(typeof result).toBe('string');

      const projects = extractProjects(TEST_SD_ID);
      const project = projects.projects.find((p) => p.id === TEST_PROJECT_ID);
      const board = project!.boards.find((b) => b.id === TEST_BOARD_ID);
      const col = board!.columns.find((c) => c.id === 'col-1');
      expect(col!.name).toBe('Backlog');
      expect(col!.color).toBe('#9333EA');
    });
  });

  describe('removeBoardColumn', () => {
    it('should remove column by ID', () => {
      const result = removeBoardColumn(TEST_SD_ID, TEST_PROJECT_ID, TEST_BOARD_ID, 'col-1');

      expect(typeof result).toBe('string');

      const projects = extractProjects(TEST_SD_ID);
      const project = projects.projects.find((p) => p.id === TEST_PROJECT_ID);
      const board = project!.boards.find((b) => b.id === TEST_BOARD_ID);
      expect(board!.columns).toHaveLength(1);
      expect(board!.columns[0]!.id).toBe('col-2');
    });
  });

  describe('reorderBoardColumns', () => {
    it('should reorder columns by ID array', () => {
      const result = reorderBoardColumns(TEST_SD_ID, TEST_PROJECT_ID, TEST_BOARD_ID, [
        'col-2',
        'col-1',
      ]);

      expect(typeof result).toBe('string');

      const projects = extractProjects(TEST_SD_ID);
      const project = projects.projects.find((p) => p.id === TEST_PROJECT_ID);
      const board = project!.boards.find((b) => b.id === TEST_BOARD_ID);
      // After reorder, col-2 should have order 0, col-1 should have order 1
      const col1 = board!.columns.find((c) => c.id === 'col-1');
      const col2 = board!.columns.find((c) => c.id === 'col-2');
      expect(col2!.order).toBe(0);
      expect(col1!.order).toBe(1);
    });
  });
});

describe('Task Board Position Operations', () => {
  const TEST_SD_ID = 'test-sd-positions';
  const TEST_TASK_ID = '01hx2y4z6a8b0c2d4e6f8g0h2j';
  const TEST_PROJECT_ID = 'project-pos-test-001';

  beforeEach(() => {
    openNotes.clear();
    openProjectsDocs.clear();
    projectsVectorClocks.clear();

    // Create a task note
    const noteDoc = new NoteDoc(TEST_TASK_ID);
    const metadata: NoteMetadata = {
      id: TEST_TASK_ID,
      created: Date.now(),
      modified: Date.now(),
      sdId: TEST_SD_ID,
      folderId: null,
      deleted: false,
      pinned: false,
      isTask: true,
      title: 'Test Task',
      projectId: TEST_PROJECT_ID,
      stateId: 'todo',
      priority: 3,
      typeId: 'feature',
      parentTaskId: null,
      boardPositions: null,
      listPosition: null,
    };
    noteDoc.initializeNote(metadata);
    openNotes.set(TEST_TASK_ID, noteDoc);
  });

  describe('updateTaskBoardPosition', () => {
    it('should set a board position for a task', () => {
      const result = updateTaskBoardPosition(TEST_TASK_ID, 'board-1', 'col-1', 512);

      expect(result).toHaveProperty('updateBase64');
      expect(typeof result.updateBase64).toBe('string');
      expect(result.updateBase64.length).toBeGreaterThan(0);

      // Verify in the CRDT
      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toEqual({
        'board-1': { columnId: 'col-1', position: 512 },
      });
    });

    it('should update existing board position', () => {
      updateTaskBoardPosition(TEST_TASK_ID, 'board-1', 'col-1', 512);
      updateTaskBoardPosition(TEST_TASK_ID, 'board-1', 'col-2', 1024);

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toEqual({
        'board-1': { columnId: 'col-2', position: 1024 },
      });
    });

    it('should handle multiple boards', () => {
      updateTaskBoardPosition(TEST_TASK_ID, 'board-1', 'col-1', 512);
      updateTaskBoardPosition(TEST_TASK_ID, 'board-2', 'col-a', 1024);

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toEqual({
        'board-1': { columnId: 'col-1', position: 512 },
        'board-2': { columnId: 'col-a', position: 1024 },
      });
    });

    it('should throw if note not open', () => {
      expect(() => updateTaskBoardPosition('nonexistent', 'board-1', 'col-1', 512)).toThrow(
        'not open'
      );
    });
  });

  describe('removeTaskBoardPosition', () => {
    it('should remove a board position', () => {
      updateTaskBoardPosition(TEST_TASK_ID, 'board-1', 'col-1', 512);
      updateTaskBoardPosition(TEST_TASK_ID, 'board-2', 'col-a', 1024);

      const result = removeTaskBoardPosition(TEST_TASK_ID, 'board-1');

      expect(result).toHaveProperty('updateBase64');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toEqual({
        'board-2': { columnId: 'col-a', position: 1024 },
      });
    });

    it('should set boardPositions to null when removing last position', () => {
      updateTaskBoardPosition(TEST_TASK_ID, 'board-1', 'col-1', 512);
      removeTaskBoardPosition(TEST_TASK_ID, 'board-1');

      const noteDoc = openNotes.get(TEST_TASK_ID)!;
      const meta = noteDoc.getMetadata();
      expect(meta.boardPositions).toBeNull();
    });

    it('should not throw when removing non-existent position', () => {
      const result = removeTaskBoardPosition(TEST_TASK_ID, 'board-nonexistent');
      expect(result).toHaveProperty('updateBase64');
    });
  });

  describe('extractTaskBoardPositions', () => {
    it('should return empty object when no positions', () => {
      const positions = extractTaskBoardPositions(TEST_TASK_ID);
      expect(positions).toEqual({});
    });

    it('should return all board positions', () => {
      updateTaskBoardPosition(TEST_TASK_ID, 'board-1', 'col-1', 512);
      updateTaskBoardPosition(TEST_TASK_ID, 'board-2', 'col-a', 1024);

      const positions = extractTaskBoardPositions(TEST_TASK_ID);
      expect(positions).toEqual({
        'board-1': { columnId: 'col-1', position: 512 },
        'board-2': { columnId: 'col-a', position: 1024 },
      });
    });

    it('should throw if note not open', () => {
      expect(() => extractTaskBoardPositions('nonexistent')).toThrow('not open');
    });
  });
});

describe('Column sort (GH #54)', () => {
  const TEST_SD_ID = 'test-sd-column-sort';
  const TEST_PROJECT_ID = 'project-column-sort-001';

  beforeEach(() => {
    openProjectsDocs.clear();
    projectsVectorClocks.clear();
    createProjectsDoc(TEST_SD_ID);
    createProject(
      TEST_SD_ID,
      TEST_PROJECT_ID,
      'Sort Project',
      'srt',
      null,
      null,
      [{ id: 'todo', name: 'To Do', color: '#6B7280', isTerminal: false, order: 0 }],
      [],
      []
    );
  });

  const sort = JSON.stringify({ criteria: [{ key: 'priority', direction: 'asc' }] });
  const columnSort = (boardId: string, columnId: string): string | undefined => {
    const doc = openProjectsDocs.get(TEST_SD_ID);
    const board = doc?.extractBoards(TEST_PROJECT_ID).find((b) => b.id === boardId);
    return board?.columns.find((c) => c.id === columnId)?.sort;
  };

  beforeEach(() => {
    addBoard(TEST_SD_ID, TEST_PROJECT_ID, {
      id: 'sort-board',
      name: 'Sort',
      boardType: 'custom',
      columns: [{ id: 'sc-1', name: 'One', order: 0 }],
    });
  });

  it('addBoardColumn stores a sort', () => {
    addBoardColumn(TEST_SD_ID, TEST_PROJECT_ID, 'sort-board', {
      id: 'sc-2',
      name: 'Two',
      order: 1,
      sort,
    });
    expect(columnSort('sort-board', 'sc-2')).toBe(sort);
  });

  it('updateBoardColumn sets a sort, leaves it on other updates, and clears it with empty string', () => {
    updateBoardColumn(TEST_SD_ID, TEST_PROJECT_ID, 'sort-board', 'sc-1', { sort });
    expect(columnSort('sort-board', 'sc-1')).toBe(sort);

    updateBoardColumn(TEST_SD_ID, TEST_PROJECT_ID, 'sort-board', 'sc-1', { name: 'Renamed' });
    expect(columnSort('sort-board', 'sc-1')).toBe(sort);

    updateBoardColumn(TEST_SD_ID, TEST_PROJECT_ID, 'sort-board', 'sc-1', { sort: '' });
    expect(columnSort('sort-board', 'sc-1')).toBeUndefined();
  });

  it('extractProjects reports the sort of a column', () => {
    updateBoardColumn(TEST_SD_ID, TEST_PROJECT_ID, 'sort-board', 'sc-1', { sort });
    const { projects } = extractProjects(TEST_SD_ID);
    const column = projects
      .find((p) => p.id === TEST_PROJECT_ID)
      ?.boards.find((b) => b.id === 'sort-board')?.columns[0];
    expect(column?.sort).toBe(sort);
  });
});
