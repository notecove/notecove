/**
 * KanbanBoard Component Tests
 */

import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { KanbanBoard } from '../KanbanBoard';
import type { KanbanColumnConfig } from '../KanbanColumn';
import type { TaskCache } from '../../../types/electron';

// Mock useStorageDirectories hook
const mockGetSdName = jest.fn().mockReturnValue(undefined);
const mockGetAllFolders = jest.fn().mockReturnValue([]);
jest.mock('../../../contexts/StorageDirectoryContext', () => ({
  useStorageDirectories: () => ({
    getSdName: mockGetSdName,
    getAllFolders: mockGetAllFolders,
  }),
}));

const noop = () => {};

// Mock electronAPI for useNoteTags hook
const mockElectronAPI = {
  note: {
    onUpdated: jest.fn().mockReturnValue(noop),
    onMetadataUpdated: jest.fn().mockReturnValue(noop),
    onTitleUpdated: jest.fn().mockReturnValue(noop),
    onExternalUpdate: jest.fn().mockReturnValue(noop),
  },
  tag: {
    getForNotes: jest.fn().mockResolvedValue({}),
  },
};

Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

// Wrapper component with DndProvider
const DndWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <DndProvider backend={HTML5Backend}>{children}</DndProvider>
);

// Valid UUIDs for testing
const MOCK_UUIDS = {
  board: '550e8400-e29b-41d4-a716-446655440000',
  task1: '550e8400-e29b-41d4-a716-446655440001',
  task2: '550e8400-e29b-41d4-a716-446655440002',
  task3: '550e8400-e29b-41d4-a716-446655440003',
  project: '550e8400-e29b-41d4-a716-446655440010',
  state1: '550e8400-e29b-41d4-a716-446655440020',
  state2: '550e8400-e29b-41d4-a716-446655440021',
  state3: '550e8400-e29b-41d4-a716-446655440022',
  col1: '550e8400-e29b-41d4-a716-446655440030',
  col2: '550e8400-e29b-41d4-a716-446655440031',
  col3: '550e8400-e29b-41d4-a716-446655440032',
};

// Mock board configuration
const createMockBoard = (
  overrides: Partial<{
    id: string;
    name: string;
    boardType: 'state-based' | 'custom';
    columns: KanbanColumnConfig[];
  }> = {}
) => ({
  id: MOCK_UUIDS.board,
  name: 'Main Board',
  boardType: 'state-based' as const,
  columns: [
    { id: MOCK_UUIDS.col1, name: 'To Do', stateId: MOCK_UUIDS.state1, color: '#888888', order: 0 },
    { id: MOCK_UUIDS.col2, name: 'Doing', stateId: MOCK_UUIDS.state2, color: '#3B82F6', order: 1 },
    { id: MOCK_UUIDS.col3, name: 'Done', stateId: MOCK_UUIDS.state3, color: '#22C55E', order: 2 },
  ],
  ...overrides,
});

// Mock states
const mockStates = [
  { id: MOCK_UUIDS.state1, name: 'To Do', color: '#888888', isTerminal: false, order: 0 },
  { id: MOCK_UUIDS.state2, name: 'Doing', color: '#3B82F6', isTerminal: false, order: 1 },
  { id: MOCK_UUIDS.state3, name: 'Done', color: '#22C55E', isTerminal: true, order: 2 },
];

// Mock task
const createMockTask = (overrides: Partial<TaskCache> = {}): TaskCache => ({
  id: MOCK_UUIDS.task1,
  projectId: MOCK_UUIDS.project,
  title: 'Test Task',
  sdId: 'default-sd',
  folderId: null,
  stateId: MOCK_UUIDS.state1,
  priority: 3,
  typeNames: [],
  typeIds: [],
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  modified: Date.now(),
  deleted: false,
  pinned: false,
  created: Date.now(),
  parentTaskId: null,
  position: null,
  listPosition: null,
  folderListPosition: null,

  assigneeId: null,
  contentPreview: '',
  stateName: 'To Do',
  stateColor: '#888888',
  isTerminal: false,
  typeId: null,
  projectSlugPrefix: 'proj',
  slug: {
    full: 'proj-550:e8400-e29b-41d4-a716-446655440001',
    short: 'proj-550',
    uniquePrefix: '550',
    rest: 'e8400-e29b-41d4-a716-446655440001',
  },
  ...overrides,
});

