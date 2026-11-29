/**
 * TaskListCard Component Tests
 *
 * TaskListCard mirrors the kanban TaskCard layout with up/down reorder arrows.
 */

import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskListCard } from '../TaskListCard';
import type { TaskCache, StateConfig, TaskFieldVisibilityConfig } from '../../../types/electron';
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
  slug: {
    full: 'PROJ-550:e8400-e29b-41d4-a716-446655440001',
    short: 'PROJ-550',
    uniquePrefix: '550',
    rest: 'e8400-e29b-41d4-a716-446655440001',
  },
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: null,
  stateId: MOCK_UUIDS.state,
  stateName: 'To Do',
  stateColor: '#888888',
  isTerminal: false,
  priority: 3,
  typeNames: [],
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
  typeIds: [],
  position: 'a0',
  listPosition: null,
  folderListPosition: null,

  assigneeId: null,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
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

  it('renders slug id part in lowercase (no uppercase transform)', () => {
    render(<TaskListCard {...defaultProps} />);
    const slugElement = screen.getByText(/PROJ-/);
    expect(slugElement).not.toHaveStyle({ textTransform: 'uppercase' });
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
    const task = createMockTask({ typeNames: ['Bug'] });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.getByText('Bug')).toBeInTheDocument();
  });

  it('does not render type badge when typeNames is empty', () => {
    const task = createMockTask({ typeNames: [] });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.queryByText('Bug')).not.toBeInTheDocument();
  });

  it('renders multiple type badges when task has multiple types', () => {
    const task = createMockTask({ typeNames: ['Bug', 'Feature'] });
    render(<TaskListCard {...defaultProps} task={task} />);
    expect(screen.getByText('Bug')).toBeInTheDocument();
    expect(screen.getByText('Feature')).toBeInTheDocument();
  });

  it('applies selected styling when selected', () => {
    render(<TaskListCard {...defaultProps} isSelected={true} />);
    const container = screen.getByTestId('task-card');
    expect(container).toHaveStyle('border-top-color: #1976d2');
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

  describe('live timestamp updates', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2024-01-01T12:00:00.000Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('updates the relative modified time as the clock advances, without a remount', () => {
      const task = createMockTask({ modified: Date.now() - 3600000 }); // 1 hour ago
      render(<TaskListCard {...defaultProps} task={task} />);

      expect(screen.getByText('1h ago')).toBeInTheDocument();

      act(() => {
        jest.advanceTimersByTime(3600000);
      });

      expect(screen.getByText('2h ago')).toBeInTheDocument();
    });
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

  describe('fieldVisibility', () => {
    const allOff: Required<TaskFieldVisibilityConfig> = {
      slug: false,
      typeBadge: false,
      tags: false,
      folderPath: false,
      priority: false,
      modifiedTime: false,
      relationships: false,
      discussion: false,
      assignee: false,
    };

    it('hides slug when fieldVisibility.slug is false', () => {
      render(<TaskListCard {...defaultProps} fieldVisibility={{ ...allOff, slug: false }} />);
      expect(screen.queryByText(/PROJ-/)).not.toBeInTheDocument();
    });

    it('shows slug when fieldVisibility.slug is true', () => {
      render(<TaskListCard {...defaultProps} fieldVisibility={{ ...allOff, slug: true }} />);
      expect(screen.getByText(/PROJ-/)).toBeInTheDocument();
    });

    it('hides type badge when fieldVisibility.typeBadge is false', () => {
      const task = createMockTask({ typeNames: ['Bug'] });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, typeBadge: false }}
        />
      );
      expect(screen.queryByText('Bug')).not.toBeInTheDocument();
    });

    it('shows type badge when fieldVisibility.typeBadge is true', () => {
      const task = createMockTask({ typeNames: ['Bug'] });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, typeBadge: true }}
        />
      );
      expect(screen.getByText('Bug')).toBeInTheDocument();
    });

    it('hides tags when fieldVisibility.tags is false', () => {
      const tags = [{ id: 'tag-1', name: 'work' }];
      render(
        <TaskListCard {...defaultProps} tags={tags} fieldVisibility={{ ...allOff, tags: false }} />
      );
      expect(screen.queryByText('#work')).not.toBeInTheDocument();
    });

    it('shows tags when fieldVisibility.tags is true', () => {
      const tags = [{ id: 'tag-1', name: 'work' }];
      render(
        <TaskListCard {...defaultProps} tags={tags} fieldVisibility={{ ...allOff, tags: true }} />
      );
      expect(screen.getByText('#work')).toBeInTheDocument();
    });

    it('hides folder path when fieldVisibility.folderPath is false', () => {
      render(
        <TaskListCard
          {...defaultProps}
          folderPath="Projects / Work"
          fieldVisibility={{ ...allOff, folderPath: false }}
        />
      );
      expect(screen.queryByTestId('FolderIcon')).not.toBeInTheDocument();
    });

    it('shows folder path when fieldVisibility.folderPath is true', () => {
      render(
        <TaskListCard
          {...defaultProps}
          folderPath="Projects / Work"
          fieldVisibility={{ ...allOff, folderPath: true }}
        />
      );
      expect(screen.getByTestId('FolderIcon')).toBeInTheDocument();
    });

    it('hides priority when fieldVisibility.priority is false', () => {
      const task = createMockTask({ priority: 4 });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, priority: false }}
        />
      );
      expect(screen.queryByRole('img', { name: /Priority/ })).not.toBeInTheDocument();
    });

    it('shows priority when fieldVisibility.priority is true', () => {
      const task = createMockTask({ priority: 4 });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, priority: true }}
        />
      );
      expect(screen.getByRole('img', { name: 'Priority 4 of 5' })).toBeInTheDocument();
    });

    it('hides modified time when fieldVisibility.modifiedTime is false', () => {
      const task = createMockTask({ modified: Date.now() - 3600000 });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, modifiedTime: false }}
        />
      );
      expect(screen.queryByText('1h ago')).not.toBeInTheDocument();
    });

    it('shows modified time when fieldVisibility.modifiedTime is true', () => {
      const task = createMockTask({ modified: Date.now() - 3600000 });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, modifiedTime: true }}
        />
      );
      expect(screen.getByText('1h ago')).toBeInTheDocument();
    });

    it('hides blocker indicator when fieldVisibility.relationships is false', () => {
      const task = createMockTask({ hasUncompletedBlockers: true });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, relationships: false }}
        />
      );
      expect(screen.queryByLabelText('Has uncompleted blockers')).not.toBeInTheDocument();
    });

    it('shows blocker indicator when fieldVisibility.relationships is true', () => {
      const task = createMockTask({ hasUncompletedBlockers: true });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, relationships: true }}
        />
      );
      expect(screen.getByLabelText('Has uncompleted blockers')).toBeInTheDocument();
    });

    it('hides child count badge when fieldVisibility.relationships is false', () => {
      const task = createMockTask({ childCount: 5 });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, relationships: false }}
        />
      );
      expect(screen.queryByLabelText('5 subtasks')).not.toBeInTheDocument();
    });

    it('shows child count badge when fieldVisibility.relationships is true', () => {
      const task = createMockTask({ childCount: 5 });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, relationships: true }}
        />
      );
      expect(screen.getByLabelText('5 subtasks')).toBeInTheDocument();
    });

    it('shows comment count when fieldVisibility.discussion is true and commentCount > 0', () => {
      const task = createMockTask({ commentCount: 3 });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, discussion: true }}
        />
      );
      expect(screen.getByLabelText('3 comments')).toBeInTheDocument();
    });

    it('hides comment count when fieldVisibility.discussion is false', () => {
      const task = createMockTask({ commentCount: 3 });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, discussion: false }}
        />
      );
      expect(screen.queryByLabelText('3 comments')).not.toBeInTheDocument();
    });

    it('does not show comment count badge when commentCount is 0 even if discussion is true', () => {
      const task = createMockTask({ commentCount: 0 });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          fieldVisibility={{ ...allOff, discussion: true }}
        />
      );
      expect(screen.queryByLabelText('0 comments')).not.toBeInTheDocument();
    });

    it('renders all fields when no fieldVisibility prop is passed (defaults to all visible)', () => {
      const task = createMockTask({
        typeNames: ['Bug'],
        hasUncompletedBlockers: true,
        childCount: 2,
        modified: Date.now() - 3600000,
        priority: 4,
      });
      render(
        <TaskListCard
          {...defaultProps}
          task={task}
          tags={[{ id: 'tag-1', name: 'work' }]}
          folderPath="Projects / Work"
        />
      );
      expect(screen.getByText(/PROJ-/)).toBeInTheDocument();
      expect(screen.getByText('Bug')).toBeInTheDocument();
      expect(screen.getByText('#work')).toBeInTheDocument();
      expect(screen.getByTestId('FolderIcon')).toBeInTheDocument();
      expect(screen.getByRole('img', { name: 'Priority 4 of 5' })).toBeInTheDocument();
      expect(screen.getByText('1h ago')).toBeInTheDocument();
      expect(screen.getByLabelText('Has uncompleted blockers')).toBeInTheDocument();
      expect(screen.getByLabelText('2 subtasks')).toBeInTheDocument();
    });
  });
});

function mockClipping(clipped: boolean): void {
  jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(clipped ? 600 : 100);
  jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
  jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(100);
  jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
}

function listCardProps() {
  return {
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
}

describe('TaskListCard hover title', () => {
  afterEach(() => jest.restoreAllMocks());

  it('shows the full title on hover when clipped', () => {
    mockClipping(true);
    render(
      <TaskListCard {...listCardProps()} task={createMockTask({ title: 'A very long title' })} />
    );
    const title = screen.getByText('A very long title');
    fireEvent.mouseEnter(title);
    expect(title.closest('.MuiTypography-root')).toHaveAttribute('title', 'A very long title');
  });

  it('adds no title when not clipped', () => {
    mockClipping(false);
    render(<TaskListCard {...listCardProps()} task={createMockTask({ title: 'Short' })} />);
    const title = screen.getByText('Short');
    fireEvent.mouseEnter(title);
    expect(title.closest('.MuiTypography-root')).not.toHaveAttribute('title');
  });
});
