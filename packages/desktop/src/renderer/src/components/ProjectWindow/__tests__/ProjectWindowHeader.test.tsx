/**
 * ProjectWindowHeader Component Tests
 *
 * Tests for the search UI functionality in the project window header.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ProjectWindowHeader } from '../ProjectWindowHeader';

// Mock electron API
const mockElectronAPI = {
  project: {
    get: jest.fn(),
  },
  tag: {
    getAll: jest.fn().mockResolvedValue([]),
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
  useProjectStates: () => ({ states: [], loading: false }),
  useProjectTypes: () => ({ types: [], loading: false }),
  useProjectTasks: () => ({
    tasks: [
      {
        id: 't1',
        title: 'Epic',
        stateId: 's1',
        typeId: null,
        typeIds: [],
        priority: 3,
        parentTaskId: null,
        created: 1,
        modified: 2,
        slug: { full: 'PRJ-1:x', short: 'PRJ-1', uniquePrefix: '1', rest: '' },
      },
    ],
    loading: false,
  }),
}));

jest.mock('../../../hooks/useNoteTags', () => ({
  useNoteTags: () => ({}),
}));

// Mock CreateTaskDialog to avoid complex nested dependencies
jest.mock('../../CreateTaskDialog', () => ({
  CreateTaskDialog: () => null,
}));

// Valid EntityId for testing
const MOCK_PROJECT_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('ProjectWindowHeader - Search UI', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'electronAPI', {
      writable: true,
      value: mockElectronAPI,
    });
  });

  const defaultProps = {
    projectId: MOCK_PROJECT_ID,
    viewMode: 'kanban' as const,
    onViewModeToggle: jest.fn(),
    onTaskCreated: jest.fn(),
    searchQuery: '',
    onSearchChange: jest.fn(),
    onClearSearch: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders search input with placeholder', () => {
    render(<ProjectWindowHeader {...defaultProps} />);

    const searchInput = screen.getByPlaceholderText('Search tasks...');
    expect(searchInput).toBeInTheDocument();
  });

  it('search input has appropriate aria-label for accessibility', () => {
    render(<ProjectWindowHeader {...defaultProps} />);

    const searchInput = screen.getByLabelText('Search tasks');
    expect(searchInput).toBeInTheDocument();
  });

  it('search input displays current searchQuery value', () => {
    render(<ProjectWindowHeader {...defaultProps} searchQuery="test query" />);

    const searchInput = screen.getByPlaceholderText('Search tasks...');
    expect(searchInput).toHaveValue('test query');
  });

  it('calls onSearchChange when typing in search input', () => {
    const onSearchChange = jest.fn();
    render(<ProjectWindowHeader {...defaultProps} onSearchChange={onSearchChange} />);

    const searchInput = screen.getByPlaceholderText('Search tasks...');
    fireEvent.change(searchInput, { target: { value: 'new search' } });

    expect(onSearchChange).toHaveBeenCalledWith('new search');
  });

  it('does not show clear button when search is empty', () => {
    render(<ProjectWindowHeader {...defaultProps} searchQuery="" />);

    const clearButton = screen.queryByLabelText('Clear search');
    expect(clearButton).not.toBeInTheDocument();
  });

  it('shows clear button when search has text', () => {
    render(<ProjectWindowHeader {...defaultProps} searchQuery="some text" />);

    const clearButton = screen.getByLabelText('Clear search');
    expect(clearButton).toBeInTheDocument();
  });

  it('calls onClearSearch when clear button is clicked', () => {
    const onClearSearch = jest.fn();
    render(
      <ProjectWindowHeader
        {...defaultProps}
        searchQuery="some text"
        onClearSearch={onClearSearch}
      />
    );

    const clearButton = screen.getByLabelText('Clear search');
    fireEvent.click(clearButton);

    expect(onClearSearch).toHaveBeenCalled();
  });

  it('calls onClearSearch when Escape key is pressed in search input', () => {
    const onClearSearch = jest.fn();
    render(
      <ProjectWindowHeader
        {...defaultProps}
        searchQuery="some text"
        onClearSearch={onClearSearch}
      />
    );

    const searchInput = screen.getByPlaceholderText('Search tasks...');
    fireEvent.keyDown(searchInput, { key: 'Escape' });

    expect(onClearSearch).toHaveBeenCalled();
  });

  it('does not call onClearSearch on Escape when search is empty', () => {
    const onClearSearch = jest.fn();
    render(<ProjectWindowHeader {...defaultProps} searchQuery="" onClearSearch={onClearSearch} />);

    const searchInput = screen.getByPlaceholderText('Search tasks...');
    fireEvent.keyDown(searchInput, { key: 'Escape' });

    expect(onClearSearch).not.toHaveBeenCalled();
  });
});

describe('ProjectWindowHeader - ad hoc filters', () => {
  const baseProps = {
    projectId: MOCK_PROJECT_ID,
    viewMode: 'kanban' as const,
    onViewModeToggle: jest.fn(),
    onTaskCreated: jest.fn(),
    searchQuery: '',
    onSearchChange: jest.fn(),
    onClearSearch: jest.fn(),
    adhocFilter: {},
    onAdhocFilterChange: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders a filter button next to the search box', () => {
    render(<ProjectWindowHeader {...baseProps} />);
    expect(screen.getByRole('button', { name: 'Filter tasks' })).toBeInTheDocument();
  });

  it('opens the filter popover from the button', () => {
    render(<ProjectWindowHeader {...baseProps} />);
    expect(screen.queryByRole('dialog', { name: /task filters/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Filter tasks' }));
    expect(screen.getByRole('dialog', { name: /task filters/i })).toBeInTheDocument();
  });

  it('marks the button when filters are active', () => {
    render(<ProjectWindowHeader {...baseProps} adhocFilter={{ priorities: [1] }} />);
    expect(screen.getByRole('button', { name: 'Filter tasks (active)' })).toBeInTheDocument();
  });

  it('forwards popover edits to onAdhocFilterChange', () => {
    render(<ProjectWindowHeader {...baseProps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filter tasks' }));
    fireEvent.click(screen.getByLabelText('No blockers'));
    expect(baseProps.onAdhocFilterChange).toHaveBeenCalledWith({ blockerFilter: ['none'] });
  });

  it('shows a removable subtree chip and a Clear filters action', () => {
    render(<ProjectWindowHeader {...baseProps} adhocFilter={{ subtreeTaskId: 't1' }} />);
    expect(screen.getByText('Subtree: PRJ-1 Epic')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(baseProps.onAdhocFilterChange).toHaveBeenCalledWith({});
  });

  it('shows no filter row when nothing is active', () => {
    render(<ProjectWindowHeader {...baseProps} />);
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('announces unrecognised operators in the search box', () => {
    render(<ProjectWindowHeader {...baseProps} searchQuery="state:nope hello" />);
    expect(screen.getByRole('status')).toHaveTextContent('Not recognised: state:nope');
  });

  it('attaches searchInputRef to the search input', () => {
    const ref = { current: null as HTMLInputElement | null };
    render(<ProjectWindowHeader {...baseProps} searchInputRef={ref} />);
    expect(ref.current).toBe(screen.getByLabelText('Search tasks'));
  });
});