describe('KanbanBoard', () => {
  const defaultProps = {
    board: createMockBoard(),
    tasks: [] as TaskCache[],
    states: mockStates,
    projectSlugPrefix: 'proj',
    projectId: MOCK_UUIDS.project,
    selectedTaskId: null,
    onTaskClick: jest.fn(),
    onTaskStateChange: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    // Restore mock implementations cleared by clearAllMocks
    mockElectronAPI.note.onUpdated.mockReturnValue(noop);
    mockElectronAPI.note.onTitleUpdated.mockReturnValue(noop);
    mockElectronAPI.note.onExternalUpdate.mockReturnValue(noop);
    mockElectronAPI.tag.getForNotes.mockResolvedValue({});
  });

  it('renders all columns', () => {
    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} />
      </DndWrapper>
    );

    expect(screen.getByText('To Do')).toBeInTheDocument();
    expect(screen.getByText('Doing')).toBeInTheDocument();
    expect(screen.getByText('Done')).toBeInTheDocument();
  });

  it('Alt+ArrowRight on a card changes its state to the next column and announces it', async () => {
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, title: 'Move me', stateId: MOCK_UUIDS.state1 }),
    ];
    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    fireEvent.keyDown(screen.getByRole('button', { name: /Move me/ }), {
      key: 'ArrowRight',
      altKey: true,
    });

    expect(defaultProps.onTaskStateChange).toHaveBeenCalledWith(
      MOCK_UUIDS.task1,
      MOCK_UUIDS.state2
    );
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Moved Move me to Doing');
    });
  });

  it('does not announce or steal focus later when a keyboard move fails', async () => {
    const onTaskStateChange = jest.fn().mockRejectedValue(new Error('boom'));
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, title: 'Fails', stateId: MOCK_UUIDS.state1 }),
      createMockTask({ id: MOCK_UUIDS.task2, title: 'Other', stateId: MOCK_UUIDS.state1 }),
    ];
    const { rerender } = render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={tasks} onTaskStateChange={onTaskStateChange} />
      </DndWrapper>
    );
    const other = screen.getByRole('button', { name: /Other/ });
    fireEvent.keyDown(screen.getByRole('button', { name: /Fails/ }), {
      key: 'ArrowRight',
      altKey: true,
    });
    await waitFor(() => {
      expect(onTaskStateChange).toHaveBeenCalled();
    });
    other.focus();

    // An unrelated update arrives later; focus must stay where the user put it
    rerender(
      <DndWrapper>
        <KanbanBoard
          {...defaultProps}
          tasks={tasks.map((t) => ({ ...t }))}
          onTaskStateChange={onTaskStateChange}
        />
      </DndWrapper>
    );
    expect(other).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('');
    errorSpy.mockRestore();
  });

  it('Alt+ArrowLeft in the first column does nothing', () => {
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, title: 'Stay put', stateId: MOCK_UUIDS.state1 }),
    ];
    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );
    fireEvent.keyDown(screen.getByRole('button', { name: /Stay put/ }), {
      key: 'ArrowLeft',
      altKey: true,
    });
    expect(defaultProps.onTaskStateChange).not.toHaveBeenCalled();
  });

  it('renders empty state message when no columns', () => {
    const board = createMockBoard({ columns: [] });
    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} board={board} />
      </DndWrapper>
    );

    expect(screen.getByText('No columns configured for this board')).toBeInTheDocument();
  });

  it('displays task count in column headers', () => {
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, stateId: MOCK_UUIDS.state1 }),
      createMockTask({ id: MOCK_UUIDS.task2, stateId: MOCK_UUIDS.state1 }),
      createMockTask({ id: MOCK_UUIDS.task3, stateId: MOCK_UUIDS.state2 }),
    ];

    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    // To Do column should show 2 tasks
    expect(screen.getByText('2')).toBeInTheDocument();
    // Doing column should show 1 task
    expect(screen.getByText('1')).toBeInTheDocument();
    // Done column should show 0 tasks
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  it('groups tasks by stateId into correct columns', () => {
    const tasks = [
      createMockTask({ id: MOCK_UUIDS.task1, title: 'Task in To Do', stateId: MOCK_UUIDS.state1 }),
      createMockTask({ id: MOCK_UUIDS.task2, title: 'Task in Doing', stateId: MOCK_UUIDS.state2 }),
      createMockTask({ id: MOCK_UUIDS.task3, title: 'Task in Done', stateId: MOCK_UUIDS.state3 }),
    ];

    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    expect(screen.getByText('Task in To Do')).toBeInTheDocument();
    expect(screen.getByText('Task in Doing')).toBeInTheDocument();
    expect(screen.getByText('Task in Done')).toBeInTheDocument();
  });

  it('sorts pinned tasks before unpinned within state-based columns', () => {
    const now = Date.now();
    const tasks = [
      createMockTask({
        id: MOCK_UUIDS.task1,
        title: 'Unpinned Recent',
        stateId: MOCK_UUIDS.state1,
        pinned: false,
        modified: now,
      }),
      createMockTask({
        id: MOCK_UUIDS.task2,
        title: 'Pinned Old',
        stateId: MOCK_UUIDS.state1,
        pinned: true,
        modified: now - 5000,
      }),
      createMockTask({
        id: MOCK_UUIDS.task3,
        title: 'Unpinned Old',
        stateId: MOCK_UUIDS.state1,
        pinned: false,
        modified: now - 3000,
      }),
    ];

    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    // Get all task cards in DOM order
    const cards = screen.getAllByTestId(/^task-card-/);
    expect(cards).toHaveLength(3);
    // Pinned task first, despite being oldest
    expect(cards[0]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task2}`);
    // Then unpinned sorted by modified desc
    expect(cards[1]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task1}`);
    expect(cards[2]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task3}`);
  });

  it('excludes deleted tasks', () => {
    const tasks = [
      createMockTask({
        id: MOCK_UUIDS.task1,
        title: 'Active Task',
        stateId: MOCK_UUIDS.state1,
        deleted: false,
      }),
      createMockTask({
        id: MOCK_UUIDS.task2,
        title: 'Deleted Task',
        stateId: MOCK_UUIDS.state1,
        deleted: true,
      }),
    ];

    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={tasks} />
      </DndWrapper>
    );

    expect(screen.getByText('Active Task')).toBeInTheDocument();
    expect(screen.queryByText('Deleted Task')).not.toBeInTheDocument();
  });

  it('sorts columns by order', () => {
    const board = createMockBoard({
      columns: [
        {
          id: MOCK_UUIDS.col3,
          name: 'Done',
          stateId: MOCK_UUIDS.state3,
          color: '#22C55E',
          order: 2,
        },
        {
          id: MOCK_UUIDS.col1,
          name: 'To Do',
          stateId: MOCK_UUIDS.state1,
          color: '#888888',
          order: 0,
        },
        {
          id: MOCK_UUIDS.col2,
          name: 'Doing',
          stateId: MOCK_UUIDS.state2,
          color: '#3B82F6',
          order: 1,
        },
      ],
    });

    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} board={board} />
      </DndWrapper>
    );

    const columnHeaders = screen.getAllByRole('heading', { level: 3 });
    // Should be sorted by order: To Do, Doing, Done (h3 column headings)
    const columnTexts = columnHeaders.map((h) => h.textContent);
    expect(columnTexts).toEqual(['To Do', 'Doing', 'Done']);
  });

  it('shows "No tasks" when column is empty', () => {
    render(
      <DndWrapper>
        <KanbanBoard {...defaultProps} tasks={[]} />
      </DndWrapper>
    );

    // All three columns should show "No tasks"
    expect(screen.getAllByText('No tasks')).toHaveLength(3);
  });

  describe('folder path display', () => {
    it('displays folder path on task cards when folder data is available', () => {
      mockGetAllFolders.mockReturnValue([
        { id: 'folder-1', name: 'Projects', parentId: null },
        { id: 'folder-2', name: 'Work', parentId: 'folder-1' },
      ]);

      const tasks = [
        createMockTask({
          id: MOCK_UUIDS.task1,
          title: 'Task with folder',
          stateId: MOCK_UUIDS.state1,
          folderId: 'folder-2',
        }),
      ];

      render(
        <DndWrapper>
          <KanbanBoard {...defaultProps} tasks={tasks} />
        </DndWrapper>
      );

      expect(screen.getByText('Task with folder')).toBeInTheDocument();
      expect(screen.getByText('Projects / Work')).toBeInTheDocument();
    });

    it('does not display folder path for root tasks', () => {
      mockGetAllFolders.mockReturnValue([]);

      const tasks = [
        createMockTask({
          id: MOCK_UUIDS.task1,
          title: 'Root task',
          stateId: MOCK_UUIDS.state1,
          folderId: null,
        }),
      ];

      render(
        <DndWrapper>
          <KanbanBoard {...defaultProps} tasks={tasks} />
        </DndWrapper>
      );

      expect(screen.getByText('Root task')).toBeInTheDocument();
      expect(screen.queryByTestId('FolderIcon')).not.toBeInTheDocument();
    });
  });

  describe('custom boards with filters', () => {
    const customBoard = createMockBoard({
      boardType: 'custom',
      columns: [
        {
          id: MOCK_UUIDS.col1,
          name: 'High Priority',
          filter: '{"priorities": [1, 2]}',
          color: '#EF4444',
          order: 0,
        },
        {
          id: MOCK_UUIDS.col2,
          name: 'Blocked',
          filter: '{"hasBlockers": true}',
          color: '#F97316',
          order: 1,
        },
        {
          id: MOCK_UUIDS.col3,
          name: 'All Others',
          // No filter means matches all tasks
          color: '#888888',
          order: 2,
        },
      ],
    });

    it('filters tasks by priority', () => {
      const highPriorityTask = createMockTask({
        id: MOCK_UUIDS.task1,
        title: 'High Priority Task',
        priority: 1,
      });
      const normalTask = createMockTask({
        id: MOCK_UUIDS.task2,
        title: 'Normal Task',
        priority: 3,
      });

      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            board={customBoard}
            tasks={[highPriorityTask, normalTask]}
          />
        </DndWrapper>
      );

      // High priority task should be in first column
      expect(screen.getByText('High Priority Task')).toBeInTheDocument();
      // Normal task should be in "All Others" column (third)
      expect(screen.getByText('Normal Task')).toBeInTheDocument();
    });

    it('filters tasks by blockerFilter (has-uncompleted)', () => {
      const blockedTask = createMockTask({
        id: MOCK_UUIDS.task1,
        title: 'Blocked Task',
        priority: 3,
        hasUncompletedBlockers: true,
      });

      render(
        <DndWrapper>
          <KanbanBoard {...defaultProps} board={customBoard} tasks={[blockedTask]} />
        </DndWrapper>
      );

      // Blocked task should appear (in the Blocked column)
      expect(screen.getByText('Blocked Task')).toBeInTheDocument();
    });

    it('task appears in first matching column only when scores are equal', () => {
      // A task with priority 1 (highest) AND blockers should appear in High Priority (first by order)
      // Both columns have score 1, so first column wins
      const dualTask = createMockTask({
        id: MOCK_UUIDS.task1,
        title: 'Priority and Blocked',
        priority: 1,
        hasUncompletedBlockers: true,
      });

      render(
        <DndWrapper>
          <KanbanBoard {...defaultProps} board={customBoard} tasks={[dualTask]} />
        </DndWrapper>
      );

      // Should only appear once (in High Priority column)
      expect(screen.getAllByText('Priority and Blocked')).toHaveLength(1);
    });

    it('task goes to most specific matching column (highest score wins)', () => {
      // Board: "All" (no filter, score 0), "High Priority" (filter, score 1)
      // A high-priority task should go to "High Priority" not "All"
      const boardWithAllFirst = createMockBoard({
        boardType: 'custom',
        columns: [
          {
            id: MOCK_UUIDS.col1,
            name: 'All Tasks',
            // No filter means matches all tasks with score 0
            color: '#888888',
            order: 0,
          },
          {
            id: MOCK_UUIDS.col2,
            name: 'High Priority',
            filter: '{"priorities": [1, 2]}',
            color: '#EF4444',
            order: 1,
          },
          {
            id: MOCK_UUIDS.col3,
            name: 'Blocked',
            filter: '{"hasBlockers": true}',
            color: '#F97316',
            order: 2,
          },
        ],
      });

      const highPriorityTask = createMockTask({
        id: MOCK_UUIDS.task1,
        title: 'Important Task',
        priority: 1,
        hasUncompletedBlockers: false,
      });
      const blockedTask = createMockTask({
        id: MOCK_UUIDS.task2,
        title: 'Blocked Task',
        priority: 3,
        hasUncompletedBlockers: true,
      });
      const normalTask = createMockTask({
        id: MOCK_UUIDS.task3,
        title: 'Regular Task',
        priority: 3,
        hasUncompletedBlockers: false,
      });

      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            board={boardWithAllFirst}
            tasks={[highPriorityTask, blockedTask, normalTask]}
          />
        </DndWrapper>
      );

      // All three tasks should appear once
      expect(screen.getAllByText('Important Task')).toHaveLength(1);
      expect(screen.getAllByText('Blocked Task')).toHaveLength(1);
      expect(screen.getAllByText('Regular Task')).toHaveLength(1);

      // Check that task counts are correct:
      // "All Tasks" should have 1 (Regular Task, score 0)
      // "High Priority" should have 1 (Important Task, score 1)
      // "Blocked" should have 1 (Blocked Task, score 1)
      const counts = screen.getAllByText(/^[0-3]$/);
      // Sort counts by their parent column order
      expect(counts.map((c) => c.textContent)).toEqual(['1', '1', '1']);
    });

    it('pinned tasks float to top within custom board columns', () => {
      const customBoard = createMockBoard({
        boardType: 'custom',
        columns: [
          {
            id: MOCK_UUIDS.col1,
            name: 'All',
            color: '#888888',
            order: 0,
          },
        ],
      });

      const now = Date.now();
      const unpinnedOlder = createMockTask({
        id: MOCK_UUIDS.task1,
        title: 'Unpinned Older',
        pinned: false,
        modified: now - 2000,
      });
      const pinnedTask = createMockTask({
        id: MOCK_UUIDS.task2,
        title: 'Pinned Task',
        pinned: true,
        modified: now - 3000, // older but pinned
      });
      const unpinnedNewer = createMockTask({
        id: MOCK_UUIDS.task3,
        title: 'Unpinned Newer',
        pinned: false,
        modified: now,
      });

      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            board={customBoard}
            tasks={[unpinnedOlder, pinnedTask, unpinnedNewer]}
          />
        </DndWrapper>
      );

      // Get all task cards by data-testid, in DOM order
      const cards = screen.getAllByTestId(/^task-card-/);
      expect(cards).toHaveLength(3);
      // Pinned task should be first despite being older
      expect(cards[0]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task2}`);
      // Unpinned tasks sorted by modified (newer first)
      expect(cards[1]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task3}`);
      expect(cards[2]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task1}`);
    });

    it('tasks go to Done column when isTerminal matches instead of All', () => {
      // Simulate the "Ad Hoc" board scenario
      const adHocBoard = createMockBoard({
        boardType: 'custom',
        columns: [
          {
            id: MOCK_UUIDS.col1,
            name: 'All',
            // No filter - matches all with score 0
            color: '#888888',
            order: 0,
          },
          {
            id: MOCK_UUIDS.col2,
            name: 'Has Blocker',
            filter: '{"hasBlockers": true}',
            color: '#F97316',
            order: 1,
          },
          {
            id: MOCK_UUIDS.col3,
            name: 'Done',
            filter: '{"isTerminal": true}',
            color: '#22C55E',
            order: 2,
          },
        ],
      });

      // Create states including a terminal state
      const statesWithDone = [
        ...mockStates,
        { id: 'done-state', name: 'Done', color: '#22C55E', isTerminal: true, order: 3 },
      ];

      const doneTask = createMockTask({
        id: MOCK_UUIDS.task1,
        title: 'Completed Task',
        stateId: 'done-state', // Terminal state
        priority: 3,
        hasUncompletedBlockers: false,
      });
      const activeTask = createMockTask({
        id: MOCK_UUIDS.task2,
        title: 'Active Task',
        stateId: MOCK_UUIDS.state1, // Non-terminal
        priority: 3,
        hasUncompletedBlockers: false,
      });

      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            board={adHocBoard}
            states={statesWithDone}
            tasks={[doneTask, activeTask]}
          />
        </DndWrapper>
      );

      // Both tasks should appear exactly once
      expect(screen.getAllByText('Completed Task')).toHaveLength(1);
      expect(screen.getAllByText('Active Task')).toHaveLength(1);

      // Column counts should be:
      // "All" = 1 (Active Task)
      // "Has Blocker" = 0
      // "Done" = 1 (Completed Task - isTerminal matches with score 1 > score 0 for All)
      const counts = screen.getAllByText(/^[0-2]$/);
      expect(counts.map((c) => c.textContent)).toEqual(['1', '0', '1']);
    });

    it('filters tasks into column by tagIds (hashtag filter)', async () => {
      const taggedBoard = createMockBoard({
        boardType: 'custom',
        columns: [
          {
            id: MOCK_UUIDS.col1,
            name: 'Urgent',
            filter: JSON.stringify({ blockerFilter: [], tagIds: ['#urgent'] }),
            color: '#EF4444',
            order: 0,
          },
          {
            id: MOCK_UUIDS.col2,
            name: 'All Others',
            color: '#888888',
            order: 1,
          },
        ],
      });

      const taggedTask = createMockTask({
        id: MOCK_UUIDS.task1,
        title: 'Urgent Task',
        priority: 3,
      });
      const plainTask = createMockTask({
        id: MOCK_UUIDS.task2,
        title: 'Plain Task',
        priority: 3,
      });

      // task1 has the #urgent tag; task2 has no tags
      mockElectronAPI.tag.getForNotes.mockResolvedValue({
        [MOCK_UUIDS.task1]: [{ id: 'tag-urgent', name: '#urgent' }],
      });

      render(
        <DndWrapper>
          <KanbanBoard {...defaultProps} board={taggedBoard} tasks={[taggedTask, plainTask]} />
        </DndWrapper>
      );

      // Wait for async tag load and column counts to stabilize
      await waitFor(() => {
        const counts = screen.getAllByText(/^[0-2]$/);
        expect(counts.map((c) => c.textContent)).toEqual(['1', '1']);
      });
    });
  });

  describe('state-based board reordering', () => {
    it('sorts tasks by explicit board position when positions are provided', () => {
      const now = Date.now();
      const tasks = [
        createMockTask({
          id: MOCK_UUIDS.task1,
          title: 'Task A',
          stateId: MOCK_UUIDS.state1,
          modified: now - 1000, // older
        }),
        createMockTask({
          id: MOCK_UUIDS.task2,
          title: 'Task B',
          stateId: MOCK_UUIDS.state1,
          modified: now, // newer — would be first without positions
        }),
        createMockTask({
          id: MOCK_UUIDS.task3,
          title: 'Task C',
          stateId: MOCK_UUIDS.state1,
          modified: now - 2000, // oldest
        }),
      ];

      // Explicit positions: C first, then B, then A
      const boardPositions = [
        { taskId: MOCK_UUIDS.task3, columnId: MOCK_UUIDS.col1, position: 100 },
        { taskId: MOCK_UUIDS.task2, columnId: MOCK_UUIDS.col1, position: 200 },
        { taskId: MOCK_UUIDS.task1, columnId: MOCK_UUIDS.col1, position: 300 },
      ];

      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            tasks={tasks}
            boardPositions={boardPositions}
            onTaskPositionChange={jest.fn()}
          />
        </DndWrapper>
      );

      const cards = screen.getAllByTestId(/^task-card-/);
      expect(cards).toHaveLength(3);
      // Should be sorted by position: C (100), B (200), A (300)
      expect(cards[0]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task3}`);
      expect(cards[1]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task2}`);
      expect(cards[2]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task1}`);
    });

    it('falls back to modified date for tasks without explicit positions', () => {
      const now = Date.now();
      const tasks = [
        createMockTask({
          id: MOCK_UUIDS.task1,
          title: 'Positioned Task',
          stateId: MOCK_UUIDS.state1,
          modified: now - 5000, // old, but has explicit position
        }),
        createMockTask({
          id: MOCK_UUIDS.task2,
          title: 'Recent No Position',
          stateId: MOCK_UUIDS.state1,
          modified: now, // newest, no position
        }),
        createMockTask({
          id: MOCK_UUIDS.task3,
          title: 'Old No Position',
          stateId: MOCK_UUIDS.state1,
          modified: now - 3000, // older, no position
        }),
      ];

      // Only task1 has an explicit position
      const boardPositions = [
        { taskId: MOCK_UUIDS.task1, columnId: MOCK_UUIDS.col1, position: 100 },
      ];

      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            tasks={tasks}
            boardPositions={boardPositions}
            onTaskPositionChange={jest.fn()}
          />
        </DndWrapper>
      );

      const cards = screen.getAllByTestId(/^task-card-/);
      expect(cards).toHaveLength(3);
      // Positioned task first, then unpositioned sorted by modified desc
      expect(cards[0]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task1}`);
      expect(cards[1]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task2}`);
      expect(cards[2]).toHaveAttribute('data-testid', `task-card-${MOCK_UUIDS.task3}`);
    });
  });

  describe('column sort', () => {
    const sortOf = (...criteria: Array<Record<string, unknown>>) => JSON.stringify({ criteria });
    const orderOf = () =>
      screen.getAllByTestId(/^task-card-/).map((c) => c.getAttribute('data-testid'));
    const ids = (...taskIds: string[]) => taskIds.map((id) => `task-card-${id}`);

    const sortedBoard = (sort: string, overrides: Partial<KanbanColumnConfig> = {}) =>
      createMockBoard({
        columns: [
          {
            id: MOCK_UUIDS.col1,
            name: 'To Do',
            stateId: MOCK_UUIDS.state1,
            order: 0,
            sort,
            ...overrides,
          },
        ],
      });

    const threeTasks = (overrides: Array<Partial<TaskCache>>) =>
      [MOCK_UUIDS.task1, MOCK_UUIDS.task2, MOCK_UUIDS.task3].map((id, i) =>
        createMockTask({ id, title: `T${i + 1}`, stateId: MOCK_UUIDS.state1, ...overrides[i] })
      );

    it('orders a sorted column by priority, highest first', () => {
      const tasks = threeTasks([
        { priority: 3, modified: 300 },
        { priority: 1, modified: 100 },
        { priority: 5, modified: 200 },
      ]);
      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            board={sortedBoard(sortOf({ key: 'priority', direction: 'asc' }))}
            tasks={tasks}
          />
        </DndWrapper>
      );
      expect(orderOf()).toEqual(ids(MOCK_UUIDS.task2, MOCK_UUIDS.task1, MOCK_UUIDS.task3));
    });

    it('orders by created date, newest first', () => {
      const tasks = threeTasks([{ created: 100 }, { created: 300 }, { created: 200 }]);
      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            board={sortedBoard(sortOf({ key: 'created', direction: 'desc' }))}
            tasks={tasks}
          />
        </DndWrapper>
      );
      expect(orderOf()).toEqual(ids(MOCK_UUIDS.task2, MOCK_UUIDS.task3, MOCK_UUIDS.task1));
    });

    it('ignores explicit board positions in a sorted column', () => {
      const tasks = threeTasks([{ priority: 3 }, { priority: 1 }, { priority: 5 }]);
      const boardPositions = [
        { taskId: MOCK_UUIDS.task3, columnId: MOCK_UUIDS.col1, position: 100 },
        { taskId: MOCK_UUIDS.task1, columnId: MOCK_UUIDS.col1, position: 200 },
      ];
      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            board={sortedBoard(sortOf({ key: 'priority', direction: 'asc' }))}
            tasks={tasks}
            boardPositions={boardPositions}
            onTaskPositionChange={jest.fn()}
          />
        </DndWrapper>
      );
      expect(orderOf()).toEqual(ids(MOCK_UUIDS.task2, MOCK_UUIDS.task1, MOCK_UUIDS.task3));
    });

    it('keeps pinned tasks first in a sorted column', () => {
      const tasks = threeTasks([{ priority: 3, pinned: true }, { priority: 2 }, { priority: 1 }]);
      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            board={sortedBoard(sortOf({ key: 'priority', direction: 'asc' }))}
            tasks={tasks}
          />
        </DndWrapper>
      );
      expect(orderOf()).toEqual(ids(MOCK_UUIDS.task1, MOCK_UUIDS.task3, MOCK_UUIDS.task2));
    });

    it('orders by the project type list', () => {
      const tasks = threeTasks([{ typeIds: ['bug'] }, { typeIds: ['feature'] }, { typeIds: [] }]);
      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            board={sortedBoard(sortOf({ key: 'type', direction: 'asc' }))}
            tasks={tasks}
            typeOrder={['feature', 'bug']}
          />
        </DndWrapper>
      );
      expect(orderOf()).toEqual(ids(MOCK_UUIDS.task2, MOCK_UUIDS.task1, MOCK_UUIDS.task3));
    });

    it('orders by the project state list', () => {
      const tasks = threeTasks([
        { stateId: MOCK_UUIDS.state3 },
        { stateId: MOCK_UUIDS.state1 },
        { stateId: MOCK_UUIDS.state2 },
      ]);
      const board = createMockBoard({
        boardType: 'custom',
        columns: [
          {
            id: MOCK_UUIDS.col1,
            name: 'All',
            order: 0,
            sort: sortOf({ key: 'state', direction: 'asc' }),
          },
        ],
      });
      render(
        <DndWrapper>
          <KanbanBoard {...defaultProps} board={board} tasks={tasks} />
        </DndWrapper>
      );
      expect(orderOf()).toEqual(ids(MOCK_UUIDS.task2, MOCK_UUIDS.task3, MOCK_UUIDS.task1));
    });

    it('orders by the number after a tag prefix', async () => {
      const tasks = threeTasks([{}, {}, {}]);
      mockElectronAPI.tag.getForNotes.mockResolvedValue({
        [MOCK_UUIDS.task1]: [{ id: 'a', name: '#pr-10' }],
        [MOCK_UUIDS.task2]: [{ id: 'b', name: '#pr-9' }],
        [MOCK_UUIDS.task3]: [{ id: 'c', name: '#other' }],
      });
      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            board={sortedBoard(
              sortOf({ key: 'tag', direction: 'asc', tagPrefix: '#pr-', tagMode: 'numeric' })
            )}
            tasks={tasks}
          />
        </DndWrapper>
      );
      await waitFor(() =>
        expect(orderOf()).toEqual(ids(MOCK_UUIDS.task2, MOCK_UUIDS.task1, MOCK_UUIDS.task3))
      );
    });

    it('leaves a column without a sort in manual order', () => {
      const tasks = threeTasks([{ priority: 3 }, { priority: 1 }, { priority: 5 }]);
      const boardPositions = [
        { taskId: MOCK_UUIDS.task3, columnId: MOCK_UUIDS.col1, position: 100 },
        { taskId: MOCK_UUIDS.task1, columnId: MOCK_UUIDS.col1, position: 200 },
        { taskId: MOCK_UUIDS.task2, columnId: MOCK_UUIDS.col1, position: 300 },
      ];
      render(
        <DndWrapper>
          <KanbanBoard
            {...defaultProps}
            tasks={tasks}
            boardPositions={boardPositions}
            onTaskPositionChange={jest.fn()}
          />
        </DndWrapper>
      );
      expect(orderOf()).toEqual(ids(MOCK_UUIDS.task3, MOCK_UUIDS.task1, MOCK_UUIDS.task2));
    });
  });
});
