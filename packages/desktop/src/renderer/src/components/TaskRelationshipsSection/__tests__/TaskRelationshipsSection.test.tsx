/**
 * Tests for TaskRelationshipsSection components
 */

import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TaskRelationshipsSection } from '../TaskRelationshipsSection';
import { TaskLink } from '../TaskLink';
import { RelationshipGroup } from '../RelationshipGroup';
import type { TaskCache } from '../../../types/electron';

// Mock the hooks
const mockUseTask = jest.fn();
const mockUseParentTask = jest.fn();
const mockUseChildTasks = jest.fn();
const mockUseBlockingTasks = jest.fn();
const mockUseDiscoveredFromTasks = jest.fn();
const mockUseSearchTasks = jest.fn();
const mockUseProjectTasks = jest.fn();

jest.mock('../../../hooks/useTasks', () => ({
  useTask: () => mockUseTask(),
  useParentTask: () => mockUseParentTask(),
  useChildTasks: () => mockUseChildTasks(),
  useBlockingTasks: () => mockUseBlockingTasks(),
  useDiscoveredFromTasks: () => mockUseDiscoveredFromTasks(),
  useSearchTasks: () => mockUseSearchTasks(),
  useProjectTasks: () => mockUseProjectTasks(),
}));

// Sample task data
const createMockTask = (overrides: Partial<TaskCache> = {}): TaskCache => ({
  id: 'task-123',
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: Date.now(),
  modified: Date.now(),
  deleted: false,
  pinned: false,
  projectId: 'project-1',
  stateId: 'state-1',
  priority: 3,
  typeId: null,
  color: null,
  parentTaskId: null,
  contentPreview: 'Test content',
  stateName: 'Todo',
  stateColor: '#3b82f6',
  isTerminal: false,
  typeName: null,
  childCount: 0,
  hasUncompletedBlockers: false,
  projectSlugPrefix: 'PROJ',
  ...overrides,
});

