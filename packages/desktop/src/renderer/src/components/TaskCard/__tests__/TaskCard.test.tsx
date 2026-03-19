/**
 * TaskCard Component Tests
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskCard, type TaskCardData } from '../TaskCard';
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

// Mock task data
const createMockTask = (overrides: Partial<TaskCardData> = {}): TaskCardData => ({
  id: '550e8400-e29b-41d4-a716-446655440000',
  title: 'Fix the login flow bug',
  projectSlugPrefix: 'myproj',
  stateName: 'In Progress',
  stateColor: '#3B82F6',
  priority: 3,
  typeName: 'Bug',
  hasUncompletedBlockers: false,
  childCount: 0,
  modified: Date.now() - 3600000, // 1 hour ago
  isTerminal: false,
  pinned: false,
  hasDescription: false,
  ...overrides,
});

describe('TaskCard', () => {
  it('renders task title', () => {
    const task = createMockTask();
    render(<TaskCard task={task} />);

    expect(screen.getByText('Fix the login flow bug')).toBeInTheDocument();
  });

  it('renders "Untitled Task" when title is empty', () => {
    const task = createMockTask({ title: '' });
    render(<TaskCard task={task} />);

    expect(screen.getByText('Untitled Task')).toBeInTheDocument();
  });

  it('renders state with correct color', () => {
    const task = createMockTask({ stateColor: '#22C55E' });
    render(<TaskCard task={task} />);

    // The state dot should have the correct background color
    const container = screen.getByTestId(`task-card-${task.id}`);
    // State dot is indicated by the left border color
    expect(container).toHaveStyle('border-left-color: #22C55E');
  });

  it('renders priority indicator', () => {
    const task = createMockTask({ priority: 4 });
    render(<TaskCard task={task} />);

    // Priority indicator should be present with correct aria-label
    expect(screen.getByRole('img', { name: 'Priority 4 of 5' })).toBeInTheDocument();
  });

  it('renders type badge when type is set', () => {
    const task = createMockTask({ typeName: 'Feature' });
    render(<TaskCard task={task} />);

    expect(screen.getByText('Feature')).toBeInTheDocument();
  });

  it('does not render type badge when type is null', () => {
    const task = createMockTask({ typeName: null });
    render(<TaskCard task={task} />);

    expect(screen.queryByText('Bug')).not.toBeInTheDocument();
    expect(screen.queryByText('Feature')).not.toBeInTheDocument();
  });

  it('renders blocking indicator when task has uncompleted blockers', () => {
    const task = createMockTask({ hasUncompletedBlockers: true });
    render(<TaskCard task={task} />);

    // Warning icon should be present with aria-label (from Tooltip)
    expect(screen.getByLabelText('Has uncompleted blockers')).toBeInTheDocument();
  });

  it('does not render blocking indicator when task has no blockers', () => {
    const task = createMockTask({ hasUncompletedBlockers: false });
    render(<TaskCard task={task} />);

    expect(screen.queryByLabelText('Has uncompleted blockers')).not.toBeInTheDocument();
  });

  it('renders child count badge when task has children', () => {
    const task = createMockTask({ childCount: 5 });
    render(<TaskCard task={task} />);

    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByLabelText('5 subtasks')).toBeInTheDocument();
  });

  it('uses singular "subtask" for child count of 1', () => {
    const task = createMockTask({ childCount: 1 });
    render(<TaskCard task={task} />);

    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByLabelText('1 subtask')).toBeInTheDocument();
  });

  it('does not render child count badge when task has no children', () => {
    const task = createMockTask({ childCount: 0 });
    render(<TaskCard task={task} />);

    expect(screen.queryByLabelText(/subtask/)).not.toBeInTheDocument();
  });

  it('calls onClick handler when clicked', () => {
    const task = createMockTask();
    const handleClick = jest.fn();
    render(<TaskCard task={task} onClick={handleClick} />);

    fireEvent.click(screen.getByTestId(`task-card-${task.id}`));
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('calls onDoubleClick handler when double-clicked', () => {
    const task = createMockTask();
    const handleDoubleClick = jest.fn();
    render(<TaskCard task={task} onDoubleClick={handleDoubleClick} />);

    fireEvent.doubleClick(screen.getByTestId(`task-card-${task.id}`));
    expect(handleDoubleClick).toHaveBeenCalledTimes(1);
  });

  it('calls onContextMenu handler when right-clicked', () => {
    const task = createMockTask();
    const handleContextMenu = jest.fn();
    render(<TaskCard task={task} onContextMenu={handleContextMenu} />);

    fireEvent.contextMenu(screen.getByTestId(`task-card-${task.id}`));
    expect(handleContextMenu).toHaveBeenCalledTimes(1);
  });

  it('applies selected styling when selected', () => {
    const task = createMockTask();
    render(<TaskCard task={task} selected />);

    const container = screen.getByTestId(`task-card-${task.id}`);
    // Should have primary.main border color when selected
    expect(container).toHaveStyle('border-color: #1976d2');
  });

  it('renders slug in monospace font', () => {
    const task = createMockTask();
    render(<TaskCard task={task} />);

    // Slug should be displayed (starts with project prefix)
    const slugElement = screen.getByText(/myproj-/);
    expect(slugElement).toBeInTheDocument();
  });

  it('displays relative time for modified timestamp', () => {
    const task = createMockTask({ modified: Date.now() - 3600000 }); // 1 hour ago
    render(<TaskCard task={task} />);

    expect(screen.getByText('1h ago')).toBeInTheDocument();
  });

  it('displays "just now" for very recent modifications', () => {
    const task = createMockTask({ modified: Date.now() - 30000 }); // 30 seconds ago
    render(<TaskCard task={task} />);

    expect(screen.getByText('just now')).toBeInTheDocument();
  });

  it('displays date for modifications older than a week', () => {
    const eightDaysAgo = Date.now() - 8 * 86400000;
    const task = createMockTask({ modified: eightDaysAgo });
    render(<TaskCard task={task} />);

    // Should show a date format like "Jan 1"
    const dateElement = screen.getByText(/[A-Z][a-z]{2} \d{1,2}/);
    expect(dateElement).toBeInTheDocument();
  });

  it('applies completed styling for terminal tasks', () => {
    const task = createMockTask({ isTerminal: true, stateName: 'Done' });
    render(<TaskCard task={task} />);

    const container = screen.getByTestId(`task-card-${task.id}`);
    // Should have reduced opacity for completed tasks
    expect(container).toHaveStyle('opacity: 0.6');
  });

  it('applies strikethrough to title for terminal tasks', () => {
    const task = createMockTask({ isTerminal: true, stateName: 'Done' });
    render(<TaskCard task={task} />);

    // EmojiText wraps the title in a span; traverse to the Typography (nearest p ancestor)
    const title = screen.getByText('Fix the login flow bug').closest('p');
    expect(title).toHaveStyle('text-decoration: line-through');
  });

  it('does not apply completed styling for non-terminal tasks', () => {
    const task = createMockTask({ isTerminal: false });
    render(<TaskCard task={task} />);

    const container = screen.getByTestId(`task-card-${task.id}`);
    expect(container).toHaveStyle('opacity: 1');

    // EmojiText wraps the title in a span; traverse to the Typography (nearest p ancestor)
    const title = screen.getByText('Fix the login flow bug').closest('p');
    expect(title).toHaveStyle('text-decoration: none');
  });

  describe('emoji rendering', () => {
    it('renders emoji shortcode in title as emoji character', () => {
      const task = createMockTask({ title: 'Fix the :smile: bug' });
      const { container } = render(<TaskCard task={task} />);
      expect(container.textContent).toContain('😊');
      expect(container.textContent).not.toContain(':smile:');
    });

    it('renders title with only emoji shortcode', () => {
      const task = createMockTask({ title: ':smile:' });
      const { container } = render(<TaskCard task={task} />);
      expect(container.textContent).toContain('😊');
    });
  });

  describe('folder path', () => {
    it('renders folder path with folder icon when folderPath is provided', () => {
      const task = createMockTask({ folderPath: 'Projects / Work' });
      render(<TaskCard task={task} />);

      expect(screen.getByText('Projects / Work')).toBeInTheDocument();
      expect(screen.getByTestId('FolderIcon')).toBeInTheDocument();
    });

    it('does not render folder path when folderPath is null', () => {
      const task = createMockTask({ folderPath: null });
      render(<TaskCard task={task} />);

      expect(screen.queryByTestId('FolderIcon')).not.toBeInTheDocument();
    });

    it('does not render folder path when folderPath is undefined', () => {
      const task = createMockTask();
      render(<TaskCard task={task} />);

      expect(screen.queryByTestId('FolderIcon')).not.toBeInTheDocument();
    });

    it('renders SD name in folder path for cross-SD tasks', () => {
      const task = createMockTask({ folderPath: 'Work SD / Projects / Q1' });
      render(<TaskCard task={task} />);

      expect(screen.getByText('Work SD / Projects / Q1')).toBeInTheDocument();
    });
  });

  describe('tags', () => {
    it('renders tags when provided', () => {
      const tags = [
        { id: 'tag-1', name: 'work' },
        { id: 'tag-2', name: 'urgent' },
      ];
      const task = createMockTask({ tags });
      render(<TaskCard task={task} />);

      expect(screen.getByText('#work')).toBeInTheDocument();
      expect(screen.getByText('#urgent')).toBeInTheDocument();
    });

    it('does not render tag chips when tags is empty', () => {
      const task = createMockTask({ tags: [] });
      render(<TaskCard task={task} />);

      expect(screen.queryByTestId('card-tag-chips')).not.toBeInTheDocument();
    });

    it('does not render tag chips when tags is undefined', () => {
      const task = createMockTask();
      render(<TaskCard task={task} />);

      expect(screen.queryByTestId('card-tag-chips')).not.toBeInTheDocument();
    });
  });

  describe('description indicator', () => {
    it('renders asterisk when task has description', () => {
      const task = createMockTask({ hasDescription: true });
      render(<TaskCard task={task} />);

      expect(screen.getByLabelText('Has description')).toBeInTheDocument();
      expect(screen.getByLabelText('Has description')).toHaveTextContent('*');
    });

    it('does not render asterisk when task has no description', () => {
      const task = createMockTask({ hasDescription: false });
      render(<TaskCard task={task} />);

      expect(screen.queryByLabelText('Has description')).not.toBeInTheDocument();
    });

    it('renders asterisk outside the truncated title element so it is not clipped', () => {
      const task = createMockTask({ hasDescription: true });
      render(<TaskCard task={task} />);

      const asterisk = screen.getByLabelText('Has description');
      const titleElement = screen.getByText('Fix the login flow bug');

      // The asterisk should NOT be a descendant of the title's Typography element
      // (the one with line-clamp). They should be siblings within a flex container.
      expect(titleElement.closest('[class*="MuiTypography"]')).not.toContainElement(asterisk);
    });

    it('renders asterisk in header row (near slug), not in the title row', () => {
      const task = createMockTask({ hasDescription: true });
      render(<TaskCard task={task} />);

      const asterisk = screen.getByLabelText('Has description');
      const headerRow = screen.getByTestId('tc-header-row');
      const titleRow = screen.getByTestId('tc-title-row');

      expect(headerRow).toContainElement(asterisk);
      expect(titleRow).not.toContainElement(asterisk);
    });
  });
});
