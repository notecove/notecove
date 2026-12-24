/**
 * ProjectKanbanView Component Tests
 */

import type { ProjectAdhocFilter } from '../../../hooks/useProjectAdhocFilter';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { ProjectKanbanView } from '../ProjectKanbanView';
import type { TaskCache } from '../../../types/electron';

// Wrapper component with DndProvider
const DndWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <DndProvider backend={HTML5Backend}>{children}</DndProvider>
);

// Valid UUIDs for testing
const MOCK_PROJECT_ID = '550e8400-e29b-41d4-a716-446655440000';

// Mock hooks with ability to track which hook was called
const mockUseProjectTasks = jest.fn((_projectId: string | null) => ({ tasks: [], loading: false }));
const mockUseSearchTasks = jest.fn((_query: string, _options: { projectId: string }) => ({
  tasks: [],
  loading: false,
}));
const mockUseProjectBoards = jest.fn(() => ({
  boards: [
    {
      id: 'board-1',
      name: 'Main Board',
      boardType: 'state-based' as const,
      columns: [
        { id: 'state-1', name: 'Backlog', stateId: 'state-1', color: '#888', order: 0 },
        { id: 'state-2', name: 'Done', stateId: 'state-2', color: '#0f0', order: 1 },
      ],
    },
  ],
  loading: false,
  addBoard: jest.fn(),
  updateBoard: jest.fn(),
  deleteBoard: jest.fn(),
}));

jest.mock('../../../hooks/useTasks', () => ({
  useProject: () => ({
    project: {
      id: '550e8400-e29b-41d4-a716-446655440000',
      name: 'Test Project',
      slugPrefix: 'PROJ',
      sdId: 'test-sd-id',
    },
    loading: false,
  }),
  useProjectTasks: (projectId: string | null) => mockUseProjectTasks(projectId),
  useSearchTasks: (query: string, options: { projectId: string }) =>
    mockUseSearchTasks(query, options),
  useProjectStates: () => ({
    states: [
      { id: 'state-1', name: 'Backlog', color: '#888', isTerminal: false, order: 0 },
      { id: 'state-2', name: 'Done', color: '#0f0', isTerminal: true, order: 1 },
    ],
    loading: false,
  }),
  useProjectTypes: () => ({ types: [], loading: false }),
  useProjectFieldVisibility: () => ({
    fieldVisibility: {
      slug: true,
      typeBadge: true,
      tags: true,
      folderPath: true,
      priority: true,
      modifiedTime: true,
      relationships: true,
      discussion: true,
    },
    loading: false,
    setField: jest.fn(),
  }),
  useProjectBoards: () => mockUseProjectBoards(),
}));

jest.mock('../../../hooks/useWindowState', () => ({
  useWindowState: () => ({
    reportVisibleNotes: jest.fn(),
    reportVisibleTasks: jest.fn(),
  }),
}));

const noop = () => {};

// Mock electronAPI
const mockElectronAPI = {
  task: {
    getBoardPositions: jest.fn().mockResolvedValue([]),
  },
  note: {
    onUpdated: jest.fn().mockReturnValue(noop),
    onMetadataUpdated: jest.fn().mockReturnValue(noop),
    onTitleUpdated: jest.fn().mockReturnValue(noop),
    onExternalUpdate: jest.fn().mockReturnValue(noop),
  },
  tag: {
    getForNotes: jest.fn().mockResolvedValue({}),
  },
  project: {
    getSelectedBoardId: jest.fn().mockResolvedValue(undefined),
    setSelectedBoardId: jest.fn().mockResolvedValue(undefined),
    onSelectedBoardChanged: jest.fn().mockReturnValue(noop),
  },
};

