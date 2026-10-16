/**
 * TaskListView Component Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { TaskListView } from '../TaskListView';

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
  useProjectTasks: (projectId: string | null) => mockUseProjectTasks(projectId),
  useSearchTasks: (query: string, options: { projectId: string }) =>
    mockUseSearchTasks(query, options),
  useProjectStates: () => ({ states: [], loading: false }),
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
}));

jest.mock('../../../hooks/useNoteTags', () => ({
  useNoteTags: () => ({}),
}));

jest.mock('../../../contexts/StorageDirectoryContext', () => ({
  useStorageDirectories: () => ({
    getSdName: () => undefined,
    getAllFolders: () => [],
  }),
}));

describe('TaskListView', () => {
  const defaultProps = {
    projectId: MOCK_PROJECT_ID,
    selectedTaskId: null,
    onTaskSelect: jest.fn(),
    onTaskDoubleClick: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseProjectTasks.mockReturnValue({ tasks: [], loading: false });
    mockUseSearchTasks.mockReturnValue({ tasks: [], loading: false });
  });

  it('renders component without crashing', () => {
    const { container } = render(
      <DndWrapper>
        <TaskListView {...defaultProps} />
      </DndWrapper>
    );

    // Component should render a non-empty DOM tree
    expect(container.firstChild).toBeTruthy();
  });

  describe('Search Query', () => {
    it('fetches project tasks when searchQuery is empty', () => {
      render(
        <DndWrapper>
          <TaskListView {...defaultProps} searchQuery="" />
        </DndWrapper>
      );

      // When not searching, useProjectTasks should be called with the projectId
      expect(mockUseProjectTasks).toHaveBeenCalledWith(MOCK_PROJECT_ID);
      // useSearchTasks is called with empty string (disabled)
      expect(mockUseSearchTasks).toHaveBeenCalledWith('', { projectId: MOCK_PROJECT_ID });
    });

    it('fetches project tasks when searchQuery is undefined', () => {
      render(
        <DndWrapper>
          <TaskListView {...defaultProps} />
        </DndWrapper>
      );

      expect(mockUseProjectTasks).toHaveBeenCalledWith(MOCK_PROJECT_ID);
      expect(mockUseSearchTasks).toHaveBeenCalledWith('', { projectId: MOCK_PROJECT_ID });
    });

    it('fetches project tasks when searchQuery has only 1 character', () => {
      render(
        <DndWrapper>
          <TaskListView {...defaultProps} searchQuery="a" />
        </DndWrapper>
      );

      // 1 character is not enough to trigger search mode
      expect(mockUseProjectTasks).toHaveBeenCalledWith(MOCK_PROJECT_ID);
      expect(mockUseSearchTasks).toHaveBeenCalledWith('', { projectId: MOCK_PROJECT_ID });
    });

    it('uses search mode when searchQuery has 2+ characters', () => {
      render(
        <DndWrapper>
          <TaskListView {...defaultProps} searchQuery="te" />
        </DndWrapper>
      );

      // In search mode, useProjectTasks is called with null (disabled)
      // and useSearchTasks is called with the actual query
      expect(mockUseProjectTasks).toHaveBeenCalledWith(null);
      expect(mockUseSearchTasks).toHaveBeenCalledWith('te', { projectId: MOCK_PROJECT_ID });
    });

    it('shows "No matching tasks" when search returns empty results', () => {
      mockUseSearchTasks.mockReturnValue({ tasks: [], loading: false });

      render(
        <DndWrapper>
          <TaskListView {...defaultProps} searchQuery="nonexistent" />
        </DndWrapper>
      );

      expect(screen.getByText('No matching tasks')).toBeInTheDocument();
    });

    it('does not deselect task when it is filtered out by search', () => {
      const onTaskSelect = jest.fn();
      mockUseSearchTasks.mockReturnValue({ tasks: [], loading: false });

      render(
        <DndWrapper>
          <TaskListView
            {...defaultProps}
            selectedTaskId="some-task-id"
            onTaskSelect={onTaskSelect}
            searchQuery="nonexistent"
          />
        </DndWrapper>
      );

      // Should NOT deselect - detail panel should stay open
      expect(onTaskSelect).not.toHaveBeenCalledWith(null);
    });

    it('does not deselect task when not in search mode', () => {
      const onTaskSelect = jest.fn();
      mockUseProjectTasks.mockReturnValue({ tasks: [], loading: false });

      render(
        <DndWrapper>
          <TaskListView
            {...defaultProps}
            selectedTaskId="some-task-id"
            onTaskSelect={onTaskSelect}
            searchQuery=""
          />
        </DndWrapper>
      );

      expect(onTaskSelect).not.toHaveBeenCalled();
    });
  });

  describe('Ad hoc filters', () => {
    const mk = (id: string, over: Record<string, unknown> = {}) =>
      ({
        id,
        title: `Task ${id}`,
        projectId: MOCK_PROJECT_ID,
        stateId: 's1',
        typeNames: [],
        pinned: false,
        projectSlugPrefix: 'PROJ',
        typeId: null,
        typeIds: [],
        priority: 3,
        parentTaskId: null,
        deleted: false,
        created: 1,
        modified: 2,
        slug: { full: `PROJ-${id}:x`, short: `PROJ-${id}`, uniquePrefix: id, rest: '' },
        ...over,
      }) as never;
    const list = [mk('a', { priority: 1 }), mk('b', { parentTaskId: 'a' }), mk('c')];

    it('applies the popover filter (subtree includes the root)', () => {
      mockUseProjectTasks.mockReturnValue({ tasks: list, loading: false });
      render(
        <DndWrapper>
          <TaskListView {...defaultProps} adhocFilter={{ subtreeTaskId: 'a' }} />
        </DndWrapper>
      );
      expect(screen.getAllByTestId('task-card')).toHaveLength(2);
    });

    it('announces the result count when a filter is active', () => {
      mockUseProjectTasks.mockReturnValue({ tasks: list, loading: false });
      render(
        <DndWrapper>
          <TaskListView {...defaultProps} adhocFilter={{ subtreeTaskId: 'a' }} />
        </DndWrapper>
      );
      expect(screen.getByTestId('filter-result-announcement')).toHaveTextContent('2 tasks match');
    });

    it('applies typed operators and does not text-search them', () => {
      mockUseProjectTasks.mockReturnValue({ tasks: list, loading: false });
      render(
        <DndWrapper>
          <TaskListView {...defaultProps} searchQuery="priority:1" />
        </DndWrapper>
      );
      expect(screen.getAllByTestId('task-card')).toHaveLength(1);
      expect(mockUseSearchTasks).toHaveBeenLastCalledWith('', { projectId: MOCK_PROJECT_ID });
    });
  });
});
