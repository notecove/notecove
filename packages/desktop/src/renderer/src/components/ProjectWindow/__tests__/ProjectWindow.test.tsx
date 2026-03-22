/**
 * ProjectWindow Component Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { ProjectWindow } from '../ProjectWindow';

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
  },
  window: {
    openNoteInNewWindow: jest.fn().mockResolvedValue({ success: true }),
    openTaskInNewWindow: jest.fn().mockResolvedValue({ success: true }),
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

// Wrapper component with DndProvider
const DndWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <DndProvider backend={HTML5Backend}>{children}</DndProvider>
);

// Valid UUID for testing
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
    mockElectronAPI.project.getViewMode.mockResolvedValue('kanban');
    mockElectronAPI.project.setViewMode.mockResolvedValue(undefined);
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
});