describe('ProjectKanbanView', () => {
  const defaultProps = {
    projectId: MOCK_PROJECT_ID,
    selectedTaskId: null,
    onTaskSelect: jest.fn(),
    onTaskDoubleClick: jest.fn(),
  };

  beforeAll(() => {
    Object.defineProperty(window, 'electronAPI', {
      writable: true,
      value: mockElectronAPI,
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseProjectTasks.mockReturnValue({ tasks: [], loading: false });
    mockUseSearchTasks.mockReturnValue({ tasks: [], loading: false });
  });

  it('renders component without crashing', () => {
    const { container } = render(
      <DndWrapper>
        <ProjectKanbanView {...defaultProps} />
      </DndWrapper>
    );

    // Component should render a non-empty DOM tree
    expect(container.firstChild).toBeTruthy();
  });

  describe('Defensive rendering', () => {
    it('does not crash when tasks array contains undefined values', () => {
      // Simulates undefined values that can enter the tasks array due to
      // race conditions or sync events broadcasting null/undefined tasks.

      mockUseProjectTasks.mockReturnValue({ tasks: [undefined, null], loading: false } as any);

      expect(() => {
        render(
          <DndWrapper>
            <ProjectKanbanView {...defaultProps} />
          </DndWrapper>
        );
      }).not.toThrow();
    });
  });

  describe('Task count chip', () => {
    it('shows only column-visible task count, not all tasks', async () => {
      // state-1 and state-2 are mapped to columns via boardWithCurrentStates.
      // A task with a stateId not in states has no matching column and must NOT be counted.
      const makeTask = (id: string, stateId: string): TaskCache => ({
        id,
        title: `Task ${id.slice(-4)}`,
        sdId: '550e8400-e29b-41d4-a716-446655440099',
        folderId: null,
        created: 1000,
        modified: 1000,
        deleted: false,
        pinned: false,
        projectId: MOCK_PROJECT_ID,
        stateId,
        priority: 3 as const,
        typeId: null,
        typeIds: [],
        parentTaskId: null,
        position: null,
        listPosition: null,
        folderListPosition: null,
        contentPreview: '',
        stateName: 'State',
        stateColor: '#888',
        isTerminal: false,
        typeNames: [],
        childCount: 0,
        hasGrandchildren: false,
        hasGreatGrandchildren: false,
        hasUncompletedBlockers: false,
        blockerCount: 0,
        discoveredFromCount: 0,
        commentCount: 0,
        projectSlugPrefix: 'PROJ',
        assigneeId: null,
        slug: {
          full: `PROJ-${id.substring(0, 3)}:${id.substring(3)}`,
          short: `PROJ-${id.substring(0, 3)}`,
          uniquePrefix: id.substring(0, 3),
          rest: id.substring(3),
        },
      });

      const tasks = [
        makeTask('550e8400-e29b-41d4-a716-446655440001', 'state-1'), // visible
        makeTask('550e8400-e29b-41d4-a716-446655440002', 'state-1'), // visible
        makeTask('550e8400-e29b-41d4-a716-446655440003', 'state-orphaned'), // NOT in any column
      ];

      mockUseProjectTasks.mockReturnValue({ tasks, loading: false } as any);

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      // Wait for async board position loading
      await waitFor(() => {
        // Should show 2 (the two tasks in state-1), NOT 3 (all tasks)
        expect(screen.getByText('2 tasks')).toBeInTheDocument();
      });
    });
  });

  describe('Search Query', () => {
    it('fetches project tasks when searchQuery is empty', () => {
      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} searchQuery="" />
        </DndWrapper>
      );

      expect(mockUseProjectTasks).toHaveBeenCalledWith(MOCK_PROJECT_ID);
      expect(mockUseSearchTasks).toHaveBeenCalledWith('', { projectId: MOCK_PROJECT_ID });
    });

    it('uses search mode when searchQuery has 2+ characters', () => {
      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} searchQuery="te" />
        </DndWrapper>
      );

      // Project tasks are always loaded (needed for subtree filter descendant computation)
      expect(mockUseProjectTasks).toHaveBeenCalledWith(MOCK_PROJECT_ID);
      expect(mockUseSearchTasks).toHaveBeenCalledWith('te', { projectId: MOCK_PROJECT_ID });
    });

    it('shows "No matching tasks" when search returns empty results', async () => {
      mockUseSearchTasks.mockReturnValue({ tasks: [], loading: false });

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} searchQuery="nonexistent" />
        </DndWrapper>
      );

      // Wait for async board position loading to complete
      await waitFor(() => {
        expect(screen.getByText('No matching tasks')).toBeInTheDocument();
      });
    });

    it('does not deselect task when it is filtered out by search', async () => {
      const onTaskSelect = jest.fn();
      mockUseSearchTasks.mockReturnValue({ tasks: [], loading: false });

      render(
        <DndWrapper>
          <ProjectKanbanView
            {...defaultProps}
            selectedTaskId="some-task-id"
            onTaskSelect={onTaskSelect}
            searchQuery="nonexistent"
          />
        </DndWrapper>
      );

      // Wait for any effects to run
      await waitFor(() => {
        expect(screen.getByText('No matching tasks')).toBeInTheDocument();
      });

      // Should NOT deselect - detail panel should stay open
      expect(onTaskSelect).not.toHaveBeenCalledWith(null);
    });
  });

  describe('Ad hoc filters', () => {
    const adhocTask = (id: string, over: Partial<TaskCache> = {}): TaskCache =>
      ({
        id,
        title: `Task ${id}`,
        projectId: MOCK_PROJECT_ID,
        stateId: 'state-1',
        typeId: null,
        typeIds: [],
        priority: 3,
        parentTaskId: null,
        deleted: false,
        created: 1,
        modified: 2,
        slug: { full: `PROJ-${id}:x`, short: `PROJ-${id}`, uniquePrefix: id, rest: '' },
        ...over,
      }) as unknown as TaskCache;
    const hierarchy = [
      adhocTask('a'),
      adhocTask('b', { parentTaskId: 'a' }),
      adhocTask('c', { stateId: 'state-2' }),
    ];

    it('filters by the popover filter (subtree includes the root)', async () => {
      mockUseProjectTasks.mockReturnValue({ tasks: hierarchy as never[], loading: false });
      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} adhocFilter={{ subtreeTaskId: 'a' }} />
        </DndWrapper>
      );
      await waitFor(() => {
        expect(screen.getByText('2 tasks')).toBeInTheDocument();
      });
    });

    it('applies typed operators from the search box without text-searching them', async () => {
      mockUseProjectTasks.mockReturnValue({ tasks: hierarchy as never[], loading: false });
      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} searchQuery="state:Done" />
        </DndWrapper>
      );
      await waitFor(() => {
        expect(screen.getByText('1 tasks')).toBeInTheDocument();
      });
      expect(mockUseSearchTasks).toHaveBeenLastCalledWith('', { projectId: MOCK_PROJECT_ID });
    });

    it('sends only the free text to search', () => {
      mockUseProjectTasks.mockReturnValue({ tasks: hierarchy as never[], loading: false });
      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} searchQuery="login state:Done" />
        </DndWrapper>
      );
      expect(mockUseSearchTasks).toHaveBeenLastCalledWith('login', { projectId: MOCK_PROJECT_ID });
    });

    it('announces the result count when a filter is active, and nothing otherwise', async () => {
      mockUseProjectTasks.mockReturnValue({ tasks: hierarchy as never[], loading: false });
      const { rerender } = render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );
      await waitFor(() => {
        expect(screen.getByTestId('filter-result-announcement')).toBeInTheDocument();
      });
      expect(screen.getByTestId('filter-result-announcement')).toBeEmptyDOMElement();

      rerender(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} adhocFilter={{ subtreeTaskId: 'a' }} />
        </DndWrapper>
      );
      await waitFor(() => {
        expect(screen.getByTestId('filter-result-announcement')).toHaveTextContent('2 tasks match');
      });

      rerender(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} adhocFilter={{ priorities: [1] }} />
        </DndWrapper>
      );
      await waitFor(() => {
        expect(screen.getByTestId('filter-result-announcement')).toHaveTextContent(
          'No tasks match'
        );
      });
    });

    it('uses a shared adhoc filter passed from the project window instead of its own', async () => {
      mockUseProjectTasks.mockReturnValue({ tasks: hierarchy as never[], loading: false });
      const applySpy = jest.fn(<T,>(list: T[]) =>
        list.filter((t) => ['a', 'b'].includes((t as { id: string }).id))
      );
      const shared = {
        text: '',
        filters: [{ subtreeTaskId: 'a' }],
        unresolved: [],
        active: true,
        apply: applySpy as unknown as ProjectAdhocFilter['apply'],
        pickerTasks: [],
      };
      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} adhoc={shared} />
        </DndWrapper>
      );
      await waitFor(() => {
        expect(screen.getByText('2 tasks')).toBeInTheDocument();
      });
      expect(applySpy).toHaveBeenCalled();
    });
  });

  describe('State-based board column filtering', () => {
    it('only shows columns for configured states, not all states', async () => {
      // Board configured with only state-1 (Backlog), NOT state-2 (Done)
      // The auto-add effect will call updateBoard to persist state-2, but the
      // initial render should only show state-1 (memo uses stored columns).
      const mockUpdateBoard = jest.fn();
      mockUseProjectBoards.mockReturnValue({
        boards: [
          {
            id: 'board-1',
            name: 'Main Board',
            boardType: 'state-based' as const,
            columns: [
              { id: 'state-1', name: 'Backlog', stateId: 'state-1', color: '#888', order: 0 },
            ],
          },
        ],
        loading: false,
        addBoard: jest.fn(),
        updateBoard: mockUpdateBoard,
        deleteBoard: jest.fn(),
      });

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        // Should show the Backlog column
        expect(screen.getByTestId('kanban-column-state-1')).toBeInTheDocument();
      });

      // Should NOT show the Done column yet (not in stored board config)
      expect(screen.queryByTestId('kanban-column-state-2')).not.toBeInTheDocument();

      // Auto-add effect should have called updateBoard to persist the new state
      expect(mockUpdateBoard).toHaveBeenCalledWith('board-1', {
        columns: [
          { id: 'state-1', name: 'Backlog', stateId: 'state-1', color: '#888', order: 0 },
          { id: 'state-2', name: 'Done', stateId: 'state-2', color: '#0f0', order: 1 },
        ],
      });
    });
  });

  describe('Board settings — duplicate', () => {
    it('duplicates the active board and switches to the new one', async () => {
      let currentBoards = [
        {
          id: 'board-1',
          name: 'Main Board',
          boardType: 'state-based' as const,
          columns: [
            { id: 'state-1', name: 'Backlog', stateId: 'state-1', color: '#888', order: 0 },
            { id: 'state-2', name: 'Done', stateId: 'state-2', color: '#0f0', order: 1 },
          ],
        },
      ];
      const mockAddBoard = jest.fn((board) => {
        currentBoards = [...currentBoards, board];
      });
      mockUseProjectBoards.mockImplementation(() => ({
        boards: currentBoards,
        loading: false,
        addBoard: mockAddBoard,
        updateBoard: jest.fn(),
        deleteBoard: jest.fn(),
      }));

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('kanban-column-state-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Board settings' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Duplicate Board' }));

      expect(mockAddBoard).toHaveBeenCalledTimes(1);
      const cloned = mockAddBoard.mock.calls[0]![0];
      expect(cloned.id).not.toBe('board-1');
      expect(cloned.name).toBe('Copy of Main Board');

      // Selection switched to the new board: once useProjectBoards reflects it (via the
      // addBoard mock above), the board switcher chip shows the clone's name.
      await waitFor(() => {
        expect(screen.getByText('Copy of Main Board')).toBeInTheDocument();
      });

      // Announced for screen readers (WCAG 4.1.3)
      await waitFor(() => {
        expect(screen.getByTestId('board-action-announcement')).toHaveTextContent(
          'Duplicated board as "Copy of Main Board"'
        );
      });
      expect(screen.getByTestId('board-action-announcement')).toHaveAttribute('role', 'status');
    });

    it('shows an error message when duplicating the board fails', async () => {
      const mockAddBoard = jest.fn().mockRejectedValue(new Error('Sync server unreachable'));
      mockUseProjectBoards.mockReturnValue({
        boards: [
          {
            id: 'board-1',
            name: 'Main Board',
            boardType: 'state-based' as const,
            columns: [
              { id: 'state-1', name: 'Backlog', stateId: 'state-1', color: '#888', order: 0 },
              { id: 'state-2', name: 'Done', stateId: 'state-2', color: '#0f0', order: 1 },
            ],
          },
        ],
        loading: false,
        addBoard: mockAddBoard,
        updateBoard: jest.fn(),
        deleteBoard: jest.fn(),
      });

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('kanban-column-state-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Board settings' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Duplicate Board' }));

      await waitFor(() => {
        expect(screen.getAllByText('Sync server unreachable').length).toBeGreaterThan(0);
      });

      // Announced for screen readers as an error (WCAG 4.1.3)
      expect(screen.getByTestId('board-action-announcement')).toHaveAttribute('role', 'alert');
    });
  });

  describe('Selected board persistence (gh#115)', () => {
    const twoBoards = [
      {
        id: 'board-1',
        name: 'Main Board',
        boardType: 'state-based' as const,
        columns: [
          { id: 'state-1', name: 'Backlog', stateId: 'state-1', color: '#888', order: 0 },
          { id: 'state-2', name: 'Done', stateId: 'state-2', color: '#0f0', order: 1 },
        ],
      },
      {
        id: 'board-2',
        name: 'Second Board',
        boardType: 'state-based' as const,
        columns: [
          { id: 'state-1', name: 'Backlog', stateId: 'state-1', color: '#888', order: 0 },
          { id: 'state-2', name: 'Done', stateId: 'state-2', color: '#0f0', order: 1 },
        ],
      },
    ];

    it('loads and selects the persisted board on mount', async () => {
      mockUseProjectBoards.mockReturnValue({
        boards: twoBoards,
        loading: false,
        addBoard: jest.fn(),
        updateBoard: jest.fn(),
        deleteBoard: jest.fn(),
      });
      mockElectronAPI.project.getSelectedBoardId.mockResolvedValue('board-2');

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getSelectedBoardId).toHaveBeenCalledWith(MOCK_PROJECT_ID);
      });
      await waitFor(() => {
        expect(screen.getByText('Second Board')).toBeInTheDocument();
      });
    });

    it('falls back to the first board when the persisted board id matches none loaded', async () => {
      mockUseProjectBoards.mockReturnValue({
        boards: twoBoards,
        loading: false,
        addBoard: jest.fn(),
        updateBoard: jest.fn(),
        deleteBoard: jest.fn(),
      });
      mockElectronAPI.project.getSelectedBoardId.mockResolvedValue('board-does-not-exist');

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(screen.getByText('Main Board')).toBeInTheDocument();
      });
    });

    it('does not call setSelectedBoardId when auto-selecting the first board on first-ever launch', async () => {
      mockUseProjectBoards.mockReturnValue({
        boards: twoBoards,
        loading: false,
        addBoard: jest.fn(),
        updateBoard: jest.fn(),
        deleteBoard: jest.fn(),
      });
      mockElectronAPI.project.getSelectedBoardId.mockResolvedValue(undefined);

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(screen.getByText('Main Board')).toBeInTheDocument();
      });
      expect(mockElectronAPI.project.setSelectedBoardId).not.toHaveBeenCalled();
    });

    it('persists the selection when a different board is chosen from the menu', async () => {
      mockUseProjectBoards.mockReturnValue({
        boards: twoBoards,
        loading: false,
        addBoard: jest.fn(),
        updateBoard: jest.fn(),
        deleteBoard: jest.fn(),
      });
      mockElectronAPI.project.getSelectedBoardId.mockResolvedValue(undefined);

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(screen.getByText('Main Board')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Main Board'));
      fireEvent.click(await screen.findByText('Second Board'));

      await waitFor(() => {
        expect(mockElectronAPI.project.setSelectedBoardId).toHaveBeenCalledWith(
          MOCK_PROJECT_ID,
          'board-2'
        );
      });
      expect(mockElectronAPI.project.setSelectedBoardId).toHaveBeenCalledTimes(1);
    });

    it('persists the new board id after duplicating a board', async () => {
      let currentBoards = [twoBoards[0]!];
      const mockAddBoard = jest.fn((board) => {
        currentBoards = [...currentBoards, board];
      });
      mockUseProjectBoards.mockImplementation(() => ({
        boards: currentBoards,
        loading: false,
        addBoard: mockAddBoard,
        updateBoard: jest.fn(),
        deleteBoard: jest.fn(),
      }));
      mockElectronAPI.project.getSelectedBoardId.mockResolvedValue(undefined);

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('kanban-column-state-1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Board settings' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Duplicate Board' }));

      const cloned = mockAddBoard.mock.calls[0]![0];
      await waitFor(() => {
        expect(mockElectronAPI.project.setSelectedBoardId).toHaveBeenCalledWith(
          MOCK_PROJECT_ID,
          cloned.id
        );
      });
    });

    it('persists the fallback board id after deleting the active board', async () => {
      let currentBoards = twoBoards;
      const mockDeleteBoard = jest.fn((boardId: string) => {
        currentBoards = currentBoards.filter((b) => b.id !== boardId);
      });
      mockUseProjectBoards.mockImplementation(() => ({
        boards: currentBoards,
        loading: false,
        addBoard: jest.fn(),
        updateBoard: jest.fn(),
        deleteBoard: mockDeleteBoard,
      }));
      mockElectronAPI.project.getSelectedBoardId.mockResolvedValue('board-1');

      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(screen.getByText('Main Board')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Board settings' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Delete Board' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Confirm Delete' }));

      expect(mockDeleteBoard).toHaveBeenCalledWith('board-1');
      await waitFor(() => {
        expect(mockElectronAPI.project.setSelectedBoardId).toHaveBeenCalledWith(
          MOCK_PROJECT_ID,
          'board-2'
        );
      });
    });
  });

  describe('Selected board sync listener (gh#115)', () => {
    const twoBoards = [
      {
        id: 'board-1',
        name: 'Main Board',
        boardType: 'state-based' as const,
        columns: [
          { id: 'state-1', name: 'Backlog', stateId: 'state-1', color: '#888', order: 0 },
          { id: 'state-2', name: 'Done', stateId: 'state-2', color: '#0f0', order: 1 },
        ],
      },
      {
        id: 'board-2',
        name: 'Second Board',
        boardType: 'state-based' as const,
        columns: [
          { id: 'state-1', name: 'Backlog', stateId: 'state-1', color: '#888', order: 0 },
          { id: 'state-2', name: 'Done', stateId: 'state-2', color: '#0f0', order: 1 },
        ],
      },
    ];

    beforeEach(() => {
      mockUseProjectBoards.mockReturnValue({
        boards: twoBoards,
        loading: false,
        addBoard: jest.fn(),
        updateBoard: jest.fn(),
        deleteBoard: jest.fn(),
      });
      mockElectronAPI.project.getSelectedBoardId.mockResolvedValue(undefined);
    });

    it('updates the selected board when a change arrives from elsewhere (e.g. CLI/remote)', async () => {
      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(screen.getByText('Main Board')).toBeInTheDocument();
      });

      const listener = mockElectronAPI.project.onSelectedBoardChanged.mock.calls[0]![0] as (data: {
        projectId: string;
        boardId: string;
      }) => void;

      act(() => {
        listener({ projectId: MOCK_PROJECT_ID, boardId: 'board-2' });
      });

      await waitFor(() => {
        expect(screen.getByText('Second Board')).toBeInTheDocument();
      });
    });

    it('ignores a change for a different project', async () => {
      render(
        <DndWrapper>
          <ProjectKanbanView {...defaultProps} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(screen.getByText('Main Board')).toBeInTheDocument();
      });

      const listener = mockElectronAPI.project.onSelectedBoardChanged.mock.calls[0]![0] as (data: {
        projectId: string;
        boardId: string;
      }) => void;

      act(() => {
        listener({ projectId: 'some-other-project-id', boardId: 'board-2' });
      });

      expect(screen.getByText('Main Board')).toBeInTheDocument();
    });
  });
});
