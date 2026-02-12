/**
 * ProjectWindow Component Tests
 */

import { render, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { ProjectWindow } from '../ProjectWindow';

// Mock electron API
const mockElectronAPI = {
  project: {
    getViewMode: jest.fn(),
    setViewMode: jest.fn(),
  },
  task: {
    onDeleted: jest.fn(() => jest.fn()), // Returns cleanup function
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

    // Wait to ensure no premature save
    await new Promise((resolve) => setTimeout(resolve, 100));

    // setViewMode should not be called during initial load
    expect(mockElectronAPI.project.setViewMode).not.toHaveBeenCalled();
  });
});