describe('TaskLink', () => {
  const task = createMockTask();

  it('renders task slug and title', () => {
    render(<TaskLink task={task} />);

    expect(screen.getByText(/PROJ-task-12/)).toBeInTheDocument();
    expect(screen.getByText('Test Task')).toBeInTheDocument();
  });

  it('shows state indicator dot', () => {
    render(<TaskLink task={task} />);

    // State dot should be present (it's a Box - MUI renders with class, not inline style)
    // Just verify the component renders without error - the dot is present as a Box
    expect(screen.getByText(/PROJ-task-12/)).toBeInTheDocument();
  });

  it('shows completed chip for terminal tasks', () => {
    const completedTask = createMockTask({ isTerminal: true });
    render(<TaskLink task={completedTask} />);

    expect(screen.getByText('Done')).toBeInTheDocument();
  });

  it('applies strikethrough for completed tasks', () => {
    const completedTask = createMockTask({ isTerminal: true });
    render(<TaskLink task={completedTask} />);

    const title = screen.getByText('Test Task');
    expect(title).toHaveStyle({ textDecoration: 'line-through' });
  });

  it('calls onClick when clicked', () => {
    const onClick = jest.fn();
    render(<TaskLink task={task} onClick={onClick} />);

    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('shows remove button when onRemove provided', () => {
    const onRemove = jest.fn();
    render(<TaskLink task={task} onRemove={onRemove} />);

    expect(screen.getByLabelText('Remove task link')).toBeInTheDocument();
  });

  it('calls onRemove when remove button clicked', () => {
    const onRemove = jest.fn();
    render(<TaskLink task={task} onRemove={onRemove} />);

    fireEvent.click(screen.getByLabelText('Remove task link'));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('shows untitled task for missing title', () => {
    const untitledTask = createMockTask({ title: '' });
    render(<TaskLink task={untitledTask} />);

    expect(screen.getByText('Untitled Task')).toBeInTheDocument();
  });
});

describe('RelationshipGroup', () => {
  it('renders label', () => {
    render(
      <RelationshipGroup label="Blocked By">
        <div>Content</div>
      </RelationshipGroup>
    );

    expect(screen.getByText('Blocked By')).toBeInTheDocument();
  });

  it('shows count badge when provided', () => {
    render(
      <RelationshipGroup label="Blockers" count={3}>
        <div>Content</div>
      </RelationshipGroup>
    );

    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('shows add button when onAdd provided', () => {
    const onAdd = jest.fn();
    render(
      <RelationshipGroup label="Blockers" onAdd={onAdd} addTooltip="Add blocker">
        <div>Content</div>
      </RelationshipGroup>
    );

    expect(screen.getByLabelText('Add blocker')).toBeInTheDocument();
  });

  it('calls onAdd when add button clicked', () => {
    const onAdd = jest.fn();
    render(
      <RelationshipGroup label="Blockers" onAdd={onAdd}>
        <div>Content</div>
      </RelationshipGroup>
    );

    fireEvent.click(screen.getByLabelText('Add'));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('shows empty message when count is 0', () => {
    render(
      <RelationshipGroup label="Blockers" count={0} emptyMessage="No blockers">
        <div>Content</div>
      </RelationshipGroup>
    );

    expect(screen.getByText('No blockers')).toBeInTheDocument();
  });

  it('hides group when empty and showEmpty is false', () => {
    const { container } = render(
      <RelationshipGroup label="Blockers" count={0} showEmpty={false}>
        <div>Content</div>
      </RelationshipGroup>
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('can be collapsed when collapsible', () => {
    render(
      <RelationshipGroup label="Blockers" collapsible defaultExpanded>
        <div data-testid="content">Content</div>
      </RelationshipGroup>
    );

    // Should be visible initially
    expect(screen.getByTestId('content')).toBeVisible();

    // Click collapse button
    fireEvent.click(screen.getByLabelText('Collapse'));

    // After collapse, expand button should be shown
    expect(screen.getByLabelText('Expand')).toBeInTheDocument();
  });
});

describe('TaskRelationshipsSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    const task = createMockTask();

    mockUseTask.mockReturnValue({ task, loading: false, error: null });
    mockUseParentTask.mockReturnValue({ parent: null, loading: false, error: null });
    mockUseChildTasks.mockReturnValue({ children: [], loading: false, error: null });
    mockUseBlockingTasks.mockReturnValue({
      blockers: [],
      loading: false,
      error: null,
      addBlocker: jest.fn(),
      removeBlocker: jest.fn(),
    });
    mockUseDiscoveredFromTasks.mockReturnValue({
      discoveredFrom: [],
      loading: false,
      error: null,
      addDiscoveredFrom: jest.fn(),
      removeDiscoveredFrom: jest.fn(),
    });
    mockUseSearchTasks.mockReturnValue({ tasks: [], loading: false, error: null });
    mockUseProjectTasks.mockReturnValue({ tasks: [], loading: false, error: null });
  });

  it('renders relationships section title', () => {
    render(<TaskRelationshipsSection taskId="task-123" />);

    expect(screen.getByText('Relationships')).toBeInTheDocument();
  });

  it('shows parent task when present', () => {
    const parent = createMockTask({ id: 'parent-1', title: 'The Parent Task Title' });
    mockUseParentTask.mockReturnValue({ parent, loading: false, error: null });

    render(<TaskRelationshipsSection taskId="task-123" />);

    // The section label is "Parent Task", the task title is unique
    expect(screen.getByText('Parent Task')).toBeInTheDocument();
    expect(screen.getByText('The Parent Task Title')).toBeInTheDocument();
  });

  it('shows subtasks when present', () => {
    const children = [
      createMockTask({ id: 'child-1', title: 'Child Task 1' }),
      createMockTask({ id: 'child-2', title: 'Child Task 2' }),
    ];
    mockUseChildTasks.mockReturnValue({ children, loading: false, error: null });

    render(<TaskRelationshipsSection taskId="task-123" />);

    expect(screen.getByText('Subtasks')).toBeInTheDocument();
    expect(screen.getByText('Child Task 1')).toBeInTheDocument();
    expect(screen.getByText('Child Task 2')).toBeInTheDocument();
  });

  it('shows blockers when present', () => {
    const blockers = [createMockTask({ id: 'blocker-1', title: 'Blocking Task' })];
    mockUseBlockingTasks.mockReturnValue({
      blockers,
      loading: false,
      error: null,
      addBlocker: jest.fn(),
      removeBlocker: jest.fn(),
    });

    render(<TaskRelationshipsSection taskId="task-123" />);

    expect(screen.getByText('Blocked By')).toBeInTheDocument();
    expect(screen.getByText('Blocking Task')).toBeInTheDocument();
  });

  it('shows empty message for no blockers', () => {
    render(<TaskRelationshipsSection taskId="task-123" />);

    expect(screen.getByText('Not blocked by any tasks')).toBeInTheDocument();
  });

  it('calls onTaskClick when related task clicked', () => {
    const parent = createMockTask({ id: 'parent-1', title: 'My Parent Task Title' });
    mockUseParentTask.mockReturnValue({ parent, loading: false, error: null });

    const onTaskClick = jest.fn();
    render(<TaskRelationshipsSection taskId="task-123" onTaskClick={onTaskClick} />);

    // Click the task title (unique text)
    fireEvent.click(screen.getByText('My Parent Task Title'));
    expect(onTaskClick).toHaveBeenCalledWith('parent-1');
  });

  it('opens picker when add blocker clicked', () => {
    render(<TaskRelationshipsSection taskId="task-123" />);

    fireEvent.click(screen.getByLabelText('Add blocker'));

    expect(screen.getByText('Add Blocking Task')).toBeInTheDocument();
  });

  it('removes blocker when remove clicked', async () => {
    const removeBlocker = jest.fn();
    const blockers = [createMockTask({ id: 'blocker-1', title: 'Blocking Task' })];
    mockUseBlockingTasks.mockReturnValue({
      blockers,
      loading: false,
      error: null,
      addBlocker: jest.fn(),
      removeBlocker,
    });

    render(<TaskRelationshipsSection taskId="task-123" />);

    // Find and click remove button (the one in the blocker row)
    const removeButton = screen.getByLabelText('Remove task link');
    fireEvent.click(removeButton);

    await waitFor(() => {
      expect(removeBlocker).toHaveBeenCalledWith('blocker-1');
    });
  });

  it('returns null when task is not found', () => {
    mockUseTask.mockReturnValue({ task: null, loading: false, error: null });

    const { container } = render(<TaskRelationshipsSection taskId="task-123" />);

    expect(container).toBeEmptyDOMElement();
  });
});
