/**
 * TaskListCard Component Tests
 *
 * TaskListCard mirrors the kanban TaskCard layout with up/down reorder arrows.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskListCard } from '../TaskListCard';
import type { TaskCache, StateConfig } from '../../../types/electron';
import { getEmojiRegistry } from '@notecove/shared';

beforeAll(() => {
  const registry = getEmojiRegistry();
  if (!registry.get('smile')) {
    registry.register({
      shortcode: 'smile',
      unicode: '\u{1F60A}',
      category: 'smileys',
      tags: [],
      name: 'Smile',
    });
  }
});

// Valid UUIDs for testing
const MOCK_UUIDS = {
  task: '550e8400-e29b-41d4-a716-446655440001',
  project: '550e8400-e29b-41d4-a716-446655440000',
  state: '550e8400-e29b-41d4-a716-446655440020',
};

// Mock task factory
const createMockTask = (overrides: Partial<TaskCache> = {}): TaskCache => ({
  id: MOCK_UUIDS.task,
  projectId: MOCK_UUIDS.project,
  projectSlugPrefix: 'PROJ',
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: null,
  stateId: MOCK_UUIDS.state,
  stateName: 'To Do',
  stateColor: '#888888',
  isTerminal: false,
  priority: 3,
  typeName: null,
  hasUncompletedBlockers: false,
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  modified: Date.now(),
  created: Date.now(),
  deleted: false,
  pinned: false,
  parentTaskId: null,
  contentPreview: '',
  typeId: null,
  position: 'a0',
  listPosition: null,
  folderListPosition: null,
  ...overrides,
});

// Mock state
const createMockState = (overrides: Partial<StateConfig> = {}): StateConfig => ({
  id: MOCK_UUIDS.state,
  name: 'To Do',
  color: '#888888',
  order: 0,
  isTerminal: false,
  ...overrides,
});

describe('TaskListCard', () => {
  const defaultProps = {
    task: createMockTask(),
    state: createMockState(),
    isSelected: false,
    isCompleted: false,
    onSelect: jest.fn(),
    onDoubleClick: jest.fn(),
    onMoveUp: jest.fn(),
    onMoveDown: jest.fn(),
    canMoveUp: true,
    canMoveDown: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders task title', () => {
    render(<TaskListCard {...defaultProps} />);
    expect(screen.getByText('Test Task')).toBeInTheDocument();
  });

  it('renders "Untitled Task" when title is empty', () => {
    const task = createMockTask({ title: '' });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.getByText('Untitled Task')).toBeInTheDocument();
  });

  it('renders task slug in monospace', () => {
    render(<TaskListCard {...defaultProps} />);
    expect(screen.getByText(/PROJ-/)).toBeInTheDocument();
  });

  it('renders state color as left border', () => {
    const state = createMockState({ color: '#22C55E' });
    render(<TaskListCard {...defaultProps} state={state} />);
    const container = screen.getByTestId('task-card');
    expect(container).toHaveStyle('border-left-color: #22C55E');
  });

  it('renders priority indicator bars', () => {
    const task = createMockTask({ priority: 4 });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.getByRole('img', { name: 'Priority 4 of 5' })).toBeInTheDocument();
  });

  it('renders type badge when type is set', () => {
    const task = createMockTask({ typeName: 'Bug' });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.getByText('Bug')).toBeInTheDocument();
  });

  it('does not render type badge when typeName is null', () => {
    const task = createMockTask({ typeName: null });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.queryByText('Bug')).not.toBeInTheDocument();
  });

  it('applies selected styling when selected', () => {
    render(<TaskListCard {...defaultProps} isSelected={true} />);
    const container = screen.getByTestId('task-card');
    expect(container).toHaveStyle('border-color: #1976d2');
  });

  it('applies reduced opacity for completed tasks', () => {
    render(<TaskListCard {...defaultProps} isCompleted={true} />);
    const container = screen.getByTestId('task-card');
    expect(container).toHaveStyle('opacity: 0.6');
  });

  it('applies strikethrough to title for completed tasks', () => {
    render(<TaskListCard {...defaultProps} isCompleted={true} />);
    const titleElement = screen.getByText('Test Task').closest('p');
    expect(titleElement).toHaveStyle({ textDecoration: 'line-through' });
  });

  it('does not apply completed styling for non-completed tasks', () => {
    render(<TaskListCard {...defaultProps} isCompleted={false} />);
    const container = screen.getByTestId('task-card');
    expect(container).toHaveStyle('opacity: 1');
    const titleElement = screen.getByText('Test Task').closest('p');
    expect(titleElement).toHaveStyle('text-decoration: none');
  });

  it('calls onSelect when clicked', () => {
    const onSelect = jest.fn();
    render(<TaskListCard {...defaultProps} onSelect={onSelect} />);
    fireEvent.click(screen.getByTestId('task-card'));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('calls onDoubleClick when double-clicked', () => {
    const onDoubleClick = jest.fn();
    render(<TaskListCard {...defaultProps} onDoubleClick={onDoubleClick} />);
    fireEvent.doubleClick(screen.getByTestId('task-card'));
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
  });

  it('renders blocking indicator when task has uncompleted blockers', () => {
    const task = createMockTask({ hasUncompletedBlockers: true });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.getByLabelText('Has uncompleted blockers')).toBeInTheDocument();
  });

  it('renders child count badge when task has children', () => {
    const task = createMockTask({ childCount: 5 });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByLabelText('5 subtasks')).toBeInTheDocument();
  });

  it('renders pin indicator when pinned', () => {
    const task = createMockTask({ pinned: true });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.getByTestId('PushPinIcon')).toBeInTheDocument();
  });

  it('displays relative time for modified timestamp', () => {
    const task = createMockTask({ modified: Date.now() - 3600000 });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.getByText('1h ago')).toBeInTheDocument();
  });

  it('renders move up button when canMoveUp is true', () => {
    render(<TaskListCard {...defaultProps} canMoveUp={true} />);
    expect(screen.getByLabelText('Move task up')).toBeInTheDocument();
  });

  it('disables move up button when canMoveUp is false', () => {
    render(<TaskListCard {...defaultProps} canMoveUp={false} />);
    expect(screen.getByLabelText('Move task up')).toBeDisabled();
  });

  it('renders move down button when canMoveDown is true', () => {
    render(<TaskListCard {...defaultProps} canMoveDown={true} />);
    expect(screen.getByLabelText('Move task down')).toBeInTheDocument();
  });

  it('disables move down button when canMoveDown is false', () => {
    render(<TaskListCard {...defaultProps} canMoveDown={false} />);
    expect(screen.getByLabelText('Move task down')).toBeDisabled();
  });

  it('calls onMoveUp when move up button is clicked', () => {
    const onMoveUp = jest.fn();
    render(<TaskListCard {...defaultProps} onMoveUp={onMoveUp} canMoveUp={true} />);
    fireEvent.click(screen.getByLabelText('Move task up'));
    expect(onMoveUp).toHaveBeenCalledTimes(1);
  });

  it('calls onMoveDown when move down button is clicked', () => {
    const onMoveDown = jest.fn();
    render(<TaskListCard {...defaultProps} onMoveDown={onMoveDown} canMoveDown={true} />);
    fireEvent.click(screen.getByLabelText('Move task down'));
    expect(onMoveDown).toHaveBeenCalledTimes(1);
  });

  it('prevents click event propagation when move buttons are clicked', () => {
    const onSelect = jest.fn();
    const onMoveUp = jest.fn();
    render(
      <TaskListCard {...defaultProps} onSelect={onSelect} onMoveUp={onMoveUp} canMoveUp={true} />
    );
    fireEvent.click(screen.getByLabelText('Move task up'));
    expect(onMoveUp).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('renders emoji shortcode in title as emoji character', () => {
    const task = createMockTask({ title: 'Fix the :smile: bug' });
    const { container } = render(<TaskListCard {...defaultProps} task={task} />);
    expect(container.textContent).toContain('\u{1F60A}');
    expect(container.textContent).not.toContain(':smile:');
  });

  describe('description indicator', () => {
    it('renders asterisk when task has non-empty contentPreview', () => {
      const task = createMockTask({ contentPreview: 'Some description text' });
      render(<TaskListCard {...defaultProps} task={task} />);
      expect(screen.getByLabelText('Has description')).toBeInTheDocument();
      expect(screen.getByLabelText('Has description')).toHaveTextContent('*');
    });

    it('does not render asterisk when task has empty contentPreview', () => {
      const task = createMockTask({ contentPreview: '' });
      render(<TaskListCard {...defaultProps} task={task} />);
      expect(screen.queryByLabelText('Has description')).not.toBeInTheDocument();
    });
  });

  describe('tags', () => {
    it('renders tags when provided', () => {
      const tags = [
        { id: 'tag-1', name: 'work' },
        { id: 'tag-2', name: 'urgent' },
      ];
      render(<TaskListCard {...defaultProps} tags={tags} />);
      expect(screen.getByText('#work')).toBeInTheDocument();
      expect(screen.getByText('#urgent')).toBeInTheDocument();
    });

    it('does not render tag chips when tags is empty', () => {
      render(<TaskListCard {...defaultProps} tags={[]} />);
      expect(screen.queryByTestId('card-tag-chips')).not.toBeInTheDocument();
    });

    it('does not render tag chips when tags is undefined', () => {
      render(<TaskListCard {...defaultProps} />);
      expect(screen.queryByTestId('card-tag-chips')).not.toBeInTheDocument();
    });
  });

  describe('folder path', () => {
    it('renders folder path when provided', () => {
      render(<TaskListCard {...defaultProps} folderPath="Projects / Work" />);
      expect(screen.getByText('Projects / Work')).toBeInTheDocument();
      expect(screen.getByTestId('FolderIcon')).toBeInTheDocument();
    });

    it('does not render folder path when null', () => {
      render(<TaskListCard {...defaultProps} folderPath={null} />);
      expect(screen.queryByTestId('FolderIcon')).not.toBeInTheDocument();
    });

    it('does not render folder path when undefined', () => {
      render(<TaskListCard {...defaultProps} />);
      expect(screen.queryByTestId('FolderIcon')).not.toBeInTheDocument();
    });
  });
});
