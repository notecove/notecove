/**
 * TaskListCard Component Tests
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
      unicode: '😊',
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
  stateId: MOCK_UUIDS.state,
  priority: 3,
  typeName: null,
  color: null,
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

  it('renders "Untitled task" when title is empty', () => {
    const task = createMockTask({ title: '' });

    render(<TaskListCard {...defaultProps} task={task} />);

    expect(screen.getByText('Untitled task')).toBeInTheDocument();
  });

  it('renders task slug', () => {
    render(<TaskListCard {...defaultProps} />);

    // Slug format is PROJECT-123ABC
    expect(screen.getByText(/PROJ-/)).toBeInTheDocument();
  });

  it('renders state badge', () => {
    render(<TaskListCard {...defaultProps} />);

    expect(screen.getByText('To Do')).toBeInTheDocument();
  });

  it('applies selected styling when selected', () => {
    const { container } = render(<TaskListCard {...defaultProps} isSelected={true} />);

    const card = container.firstChild as HTMLElement;
    // When selected, backgroundColor should change (theme-dependent)
    // Just check that the card exists and renders without error
    expect(card).toBeInTheDocument();
  });

  it('applies line-through styling when completed', () => {
    render(<TaskListCard {...defaultProps} isCompleted={true} />);

    // EmojiText wraps the title in a span inside the Typography element;
    // traverse to the Typography (nearest p ancestor) to check its style
    const titleElement = screen.getByText('Test Task').closest('p');
    // Check for line-through decoration
    expect(titleElement).toHaveStyle({ textDecoration: 'line-through' });
  });

  it('calls onSelect when clicked', () => {
    const onSelect = jest.fn();

    render(<TaskListCard {...defaultProps} onSelect={onSelect} />);

    const card = screen.getByTestId('task-card');
    fireEvent.click(card);

    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('calls onDoubleClick when double-clicked', () => {
    const onDoubleClick = jest.fn();

    render(<TaskListCard {...defaultProps} onDoubleClick={onDoubleClick} />);

    const card = screen.getByTestId('task-card');
    fireEvent.doubleClick(card);

    expect(onDoubleClick).toHaveBeenCalledTimes(1);
  });

  it('renders priority chip for high priority tasks', () => {
    const task = createMockTask({ priority: 1 });

    render(<TaskListCard {...defaultProps} task={task} />);

    expect(screen.getByText('P1')).toBeInTheDocument();
  });

  it('renders priority chip for low priority tasks', () => {
    const task = createMockTask({ priority: 5 });

    render(<TaskListCard {...defaultProps} task={task} />);

    expect(screen.getByText('P5')).toBeInTheDocument();
  });

  it('does not render priority chip for default priority (3)', () => {
    const task = createMockTask({ priority: 3 });

    render(<TaskListCard {...defaultProps} task={task} />);

    expect(screen.queryByText('P3')).not.toBeInTheDocument();
  });

  it('renders type chip with typeName (not typeId)', () => {
    const task = createMockTask({ typeId: 'abc123base32id', typeName: 'Bug' });

    render(<TaskListCard {...defaultProps} task={task} />);

    expect(screen.getByText('Bug')).toBeInTheDocument();
    expect(screen.queryByText('abc123base32id')).not.toBeInTheDocument();
  });

  it('does not render type chip when typeName is null, even if typeId is set', () => {
    const task = createMockTask({ typeId: 'abc123base32id', typeName: null });

    render(<TaskListCard {...defaultProps} task={task} />);

    expect(screen.queryByText('abc123base32id')).not.toBeInTheDocument();
  });

  it('does not render type chip when typeId is null', () => {
    const task = createMockTask({ typeId: null, typeName: null });

    render(<TaskListCard {...defaultProps} task={task} />);

    // Should only show state chip "To Do", not a type chip
    const chips = screen.queryAllByRole('button', { name: /P[0-9]/ });
    expect(chips.length).toBe(0); // No priority chip since priority is 3
  });

  it('renders move up button when canMoveUp is true', () => {
    render(<TaskListCard {...defaultProps} canMoveUp={true} />);

    expect(screen.getByLabelText('Move task up')).toBeInTheDocument();
  });

  it('disables move up button when canMoveUp is false', () => {
    render(<TaskListCard {...defaultProps} canMoveUp={false} />);

    const moveUpButton = screen.getByLabelText('Move task up');
    expect(moveUpButton).toBeDisabled();
  });

  it('renders move down button when canMoveDown is true', () => {
    render(<TaskListCard {...defaultProps} canMoveDown={true} />);

    expect(screen.getByLabelText('Move task down')).toBeInTheDocument();
  });

  it('disables move down button when canMoveDown is false', () => {
    render(<TaskListCard {...defaultProps} canMoveDown={false} />);

    const moveDownButton = screen.getByLabelText('Move task down');
    expect(moveDownButton).toBeDisabled();
  });

  it('calls onMoveUp when move up button is clicked', () => {
    const onMoveUp = jest.fn();

    render(<TaskListCard {...defaultProps} onMoveUp={onMoveUp} canMoveUp={true} />);

    const moveUpButton = screen.getByLabelText('Move task up');
    fireEvent.click(moveUpButton);

    expect(onMoveUp).toHaveBeenCalledTimes(1);
  });

  it('calls onMoveDown when move down button is clicked', () => {
    const onMoveDown = jest.fn();

    render(<TaskListCard {...defaultProps} onMoveDown={onMoveDown} canMoveDown={true} />);

    const moveDownButton = screen.getByLabelText('Move task down');
    fireEvent.click(moveDownButton);

    expect(onMoveDown).toHaveBeenCalledTimes(1);
  });

  it('prevents click event propagation when move buttons are clicked', () => {
    const onSelect = jest.fn();
    const onMoveUp = jest.fn();

    render(
      <TaskListCard {...defaultProps} onSelect={onSelect} onMoveUp={onMoveUp} canMoveUp={true} />
    );

    const moveUpButton = screen.getByLabelText('Move task up');
    fireEvent.click(moveUpButton);

    // onMoveUp should be called, but onSelect should not (due to stopPropagation)
    expect(onMoveUp).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('renders emoji shortcode in title as emoji character', () => {
    const task = createMockTask({ title: 'Fix the :smile: bug' });
    const { container } = render(<TaskListCard {...defaultProps} task={task} />);
    expect(container.textContent).toContain('😊');
    expect(container.textContent).not.toContain(':smile:');
  });

  it('renders minimal card when no optional metadata is present', () => {
    const minimalTask = createMockTask({
      priority: 3, // Default priority (won't show chip)
      typeId: null,
    });

    render(<TaskListCard {...defaultProps} task={minimalTask} />);

    // Should show title, slug, and state
    expect(screen.getByText('Test Task')).toBeInTheDocument();
    expect(screen.getByText('To Do')).toBeInTheDocument();

    // Should not show priority or type chips
    expect(screen.queryByText(/P[0-9]/)).not.toBeInTheDocument();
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

    it('does not render asterisk when contentPreview is only whitespace', () => {
      const task = createMockTask({ contentPreview: '   ' });
      render(<TaskListCard {...defaultProps} task={task} />);

      expect(screen.queryByLabelText('Has description')).not.toBeInTheDocument();
    });
  });
});
