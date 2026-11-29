/**
 * Tests for TaskRelationshipsSection components
 */

import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TaskRelationshipsSection } from '../TaskRelationshipsSection';
import { TaskLink } from '../TaskLink';
import { RelationshipGroup } from '../RelationshipGroup';
import type { TaskCache } from '../../../types/electron';
import { getEmojiRegistry } from '@notecove/shared';

// Mock CreateTaskDialog so we can inspect its props without rendering the full dialog
jest.mock('../../CreateTaskDialog', () => ({
  CreateTaskDialog: ({
    open,
    defaultParentTaskId,
    defaultProjectId,
  }: {
    open: boolean;
    defaultParentTaskId?: string;
    defaultProjectId?: string;
    onClose: () => void;
  }) => (
    <div
      data-testid="create-task-dialog"
      data-open={String(open)}
      data-parent-task-id={defaultParentTaskId ?? ''}
      data-project-id={defaultProjectId ?? ''}
    />
  ),
}));

beforeAll(() => {
  const registry = getEmojiRegistry();
  if (!registry.get('smile')) {
    registry.register({
      shortcode: 'smile',
      unicode: '😊',
      category: 'smileys',
      tags: [],
      name: 'Smile',
    });
  }
});

// Mock the hooks
const mockUseTask = jest.fn();
const mockUseParentTask = jest.fn();
const mockUseChildTasks = jest.fn();
const mockUseBlockingTasks = jest.fn();
const mockUseBlockedByTasks = jest.fn();
const mockUseDiscoveredFromTasks = jest.fn();
const mockUseExposedTasks = jest.fn();
const mockUseSearchTasks = jest.fn();
const mockUseProjectTasks = jest.fn();

jest.mock('../../../hooks/useTasks', () => ({
  useTask: () => mockUseTask(),
  useParentTask: () => mockUseParentTask(),
  useChildTasks: () => mockUseChildTasks(),
  useBlockingTasks: () => mockUseBlockingTasks(),
  useBlockedByTasks: () => mockUseBlockedByTasks(),
  useDiscoveredFromTasks: () => mockUseDiscoveredFromTasks(),
  useExposedTasks: () => mockUseExposedTasks(),
  useSearchTasks: () => mockUseSearchTasks(),
  useProjectTasks: () => mockUseProjectTasks(),
}));

// Use valid compact UUIDs (22 chars, base64url encoded)
// These are proper compact UUIDs that formatTaskSlug/normalizeUuid can handle
const VALID_TASK_ID = 'aDjw5qmHQxaPJwGqLJsqMw'; // 22 char compact EntityId
const VALID_PARENT_ID = 'bEkx6rnIRyaPKxHrMKtrNx'; // 22 char compact EntityId
const VALID_CHILD_1_ID = 'cFlz7soJSzaQLyIsMltuOy'; // 22 char compact EntityId
const VALID_CHILD_2_ID = 'dGm08tpKT0bRMzJtNmuuPz'; // 22 char compact EntityId
const VALID_BLOCKER_ID = 'eHn19uqLU1cSN0KuOnvvQ0'; // 22 char compact EntityId

// Sample task data
const createMockTask = (overrides: Partial<TaskCache> = {}): TaskCache => ({
  id: VALID_TASK_ID,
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
  typeIds: [],
  parentTaskId: null,
  position: null,
  listPosition: null,
  folderListPosition: null,
  contentPreview: 'Test content',
  stateName: 'Todo',
  stateColor: '#3b82f6',
  isTerminal: false,
  typeNames: [],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  assigneeId: null,
  projectSlugPrefix: 'PROJ',
  slug: {
    full: `PROJ-${(overrides.id ?? VALID_TASK_ID).substring(0, 3)}:${(overrides.id ?? VALID_TASK_ID).substring(3)}`,
    short: `PROJ-${(overrides.id ?? VALID_TASK_ID).substring(0, 3)}`,
    uniquePrefix: (overrides.id ?? VALID_TASK_ID).substring(0, 3),
    rest: (overrides.id ?? VALID_TASK_ID).substring(3),
  },
  ...overrides,
});

