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
  const defaultProps = {
    selectedProjectId: null as string | null,
    onProjectSelect: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseProjects.mockReturnValue({
      projects: [],
      loading: false,
      error: null,
    });
  });

  it('renders Projects header', () => {
    render(<ProjectsSection {...defaultProps} />);

    expect(screen.getByText('Projects')).toBeInTheDocument();
  });

  it('shows loading spinner when loading', () => {
    mockUseProjects.mockReturnValue({
      projects: [],
      loading: true,
      error: null,
    });

    render(<ProjectsSection {...defaultProps} />);

    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('shows "No projects yet" when no projects exist', () => {
    mockUseProjects.mockReturnValue({
      projects: [],
      loading: false,
      error: null,
    });

    render(<ProjectsSection {...defaultProps} />);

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

    render(<ProjectsSection {...defaultProps} />);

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

    render(<ProjectsSection {...defaultProps} />);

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

    render(<ProjectsSection {...defaultProps} />);

    expect(screen.getByText('Active Project')).toBeInTheDocument();
    expect(screen.queryByText('Deleted Project')).not.toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument(); // Only 1 active project
  });

  it('calls onProjectSelect when project is clicked', () => {
    const handleSelect = jest.fn();
    mockUseProjects.mockReturnValue({
      projects: [createMockProject({ id: 'proj-1', name: 'Clickable Project' })],
      loading: false,
      error: null,
    });

    render(<ProjectsSection {...defaultProps} onProjectSelect={handleSelect} />);

    fireEvent.click(screen.getByText('Clickable Project'));

    expect(handleSelect).toHaveBeenCalledWith('proj-1');
  });

  it('deselects project when clicking already selected project', () => {
    const handleSelect = jest.fn();
    mockUseProjects.mockReturnValue({
      projects: [createMockProject({ id: 'proj-1', name: 'Selected Project' })],
      loading: false,
      error: null,
    });

    render(<ProjectsSection selectedProjectId="proj-1" onProjectSelect={handleSelect} />);

    fireEvent.click(screen.getByText('Selected Project'));

    expect(handleSelect).toHaveBeenCalledWith(null);
  });

  it('highlights selected project', () => {
    mockUseProjects.mockReturnValue({
      projects: [
        createMockProject({ id: 'proj-1', name: 'Selected Project' }),
        createMockProject({ id: 'proj-2', name: 'Other Project' }),
      ],
      loading: false,
      error: null,
    });

    render(<ProjectsSection {...defaultProps} selectedProjectId="proj-1" />);

    // The selected project should have Mui-selected class
    const selectedButton = screen.getByText('Selected Project').closest('div[role="button"]');
    expect(selectedButton).toHaveClass('Mui-selected');
  });

  it('shows close icon on selected project to indicate it can be deselected', () => {
    mockUseProjects.mockReturnValue({
      projects: [
        createMockProject({ id: 'proj-1', name: 'Selected Project' }),
        createMockProject({ id: 'proj-2', name: 'Other Project' }),
      ],
      loading: false,
      error: null,
    });

    render(<ProjectsSection {...defaultProps} selectedProjectId="proj-1" />);

    // The selected project should have a close icon (SVG)
    const selectedButton = screen.getByText('Selected Project').closest('div[role="button"]');
    const closeIcon = selectedButton?.querySelector('svg[data-testid="CloseIcon"]');
    expect(closeIcon).toBeInTheDocument();

    // The unselected project should not have a close icon
    const otherButton = screen.getByText('Other Project').closest('div[role="button"]');
    const otherCloseIcon = otherButton?.querySelector('svg[data-testid="CloseIcon"]');
    expect(otherCloseIcon).not.toBeInTheDocument();
  });

  it('can collapse and expand the section', async () => {
    mockUseProjects.mockReturnValue({
      projects: [createMockProject({ id: 'proj-1', name: 'Test Project' })],
      loading: false,
      error: null,
    });

    render(<ProjectsSection {...defaultProps} />);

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
});
