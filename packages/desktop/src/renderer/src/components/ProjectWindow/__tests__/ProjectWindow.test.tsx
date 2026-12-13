/**
 * ProjectWindow Component Tests
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { ProjectWindow } from '../ProjectWindow';

// Captured onViewBacklinks callback so tests can fire it
let capturedViewBacklinksCallback: (() => void) | null = null;

// Captured onFind callback (menu "Find Note", Cmd+Shift+F)
let capturedFindCallback: (() => void) | null = null;

// Captured onViewHistory callback so tests can fire it
let capturedViewHistoryCallback: (() => void) | null = null;

// Captured onPrint callback so tests can fire it (gh#104)
let capturedPrintCallback: (() => void) | null = null;

// Captured onSelectTask callback so tests can fire it
let capturedOnSelectTask: ((data: { projectId: string; taskId: string }) => void) | null = null;

// Captured onViewModeChanged callback so tests can fire it (gh#115)
let capturedOnViewModeChanged:
  ((data: { projectId: string; viewMode: 'kanban' | 'list' }) => void) | null = null;

// Mock electron API
const mockElectronAPI = {
  project: {
    getViewMode: jest.fn(),
    setViewMode: jest.fn(),
    onSelectTask: jest.fn((_cb: (data: { projectId: string; taskId: string }) => void) =>
      jest.fn()
    ), // Returns cleanup function
    onViewModeChanged: jest.fn(
      (cb: (data: { projectId: string; viewMode: 'kanban' | 'list' }) => void) => {
        capturedOnViewModeChanged = cb;
        return jest.fn(); // cleanup
      }
    ),
  },
  task: {
    onDeleted: jest.fn(() => jest.fn()), // Returns cleanup function
  },
  menu: {
    onFindInNote: jest.fn(() => jest.fn()), // Returns cleanup function
    onFind: jest.fn((cb: () => void) => {
      capturedFindCallback = cb;
      return jest.fn(); // cleanup
    }),
    onViewBacklinks: jest.fn((cb: () => void) => {
      capturedViewBacklinksCallback = cb;
      return jest.fn(); // cleanup
    }),
    onViewHistory: jest.fn((cb: () => void) => {
      capturedViewHistoryCallback = cb;
      return jest.fn(); // cleanup
    }),
    onPrint: jest.fn((cb: () => void) => {
      capturedPrintCallback = cb;
      return jest.fn(); // cleanup
    }),
  },
  window: {
    openNoteInNewWindow: jest.fn().mockResolvedValue({ success: true }),
    openTaskInNewWindow: jest.fn().mockResolvedValue({ success: true }),
    openNoteInNewTab: jest.fn().mockResolvedValue({ success: true }),
    openTaskInNewTab: jest.fn().mockResolvedValue({ success: true }),
    newTab: jest.fn().mockResolvedValue(undefined),
    openPrintPreviewForTask: jest.fn().mockResolvedValue({ success: true }),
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

// Mock ProjectKanbanView to expose "select task" buttons for testing
jest.mock('../../ProjectKanbanView', () => ({
  ProjectKanbanView: ({
    onTaskSelect,
    onTaskDoubleClick,
  }: {
    onTaskSelect: (id: string) => void;
    onTaskDoubleClick?: (id: string) => void;
  }) => (
    <>
      <button data-testid="select-task-btn" onClick={() => onTaskSelect('mock-task-id')}>
        Select Task
      </button>
      <button data-testid="select-task-btn-2" onClick={() => onTaskSelect('mock-task-id-2')}>
        Select Task 2
      </button>
      <button
        data-testid="double-click-task-btn-2"
        onClick={() => onTaskDoubleClick?.('mock-task-id-2')}
      >
        Double-Click Task 2
      </button>
    </>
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
    jest.spyOn(document, 'hasFocus').mockReturnValue(true);
    capturedTaskDetailPanelProps = {};
    capturedViewBacklinksCallback = null;
    capturedViewHistoryCallback = null;
    capturedPrintCallback = null;
    capturedOnSelectTask = null;
    capturedOnViewModeChanged = null;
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
    mockElectronAPI.menu.onPrint.mockImplementation((cb: () => void) => {
      capturedPrintCallback = cb;
      return jest.fn();
    });
    mockElectronAPI.project.onSelectTask.mockImplementation(
      (cb: (data: { projectId: string; taskId: string }) => void) => {
        capturedOnSelectTask = cb;
        return jest.fn();
      }
    );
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

  it('switches view mode when a change arrives from elsewhere (e.g. CLI/remote) (gh#115)', async () => {
    mockElectronAPI.project.getViewMode.mockResolvedValue('kanban');

    render(
      <DndWrapper>
        <ProjectWindow projectId={MOCK_PROJECT_ID} />
      </DndWrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId('select-task-btn')).toBeInTheDocument();
    });

    expect(capturedOnViewModeChanged).not.toBeNull();
    act(() => {
      capturedOnViewModeChanged?.({ projectId: MOCK_PROJECT_ID, viewMode: 'list' });
    });

    await waitFor(() => {
      expect(screen.getByTestId('select-task-list-btn')).toBeInTheDocument();
    });
  });

  it('ignores a view-mode change for a different project', async () => {
    mockElectronAPI.project.getViewMode.mockResolvedValue('kanban');

    render(
      <DndWrapper>
        <ProjectWindow projectId={MOCK_PROJECT_ID} />
      </DndWrapper>
    );

    await waitFor(() => {
      expect(screen.getByTestId('select-task-btn')).toBeInTheDocument();
    });

    act(() => {
      capturedOnViewModeChanged?.({ projectId: 'some-other-project-id', viewMode: 'list' });
    });

    expect(screen.getByTestId('select-task-btn')).toBeInTheDocument();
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

    it('focuses and selects the search box on Cmd+Shift+F', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );
      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });
      const searchInput = screen.getByPlaceholderText('Search tasks...');
      fireEvent.change(searchInput, { target: { value: 'abc' } });
      expect(searchInput).not.toHaveFocus();

      fireEvent.keyDown(window, { key: 'F', metaKey: true, shiftKey: true });

      expect(searchInput).toHaveFocus();
    });

    it('focuses the search box on the menu Find command', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );
      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });
      const searchInput = screen.getByPlaceholderText('Search tasks...');
      act(() => {
        capturedFindCallback?.();
      });
      expect(searchInput).toHaveFocus();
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

    it('does not open backlinks panel when the window is not focused (GH #72 — safeBroadcast reaches every window)', async () => {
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

      jest.spyOn(document, 'hasFocus').mockReturnValue(false);

      await act(async () => {
        capturedViewBacklinksCallback?.();
      });

      expect(capturedTaskDetailPanelProps['showBacklinksPanel']).toBe(false);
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

    it('does not open history panel when the window is not focused (GH #72 — safeBroadcast reaches every window)', async () => {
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

      jest.spyOn(document, 'hasFocus').mockReturnValue(false);

      await act(async () => {
        capturedViewHistoryCallback?.();
      });

      expect(capturedTaskDetailPanelProps['showHistoryPanel']).toBe(false);
    });
  });

  describe('Print (gh#104)', () => {
    it('opens a task print preview when onPrint fires with a task selected', async () => {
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

      capturedPrintCallback?.();

      await waitFor(() => {
        expect(mockElectronAPI.window.openPrintPreviewForTask).toHaveBeenCalledWith('mock-task-id');
      });
    });

    it('does not open a print preview when no task is selected', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      capturedPrintCallback?.();

      expect(mockElectronAPI.window.openPrintPreviewForTask).not.toHaveBeenCalled();
    });

    it('does not open print preview when the window is not focused (GH #72 — safeBroadcast reaches every window)', async () => {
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

      jest.spyOn(document, 'hasFocus').mockReturnValue(false);

      capturedPrintCallback?.();

      expect(mockElectronAPI.window.openPrintPreviewForTask).not.toHaveBeenCalled();
    });
  });

  describe('Back/Forward Navigation', () => {
    it('enables back/forward and navigates between two selected tasks', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      // Select first task
      fireEvent.click(screen.getByTestId('select-task-btn'));
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['taskId']).toBe('mock-task-id');
      });
      expect(capturedTaskDetailPanelProps['canGoBack']).toBe(false);
      expect(capturedTaskDetailPanelProps['canGoForward']).toBe(false);

      // Select second task
      fireEvent.click(screen.getByTestId('select-task-btn-2'));
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['taskId']).toBe('mock-task-id-2');
      });
      expect(capturedTaskDetailPanelProps['canGoBack']).toBe(true);
      expect(capturedTaskDetailPanelProps['canGoForward']).toBe(false);

      // Go back
      (capturedTaskDetailPanelProps['onGoBack'] as () => void)();
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['taskId']).toBe('mock-task-id');
      });
      expect(capturedTaskDetailPanelProps['canGoBack']).toBe(false);
      expect(capturedTaskDetailPanelProps['canGoForward']).toBe(true);

      // Go forward
      (capturedTaskDetailPanelProps['onGoForward'] as () => void)();
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['taskId']).toBe('mock-task-id-2');
      });
      expect(capturedTaskDetailPanelProps['canGoBack']).toBe(true);
      expect(capturedTaskDetailPanelProps['canGoForward']).toBe(false);
    });

    it('pushes a history entry on double-click selection', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      // Select first task (single click)
      fireEvent.click(screen.getByTestId('select-task-btn'));
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['taskId']).toBe('mock-task-id');
      });

      // Double-click a second task (opens elsewhere, but also updates local selection)
      fireEvent.click(screen.getByTestId('double-click-task-btn-2'));
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['taskId']).toBe('mock-task-id-2');
      });
      expect(capturedTaskDetailPanelProps['canGoBack']).toBe(true);

      // Back should return to the first task
      (capturedTaskDetailPanelProps['onGoBack'] as () => void)();
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['taskId']).toBe('mock-task-id');
      });
    });

    it('does not push a history entry for externally-triggered selection (onSelectTask IPC)', async () => {
      render(
        <DndWrapper>
          <ProjectWindow projectId={MOCK_PROJECT_ID} />
        </DndWrapper>
      );

      await waitFor(() => {
        expect(mockElectronAPI.project.getViewMode).toHaveBeenCalled();
      });

      // Select first task locally
      fireEvent.click(screen.getByTestId('select-task-btn'));
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['taskId']).toBe('mock-task-id');
      });
      expect(capturedTaskDetailPanelProps['canGoBack']).toBe(false);

      // Simulate an externally-triggered selection (task link clicked in another window)
      capturedOnSelectTask?.({ projectId: MOCK_PROJECT_ID, taskId: 'mock-task-id-2' });
      await waitFor(() => {
        expect(capturedTaskDetailPanelProps['taskId']).toBe('mock-task-id-2');
      });

      // Should NOT be navigable back to the externally-selected task's predecessor via history,
      // since the external selection must not have been pushed
      expect(capturedTaskDetailPanelProps['canGoBack']).toBe(false);
    });
  });
});