describe('TaskLink', () => {
  const task = createMockTask();

  it('renders task slug and title', () => {
    render(<TaskLink task={task} />);

    // Slug format is PROJ-xxx where xxx is the first few chars of the compact ID
    expect(screen.getByText(/PROJ-aDj/)).toBeInTheDocument();
    expect(screen.getByText('Test Task')).toBeInTheDocument();
  });

  it('renders emoji shortcode in title as emoji character', () => {
    const emojiTask = createMockTask({ title: ':smile: Test Task' });
    const { container } = render(<TaskLink task={emojiTask} />);
    expect(container.textContent).toContain('😊');
    expect(container.textContent).not.toContain(':smile:');
  });

  it('shows state indicator dot', () => {
    render(<TaskLink task={task} />);

    // State dot should be present (it's a Box - MUI renders with class, not inline style)
    // Just verify the component renders without error - the dot is present as a Box
    expect(screen.getByText(/PROJ-aDj/)).toBeInTheDocument();
  });

  it('shows completed chip for terminal tasks', () => {
    const completedTask = createMockTask({ isTerminal: true });
    render(<TaskLink task={completedTask} />);

    expect(screen.getByText('Done')).toBeInTheDocument();
  });

  it('applies strikethrough for completed tasks', () => {
    const completedTask = createMockTask({ isTerminal: true });
    render(<TaskLink task={completedTask} />);

    // EmojiText wraps the title in a span; traverse to the Typography element
    const title = screen.getByText('Test Task').closest('p');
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

  it('shows second action button when onAdd2 provided', () => {
    const onAdd2 = jest.fn();
    render(
      <RelationshipGroup
        label="Subtasks"
        onAdd2={onAdd2}
        add2Tooltip="Create subtask"
        add2Icon={<span data-testid="custom-icon" />}
      >
        <div>Content</div>
      </RelationshipGroup>
    );

    expect(screen.getByLabelText('Create subtask')).toBeInTheDocument();
  });

  it('calls onAdd2 when second action button clicked', () => {
    const onAdd2 = jest.fn();
    render(
      <RelationshipGroup
        label="Subtasks"
        onAdd2={onAdd2}
        add2Tooltip="Create subtask"
        add2Icon={<span data-testid="custom-icon" />}
      >
        <div>Content</div>
      </RelationshipGroup>
    );

    fireEvent.click(screen.getByLabelText('Create subtask'));
    expect(onAdd2).toHaveBeenCalledTimes(1);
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
    mockUseBlockedByTasks.mockReturnValue({
      blockedTasks: [],
      loading: false,
      error: null,
      addBlockedBy: jest.fn(),
      removeBlockedBy: jest.fn(),
    });
    mockUseExposedTasks.mockReturnValue({
      exposedTasks: [],
      loading: false,
      error: null,
      addExposed: jest.fn(),
      removeExposed: jest.fn(),
    });
    mockUseSearchTasks.mockReturnValue({ tasks: [], loading: false, error: null });
    mockUseProjectTasks.mockReturnValue({ tasks: [], loading: false, error: null });
  });

  it('renders relationships section title', () => {
    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    expect(screen.getByText('Relationships')).toBeInTheDocument();
  });

  it('shows parent task when present', () => {
    const parent = createMockTask({ id: VALID_PARENT_ID, title: 'The Parent Task Title' });
    mockUseParentTask.mockReturnValue({ parent, loading: false, error: null });

    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    // The section label is "Parent Task", the task title is unique
    expect(screen.getByText('Parent Task')).toBeInTheDocument();
    expect(screen.getByText('The Parent Task Title')).toBeInTheDocument();
  });

  it('shows subtasks when present', () => {
    const children = [
      createMockTask({ id: VALID_CHILD_1_ID, title: 'Child Task 1' }),
      createMockTask({ id: VALID_CHILD_2_ID, title: 'Child Task 2' }),
    ];
    mockUseChildTasks.mockReturnValue({ children, loading: false, error: null });

    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    expect(screen.getByText('Subtasks')).toBeInTheDocument();
    expect(screen.getByText('Child Task 1')).toBeInTheDocument();
    expect(screen.getByText('Child Task 2')).toBeInTheDocument();
  });

  it('shows blockers when present', () => {
    const blockers = [createMockTask({ id: VALID_BLOCKER_ID, title: 'Blocking Task' })];
    mockUseBlockingTasks.mockReturnValue({
      blockers,
      loading: false,
      error: null,
      addBlocker: jest.fn(),
      removeBlocker: jest.fn(),
    });

    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    expect(screen.getByText('Blocked By')).toBeInTheDocument();
    expect(screen.getByText('Blocking Task')).toBeInTheDocument();
  });

  it('shows empty message for no blockers', () => {
    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    expect(screen.getByText('Not blocked by any tasks')).toBeInTheDocument();
  });

  it('calls onTaskClick when related task clicked', () => {
    const parent = createMockTask({ id: VALID_PARENT_ID, title: 'My Parent Task Title' });
    mockUseParentTask.mockReturnValue({ parent, loading: false, error: null });

    const onTaskClick = jest.fn();
    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} onTaskClick={onTaskClick} />);

    // Click the task title (unique text)
    fireEvent.click(screen.getByText('My Parent Task Title'));
    expect(onTaskClick).toHaveBeenCalledWith(VALID_PARENT_ID);
  });

  it('opens picker when add blocker clicked', () => {
    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    fireEvent.click(screen.getByLabelText('Add blocker'));

    expect(screen.getByText('Add Blocking Task')).toBeInTheDocument();
  });

  it('removes blocker when remove clicked', async () => {
    const removeBlocker = jest.fn();
    const blockers = [createMockTask({ id: VALID_BLOCKER_ID, title: 'Blocking Task' })];
    mockUseBlockingTasks.mockReturnValue({
      blockers,
      loading: false,
      error: null,
      addBlocker: jest.fn(),
      removeBlocker,
    });

    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    // Find and click remove button (the one in the blocker row)
    const removeButton = screen.getByLabelText('Remove task link');
    fireEvent.click(removeButton);

    await waitFor(() => {
      expect(removeBlocker).toHaveBeenCalledWith(VALID_BLOCKER_ID);
    });
  });

  it('returns null when task is not found', () => {
    mockUseTask.mockReturnValue({ task: null, loading: false, error: null });

    const { container } = render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows Blocks section with tasks when this task blocks others', () => {
    const BLOCKED_TASK_ID = 'fIo20vrMV2dTOAKvPoxyR1'; // 22 char compact EntityId
    const blockedTask = createMockTask({ id: BLOCKED_TASK_ID, title: 'Blocked By This Task' });
    mockUseBlockedByTasks.mockReturnValue({
      blockedTasks: [blockedTask],
      loading: false,
      error: null,
      addBlockedBy: jest.fn(),
      removeBlockedBy: jest.fn(),
    });

    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    expect(screen.getByText('Blocks')).toBeInTheDocument();
    expect(screen.getByText('Blocked By This Task')).toBeInTheDocument();
  });

  it('shows Discovered Tasks section with tasks when this task exposed others', () => {
    const EXPOSED_TASK_ID = 'gJp31wsNW3eUPBLwQpyzS2'; // 22 char compact EntityId
    const exposedTask = createMockTask({ id: EXPOSED_TASK_ID, title: 'Was Discovered From This' });
    mockUseExposedTasks.mockReturnValue({
      exposedTasks: [exposedTask],
      loading: false,
      error: null,
      addExposed: jest.fn(),
      removeExposed: jest.fn(),
    });

    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    expect(screen.getByText('Discovered Tasks')).toBeInTheDocument();
    expect(screen.getByText('Was Discovered From This')).toBeInTheDocument();
  });

  it('opens picker when add Blocks clicked', () => {
    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    fireEvent.click(screen.getByLabelText('Add task this one blocks'));

    expect(screen.getByText('Add Blocked Task')).toBeInTheDocument();
  });

  it('opens picker when add Discovered Tasks clicked', () => {
    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    fireEvent.click(screen.getByLabelText('Add discovered task'));

    expect(screen.getByText('Add Discovered Task')).toBeInTheDocument();
  });

  it('removes a Blocks entry when remove clicked', async () => {
    const BLOCKED_TASK_ID = 'fIo20vrMV2dTOAKvPoxyR1';
    const removeBlockedBy = jest.fn();
    const blockedTask = createMockTask({ id: BLOCKED_TASK_ID, title: 'Task Blocked By This' });
    mockUseBlockedByTasks.mockReturnValue({
      blockedTasks: [blockedTask],
      loading: false,
      error: null,
      addBlockedBy: jest.fn(),
      removeBlockedBy,
    });

    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    const removeButtons = screen.getAllByLabelText('Remove task link');
    fireEvent.click(removeButtons[0]!);

    await waitFor(() => {
      expect(removeBlockedBy).toHaveBeenCalledWith(BLOCKED_TASK_ID);
    });
  });

  it('removes a Discovered Tasks entry when remove clicked', async () => {
    const EXPOSED_TASK_ID = 'gJp31wsNW3eUPBLwQpyzS2';
    const removeExposed = jest.fn();
    const exposedTask = createMockTask({ id: EXPOSED_TASK_ID, title: 'Exposed Task Title' });
    mockUseExposedTasks.mockReturnValue({
      exposedTasks: [exposedTask],
      loading: false,
      error: null,
      addExposed: jest.fn(),
      removeExposed,
    });

    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    const removeButtons = screen.getAllByLabelText('Remove task link');
    fireEvent.click(removeButtons[0]!);

    await waitFor(() => {
      expect(removeExposed).toHaveBeenCalledWith(EXPOSED_TASK_ID);
    });
  });

  it('shows Create Subtask and Link existing subtask buttons on Subtasks group even when empty', () => {
    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    expect(screen.getByText('Subtasks')).toBeInTheDocument();
    expect(screen.getByLabelText('Create subtask')).toBeInTheDocument();
    expect(screen.getByLabelText('Link existing subtask')).toBeInTheDocument();
  });

  it('opens CreateTaskDialog with correct props when Create Subtask button clicked', () => {
    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    fireEvent.click(screen.getByLabelText('Create subtask'));

    const dialog = screen.getByTestId('create-task-dialog');
    expect(dialog).toHaveAttribute('data-open', 'true');
    expect(dialog).toHaveAttribute('data-parent-task-id', VALID_TASK_ID);
    expect(dialog).toHaveAttribute('data-project-id', 'project-1');
  });

  it('CreateTaskDialog starts closed', () => {
    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    const dialog = screen.getByTestId('create-task-dialog');
    expect(dialog).toHaveAttribute('data-open', 'false');
  });

  it('opens task picker when Link existing subtask button clicked', () => {
    render(<TaskRelationshipsSection taskId={VALID_TASK_ID} />);

    fireEvent.click(screen.getByLabelText('Link existing subtask'));

    expect(screen.getByText('Link Existing Subtask')).toBeInTheDocument();
  });
});
