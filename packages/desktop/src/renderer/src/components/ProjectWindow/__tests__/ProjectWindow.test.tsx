/**
 * ProjectWindow Component Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { ProjectWindow } from '../ProjectWindow';

// Captured onViewBacklinks callback so tests can fire it
let capturedViewBacklinksCallback: (() => void) | null = null;

// Captured onViewHistory callback so tests can fire it
let capturedViewHistoryCallback: (() => void) | null = null;

// Mock electron API
const mockElectronAPI = {
  project: {
    getViewMode: jest.fn(),
    setViewMode: jest.fn(),
    onSelectTask: jest.fn(() => jest.fn()), // Returns cleanup function
  },
  task: {
    onDeleted: jest.fn(() => jest.fn()), // Returns cleanup function
  },
  menu: {
    onFindInNote: jest.fn(() => jest.fn()), // Returns cleanup function
    onViewBacklinks: jest.fn((cb: () => void) => {
      capturedViewBacklinksCallback = cb;
      return jest.fn(); // cleanup
    }),
    onViewHistory: jest.fn((cb: () => void) => {
      capturedViewHistoryCallback = cb;
      return jest.fn(); // cleanup
    }),
  },
  window: {
    openNoteInNewWindow: jest.fn().mockResolvedValue({ success: true }),
    openTaskInNewWindow: jest.fn().mockResolvedValue({ success: true }),
    openNoteInNewTab: jest.fn().mockResolvedValue({ success: true }),
    openTaskInNewTab: jest.fn().mockResolvedValue({ success: true }),
    newTab: jest.fn().mockResolvedValue(undefined),
  },
};

// Mock the hooks module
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
  useProjects: () => ({ projects: [], loading: false }),
  useProjectTasks: () => ({ tasks: [], loading: false }),
  useProjectStates: () => ({ states: [], loading: false }),
  useProjectTypes: () => ({ types: [], loading: false }),
  useProjectBoards: () => ({ boards: [], loading: false }),
  useSearchTasks: () => ({ tasks: [], loading: false }),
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

// Mock CreateTaskDialog to avoid complex nested dependencies
jest.mock('../../CreateTaskDialog', () => ({
  CreateTaskDialog: () => null,
}));

// Mock useNoteTags to avoid window.electronAPI.note.onUpdated dependency
jest.mock('../../../hooks/useNoteTags', () => ({
  useNoteTags: () => ({}),
}));

// Captured TaskDetailPanel props for inspection
let capturedTaskDetailPanelProps: Record<string, unknown> = {};

// Mock ProjectKanbanView to expose a "select task" button for testing
jest.mock('../../ProjectKanbanView', () => ({
  ProjectKanbanView: ({ onTaskSelect }: { onTaskSelect: (id: string) => void }) => (
    <button data-testid="select-task-btn" onClick={() => onTaskSelect('mock-task-id')}>
      Select Task
    </button>
  ),
}));

// Mock TaskListView similarly
jest.mock('../../TaskListView', () => ({
  TaskListView: ({ onTaskSelect }: { onTaskSelect: (id: string) => void }) => (
    <button data-testid="select-task-list-btn" onClick={() => onTaskSelect('mock-task-id')}>
      Select Task List
    </button>
  ),
}));

// Mock TaskDetailPanel to capture props
jest.mock('../../TaskDetailPanel', () => ({
  TaskDetailPanel: (props: Record<string, unknown>) => {
    capturedTaskDetailPanelProps = props;
    return <div data-testid="task-detail-panel">TaskDetailPanel</div>;
  },
}));

// Wrapper component with DndProvider
const DndWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <DndProvider backend={HTML5Backend}>{children}</DndProvider>
);

// Valid EntityId for testing
const MOCK_PROJECT_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('ProjectWindow', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'electronAPI', {
      writable: true,
      value: mockElectronAPI,
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    capturedTaskDetailPanelProps = {};
    capturedViewBacklinksCallback = null;
    capturedViewHistoryCallback = null;
    mockElectronAPI.project.getViewMode.mockResolvedValue('kanban');
    mockElectronAPI.project.setViewMode.mockResolvedValue(undefined);
    mockElectronAPI.menu.onViewBacklinks.mockImplementation((cb: () => void) => {
      capturedViewBacklinksCallback = cb;
      return jest.fn();
    });
    mockElectronAPI.menu.onViewHistory.mockImplementation((cb: () => void) => {
      capturedViewHistoryCallback = cb;
      return jest.fn();
    });
  });

  it('renders project window', async () => {
    render(
      <DndWrapper>
        <ProjectWindow projectId={MOCK_PROJECT_ID} />
      </DndWrapper>
    );

    // Component should load view mode on mount
    await waitFor(() => {
      expect(mockElectronAPI.project.getViewMode).toHaveBeenCalledWith(MOCK_PROJECT_ID);
    });
  });

  it('does not save view mode on initial load', async () => {
    mockElectronAPI.project.getViewMode.mockResolvedValue('kanban');

    render(
      <DndWrapper>
        <ProjectWindow projectId={MOCK_PROJECT_ID} />
      </DndWrapper>
    );

    await waitFor(() => {
      expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
    });

    // setViewMode should not be called during initial load
    expect(mockElectronAPI.project.setViewMode).not.toHaveBeenCalled();
  });

  describe('Search State', () => {
    it('renders search input that starts empty', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      const searchInput = screen.getByPlaceholderText('Search tasks...');
      expect(searchInput).toHaveValue('');
    });

    it('updates search query when typing', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      const searchInput = screen.getByPlaceholderText('Search tasks...');
      fireEvent.change(searchInput, { target: { value: 'test search' } });

      expect(searchInput).toHaveValue('test search');
    });

    it('clears search when clear button is clicked', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      const searchInput = screen.getByPlaceholderText('Search tasks...');
      fireEvent.change(searchInput, { target: { value: 'test search' } });

      const clearButton = screen.getByLabelText('Clear search');
      fireEvent.click(clearButton);

      expect(searchInput).toHaveValue('');
    });

    it('preserves search query when toggling view mode', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      // Type a search query
      const searchInput = screen.getByPlaceholderText('Search tasks...');
      fireEvent.change(searchInput, { target: { value: 'my query' } });

      // Toggle view mode
      const viewToggle = screen.getByLabelText('Toggle view mode');
      fireEvent.click(viewToggle);

      // Search should still be there
      expect(searchInput).toHaveValue('my query');
    });
  });

  describe('Backlinks Panel', () => {
    it('opens backlinks panel when onViewBacklinks fires with a task selected', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      // Select a task
      fireEvent.click(screen.getByTestId('select-task-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('task-detail-panel')).toBeInTheDocument();
      });

      // Fire the menu event
      capturedViewBacklinksCallback?.();

      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['showBacklinksPanel']).toBe(true);
      });
    });

    it('toggles backlinks panel closed on second onViewBacklinks fire', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      fireEvent.click(screen.getByTestId('select-task-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('task-detail-panel')).toBeInTheDocument();
      });

      // Open then close
      capturedViewBacklinksCallback?.();
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['showBacklinksPanel']).toBe(true);
      });

      capturedViewBacklinksCallback?.();
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['showBacklinksPanel']).toBe(false);
      });
    });

    it('does not open backlinks panel when no task is selected', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      // No task selected — fire the menu event
      capturedViewBacklinksCallback?.();

      // TaskDetailPanel is not rendered, so backlinks state should be irrelevant,
      // but the panel should not appear
      expect(screen.queryByTestId('task-detail-panel')).not.toBeInTheDocument();
    });

    it('closes backlinks panel when selected task changes', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      // Select a task and open backlinks
      fireEvent.click(screen.getByTestId('select-task-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('task-detail-panel')).toBeInTheDocument();
      });

      capturedViewBacklinksCallback?.();
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['showBacklinksPanel']).toBe(true);
      });

      // Deselect (close the panel via onClose)
      const { onClose } = capturedTaskDetailPanelProps as { onClose: () => void };
      onClose();

      // TaskDetailPanel unmounts; backlinks state should have been reset
      await waitFor(() => {
        expect(screen.queryByTestId('task-detail-panel')).not.toBeInTheDocument();
      });
    });
  });

  describe('History Panel', () => {
    it('opens history panel when onViewHistory fires with a task selected', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      // Select a task
      fireEvent.click(screen.getByTestId('select-task-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('task-detail-panel')).toBeInTheDocument();
      });

      // Fire the menu event
      capturedViewHistoryCallback?.();

      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['showHistoryPanel']).toBe(true);
      });
    });

    it('does not open history panel when no task is selected', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      // No task selected — fire the menu event
      capturedViewHistoryCallback?.();

      // TaskDetailPanel is not rendered
      expect(screen.queryByTestId('task-detail-panel')).not.toBeInTheDocument();
    });

    it('closes history panel when selected task changes', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      // Select a task and open history
      fireEvent.click(screen.getByTestId('select-task-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('task-detail-panel')).toBeInTheDocument();
      });

      capturedViewHistoryCallback?.();
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['showHistoryPanel']).toBe(true);
      });

      // Deselect (close the panel via onClose)
      const { onClose } = capturedTaskDetailPanelProps as { onClose: () => void };
      onClose();

      // TaskDetailPanel unmounts; history state should have been reset
      await waitFor(() => {
        expect(screen.queryByTestId('task-detail-panel')).not.toBeInTheDocument();
      });
    });
  });
});
