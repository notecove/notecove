/**
 * ProjectsSection Component Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ProjectsSection } from '../ProjectsSection';

// Mock useProjects hook
jest.mock('../../../hooks/useTasks', () => ({
  useProjects: jest.fn(),
}));

import { useProjects } from '../../../hooks/useTasks';
const mockUseProjects = useProjects as jest.MockedFunction<typeof useProjects>;

// Mock electronAPI
const mockOpenWindow = jest.fn();

// Setup window.electronAPI mock
Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    project: {
      openWindow: mockOpenWindow,
    },
  },
});

// Mock project data
const createMockProject = (
  overrides: Partial<{
    id: string;
    sdId: string;
    name: string;
    slugPrefix: string;
    deleted: boolean;
  }> = {}
) => ({
  id: 'project-1',
  sdId: 'sd-1',
  name: 'Test Project',
  slugPrefix: 'test',
  deleted: false,
  stateCount: 3,
  typeCount: 2,
  defaultFolderId: null,
  created: Date.now(),
  modified: Date.now(),
  ...overrides,
});

describe('ProjectsSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseProjects.mockReturnValue({
      projects: [],
      loading: false,
      error: null,
    });
    mockOpenWindow.mockResolvedValue(undefined);
  });

  it('renders Projects header', () => {
    render(<ProjectsSection />);

    expect(screen.getByText('Projects')).toBeInTheDocument();
  });

  it('shows loading spinner when loading', () => {
    mockUseProjects.mockReturnValue({
      projects: [],
      loading: true,
      error: null,
    });

    render(<ProjectsSection />);

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('shows "No projects yet" when no projects exist', () => {
    mockUseProjects.mockReturnValue({
      projects: [],
      loading: false,
      error: null,
    });

    render(<ProjectsSection />);

    expect(screen.getByText('No projects yet')).toBeInTheDocument();
  });

  it('displays project list', () => {
    mockUseProjects.mockReturnValue({
      projects: [
        createMockProject({ id: 'proj-1', name: 'Project Alpha' }),
        createMockProject({ id: 'proj-2', name: 'Project Beta' }),
      ],
      loading: false,
      error: null,
    });

    render(<ProjectsSection />);

    expect(screen.getByText('Project Alpha')).toBeInTheDocument();
    expect(screen.getByText('Project Beta')).toBeInTheDocument();
  });

  it('shows project count badge', () => {
    mockUseProjects.mockReturnValue({
      projects: [
        createMockProject({ id: 'proj-1', name: 'Project 1' }),
        createMockProject({ id: 'proj-2', name: 'Project 2' }),
        createMockProject({ id: 'proj-3', name: 'Project 3' }),
      ],
      loading: false,
      error: null,
    });

    render(<ProjectsSection />);

    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('excludes deleted projects from list and count', () => {
    mockUseProjects.mockReturnValue({
      projects: [
        createMockProject({ id: 'proj-1', name: 'Active Project', deleted: false }),
        createMockProject({ id: 'proj-2', name: 'Deleted Project', deleted: true }),
      ],
      loading: false,
      error: null,
    });

    render(<ProjectsSection />);

    expect(screen.getByText('Active Project')).toBeInTheDocument();
    expect(screen.queryByText('Deleted Project')).not.toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument(); // Only 1 active project
  });

  it('calls openWindow IPC when project is clicked', async () => {
    mockUseProjects.mockReturnValue({
      projects: [createMockProject({ id: 'proj-1', name: 'Clickable Project' })],
      loading: false,
      error: null,
    });

    render(<ProjectsSection />);

    fireEvent.click(screen.getByText('Clickable Project'));

    await waitFor(() => {
      expect(mockOpenWindow).toHaveBeenCalledWith('proj-1');
    });
  });

  it('can collapse and expand the section', async () => {
    mockUseProjects.mockReturnValue({
      projects: [createMockProject({ id: 'proj-1', name: 'Test Project' })],
      loading: false,
      error: null,
    });

    render(<ProjectsSection />);

    // Initially expanded, project should be visible
    expect(screen.getByText('Test Project')).toBeVisible();

    // Click header to collapse
    fireEvent.click(screen.getByText('Projects'));

    // Project should no longer be visible (collapsed)
    await waitFor(() => {
      expect(screen.queryByText('Test Project')).not.toBeVisible();
    });

    // Click header to expand again
    fireEvent.click(screen.getByText('Projects'));

    // Project should be visible again
    await waitFor(() => {
      expect(screen.getByText('Test Project')).toBeVisible();
    });
  });

  it('logs error if openWindow fails', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    const error = new Error('Failed to open window');
    mockOpenWindow.mockRejectedValue(error);

    mockUseProjects.mockReturnValue({
      projects: [createMockProject({ id: 'proj-1', name: 'Project' })],
      loading: false,
      error: null,
    });

    render(<ProjectsSection />);

    fireEvent.click(screen.getByText('Project'));

    await waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        '[ProjectsSection] Failed to open project window:',
        error
      );
    });

    consoleErrorSpy.mockRestore();
  });
});
