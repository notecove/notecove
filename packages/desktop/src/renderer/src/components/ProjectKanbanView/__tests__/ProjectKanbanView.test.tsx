/**
 * ProjectKanbanView Component Tests
 */

import { render, screen, waitFor } from '@testing-library/react';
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
  useProjectBoards: () => ({
    boards: [
      {
        id: 'board-1',
        name: 'Main Board',
        boardType: 'state-based',
        columns: [],
      },
    ],
    loading: false,
    addBoard: jest.fn(),
    updateBoard: jest.fn(),
    deleteBoard: jest.fn(),
  }),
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
    onTitleUpdated: jest.fn().mockReturnValue(noop),
    onExternalUpdate: jest.fn().mockReturnValue(noop),
  },
  tag: {
    getForNotes: jest.fn().mockResolvedValue({}),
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
        parentTaskId: null,
        position: null,
        listPosition: null,
        folderListPosition: null,
        contentPreview: '',
        stateName: 'State',
        stateColor: '#888',
        isTerminal: false,
        typeName: null,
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

      expect(mockUseProjectTasks).toHaveBeenCalledWith(null);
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
});
