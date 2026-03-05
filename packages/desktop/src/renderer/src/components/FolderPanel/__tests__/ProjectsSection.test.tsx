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
const mockDeleteProject = jest.fn();
const mockRestoreProject = jest.fn();
const mockPurgeProject = jest.fn();
const mockAppStateGet = jest.fn().mockResolvedValue(null);
const mockAppStateSet = jest.fn().mockResolvedValue(undefined);

const noop = () => {};

// Setup window.electronAPI mock
Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    project: {
      openWindow: mockOpenWindow,
      delete: mockDeleteProject,
      restore: mockRestoreProject,
      purge: mockPurgeProject,
      onCreated: jest.fn().mockReturnValue(noop),
      onUpdated: jest.fn().mockReturnValue(noop),
      onDeleted: jest.fn().mockReturnValue(noop),
      onPurged: jest.fn().mockReturnValue(noop),
    },
    sd: {
      list: jest.fn().mockResolvedValue([]),
      getCloudStoragePaths: jest.fn().mockResolvedValue({}),
    },
    appState: {
      get: mockAppStateGet,
      set: mockAppStateSet,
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
    description: string | null;
    defaultFolderId: string | null;
    taskCount: number;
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
  description: null,
  created: Date.now(),
  modified: Date.now(),
  taskCount: 0,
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
    mockDeleteProject.mockResolvedValue(undefined);
    mockRestoreProject.mockResolvedValue(undefined);
    mockPurgeProject.mockResolvedValue(0);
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

  describe('Create button', () => {
    it('shows + button in header', () => {
      render(<ProjectsSection />);

      expect(screen.getByTitle('Create project')).toBeInTheDocument();
    });

    it('opens create project dialog when + button is clicked', async () => {
      render(<ProjectsSection />);

      fireEvent.click(screen.getByTitle('Create project'));

      await waitFor(() => {
        expect(screen.getByText('Create Project')).toBeInTheDocument();
      });
    });
  });

  describe('Overflow menu', () => {
    it('shows overflow menu button in header', () => {
      render(<ProjectsSection />);

      expect(screen.getByTitle('Project options')).toBeInTheDocument();
    });

    it('opens menu with Show Deleted toggle', async () => {
      render(<ProjectsSection />);

      fireEvent.click(screen.getByTitle('Project options'));

      await waitFor(() => {
        expect(screen.getByText('Show Deleted')).toBeInTheDocument();
      });
    });

    it('toggles showing deleted projects', async () => {
      mockUseProjects.mockReturnValue({
        projects: [
          createMockProject({ id: 'proj-1', name: 'Active Project', deleted: false }),
          createMockProject({ id: 'proj-2', name: 'Deleted Project', deleted: true }),
        ],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      // Deleted project not visible initially
      expect(screen.queryByText('Deleted Project')).not.toBeInTheDocument();

      // Open overflow menu and click Show Deleted
      fireEvent.click(screen.getByTitle('Project options'));
      await waitFor(() => {
        expect(screen.getByText('Show Deleted')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByText('Show Deleted'));

      // Now deleted project should be visible
      await waitFor(() => {
        expect(screen.getByText('Deleted Project')).toBeInTheDocument();
      });
    });
  });

  describe('Three-dot menu on project items', () => {
    it('shows three-dot menu on project items', () => {
      mockUseProjects.mockReturnValue({
        projects: [createMockProject({ id: 'proj-1', name: 'My Project' })],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      const moreButtons = screen.getAllByTestId('MoreVertIcon');
      expect(moreButtons.length).toBeGreaterThan(0);
    });

    it('shows Edit and Delete for active projects', async () => {
      mockUseProjects.mockReturnValue({
        projects: [createMockProject({ id: 'proj-1', name: 'My Project' })],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      const moreButton = screen.getAllByTestId('MoreVertIcon')[0]!;
      fireEvent.click(moreButton.closest('button')!);

      await waitFor(() => {
        expect(screen.getByText('Edit')).toBeInTheDocument();
        expect(screen.getByText('Delete')).toBeInTheDocument();
      });
    });

    it('shows delete confirmation dialog', async () => {
      mockUseProjects.mockReturnValue({
        projects: [createMockProject({ id: 'proj-1', name: 'My Project' })],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      // Open three-dot menu
      const moreButton = screen.getAllByTestId('MoreVertIcon')[0]!;
      fireEvent.click(moreButton.closest('button')!);

      await waitFor(() => {
        expect(screen.getByText('Delete')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText('Delete'));

      await waitFor(() => {
        expect(
          screen.getByText(/Are you sure you want to delete "My Project"/)
        ).toBeInTheDocument();
      });
    });

    it('calls delete API after confirmation', async () => {
      mockUseProjects.mockReturnValue({
        projects: [createMockProject({ id: 'proj-1', name: 'My Project' })],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      // Open three-dot menu → Delete → Confirm
      const moreButton = screen.getAllByTestId('MoreVertIcon')[0]!;
      fireEvent.click(moreButton.closest('button')!);
      await waitFor(() => expect(screen.getByText('Delete')).toBeInTheDocument());
      fireEvent.click(screen.getByText('Delete'));
      await waitFor(() => expect(screen.getByText(/Are you sure/)).toBeInTheDocument());

      fireEvent.click(screen.getByRole('button', { name: /^Delete$/i }));

      await waitFor(() => {
        expect(mockDeleteProject).toHaveBeenCalledWith('proj-1');
      });
    });

    it('shows Restore and Purge for deleted projects', async () => {
      mockUseProjects.mockReturnValue({
        projects: [
          createMockProject({ id: 'proj-1', name: 'Active' }),
          createMockProject({ id: 'proj-2', name: 'Deleted One', deleted: true }),
        ],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      // Enable show deleted
      fireEvent.click(screen.getByTitle('Project options'));
      await waitFor(() => expect(screen.getByText('Show Deleted')).toBeInTheDocument());
      fireEvent.click(screen.getByText('Show Deleted'));

      await waitFor(() => {
        expect(screen.getByText('Deleted One')).toBeInTheDocument();
      });

      // Open three-dot on the deleted project
      const moreButtons = screen.getAllByTestId('MoreVertIcon');
      // The deleted project's more button (second item)
      fireEvent.click(moreButtons[moreButtons.length - 1]!.closest('button')!);

      await waitFor(() => {
        expect(screen.getByText('Restore')).toBeInTheDocument();
        expect(screen.getByText('Purge Forever')).toBeInTheDocument();
      });
    });

    it('calls restore API when Restore is clicked', async () => {
      mockUseProjects.mockReturnValue({
        projects: [createMockProject({ id: 'proj-2', name: 'Deleted One', deleted: true })],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      // Enable show deleted
      fireEvent.click(screen.getByTitle('Project options'));
      await waitFor(() => expect(screen.getByText('Show Deleted')).toBeInTheDocument());
      fireEvent.click(screen.getByText('Show Deleted'));

      await waitFor(() => {
        expect(screen.getByText('Deleted One')).toBeInTheDocument();
      });

      // Open three-dot → Restore
      const moreButton = screen.getAllByTestId('MoreVertIcon')[0]!;
      fireEvent.click(moreButton.closest('button')!);
      await waitFor(() => expect(screen.getByText('Restore')).toBeInTheDocument());
      fireEvent.click(screen.getByText('Restore'));

      await waitFor(() => {
        expect(mockRestoreProject).toHaveBeenCalledWith('proj-2');
      });
    });

    it('shows purge confirmation dialog', async () => {
      mockUseProjects.mockReturnValue({
        projects: [createMockProject({ id: 'proj-2', name: 'Deleted One', deleted: true })],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      // Enable show deleted
      fireEvent.click(screen.getByTitle('Project options'));
      await waitFor(() => expect(screen.getByText('Show Deleted')).toBeInTheDocument());
      fireEvent.click(screen.getByText('Show Deleted'));

      await waitFor(() => {
        expect(screen.getByText('Deleted One')).toBeInTheDocument();
      });

      // Open three-dot → Purge Forever
      const moreButton = screen.getAllByTestId('MoreVertIcon')[0]!;
      fireEvent.click(moreButton.closest('button')!);
      await waitFor(() => expect(screen.getByText('Purge Forever')).toBeInTheDocument());
      fireEvent.click(screen.getByText('Purge Forever'));

      await waitFor(() => {
        expect(screen.getByText(/permanently delete "Deleted One"/)).toBeInTheDocument();
      });
    });
  });

  describe('Expansion state persistence', () => {
    it('loads saved collapsed state on mount', async () => {
      mockAppStateGet.mockResolvedValue('false');
      mockUseProjects.mockReturnValue({
        projects: [createMockProject({ id: 'proj-1', name: 'Test Project' })],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      await waitFor(() => {
        expect(mockAppStateGet).toHaveBeenCalledWith('projectsSectionExpanded');
      });

      // Should start collapsed since saved state is 'false'
      await waitFor(() => {
        expect(screen.queryByText('Test Project')).not.toBeVisible();
      });
    });

    it('defaults to expanded when no saved state exists', async () => {
      mockAppStateGet.mockResolvedValue(null);
      mockUseProjects.mockReturnValue({
        projects: [createMockProject({ id: 'proj-1', name: 'Test Project' })],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      await waitFor(() => {
        expect(mockAppStateGet).toHaveBeenCalledWith('projectsSectionExpanded');
      });

      // Should be expanded (default)
      expect(screen.getByText('Test Project')).toBeVisible();
    });

    it('saves state when toggled', async () => {
      mockAppStateGet.mockResolvedValue(null);
      mockUseProjects.mockReturnValue({
        projects: [createMockProject({ id: 'proj-1', name: 'Test Project' })],
        loading: false,
        error: null,
      });

      render(<ProjectsSection />);

      // Wait for initial load
      await waitFor(() => {
        expect(mockAppStateGet).toHaveBeenCalledWith('projectsSectionExpanded');
      });

      // Collapse
      fireEvent.click(screen.getByText('Projects'));

      await waitFor(() => {
        expect(mockAppStateSet).toHaveBeenCalledWith('projectsSectionExpanded', 'false');
      });

      // Expand again
      fireEvent.click(screen.getByText('Projects'));

      await waitFor(() => {
        expect(mockAppStateSet).toHaveBeenCalledWith('projectsSectionExpanded', 'true');
      });
    });
  });
});
