/**
 * TaskDetailHeader Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskDetailHeader } from '../TaskDetailHeader';
import { formatTaskSlug, MIN_UNIQUE_PREFIX_LENGTH, getEmojiRegistry } from '@notecove/shared';
import type { TaskCache, ProjectCache } from '../../../types/electron';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';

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

// Mock window.electronAPI
const mockWriteText = jest.fn().mockResolvedValue(undefined);

beforeEach(() => {
  jest.clearAllMocks();
  setWindowElectronAPI({
    clipboard: {
      writeText: mockWriteText,
    },
  });
});

const mockTask: TaskCache = {
  id: '12345678-1234-1234-1234-123456789012',
  title: 'Test Task',
  sdId: 'sd-1',
  folderId: 'folder-1',
  created: 1704067200000, // 2024-01-01 00:00:00
  modified: 1704153600000, // 2024-01-02 00:00:00
  deleted: false,
  pinned: false,
  projectId: 'project-1',
  stateId: 'state-1',
  priority: 3,
  typeId: 'type-1',
  typeIds: ['type-1'],
  parentTaskId: null,
  position: null,
  listPosition: null,
  folderListPosition: null,
  contentPreview: 'Test content preview',
  stateName: 'In Progress',
  stateColor: '#0000ff',
  isTerminal: false,
  typeNames: ['Bug'],
  childCount: 0,
  hasGrandchildren: false,
  hasGreatGrandchildren: false,
  hasUncompletedBlockers: false,
  blockerCount: 0,
  discoveredFromCount: 0,
  commentCount: 0,
  assigneeId: null,
  projectSlugPrefix: 'TEST',
  slug: formatTaskSlug('TEST', '12345678-1234-1234-1234-123456789012', MIN_UNIQUE_PREFIX_LENGTH),
} as TaskCache;

const mockProject: ProjectCache = {
  id: 'project-1',
  name: 'Test Project',
  description: 'Test description',
  slugPrefix: 'TEST',
  sdId: 'sd-1',
  defaultFolderId: 'folder-1',
  created: 1704067200000,
  modified: 1704067200000,
  deleted: false,
  order: 0,
  taskCount: 10,
  openTaskCount: 5,
  fieldVisibility: {
    slug: false,
    typeBadge: false,
    tags: false,
    folderPath: false,
    priority: false,
    modifiedTime: false,
    relationships: false,
    discussion: false,
    assignee: false,
  },
};

/**
 * Helper to simulate user typing in a contenteditable element.
 * Fires focus first so the component knows the field is active and won't
 * overwrite the DOM from the value prop during onChange-triggered re-renders.
 */
function simulateTyping(element: HTMLElement, text: string, cursorPos?: number): void {
  // Fire focus so isFocusedRef stays true through re-renders triggered by onChange
  fireEvent.focus(element);

  element.innerHTML = '';
  const textNode = document.createTextNode(text);
  element.appendChild(textNode);

  const pos = cursorPos ?? text.length;
  const range = document.createRange();
  range.setStart(textNode, Math.min(pos, text.length));
  range.setEnd(textNode, Math.min(pos, text.length));
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);

  fireEvent.input(element);
}

// Expected slug using the shared formatTaskSlug function
const expectedSlugObj = formatTaskSlug(
  mockTask.projectSlugPrefix,
  mockTask.id,
  MIN_UNIQUE_PREFIX_LENGTH
);
const expectedSlug = expectedSlugObj.short;

describe('TaskDetailHeader', () => {
  it('renders task slug in compressed format', () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    // Slug should use compressed base64url format from @notecove/shared
    expect(screen.getByText(expectedSlug)).toBeInTheDocument();
  });

  it('renders project name', () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    expect(screen.getByText('Test Project')).toBeInTheDocument();
  });

  it('renders timestamps', () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    expect(screen.getByText(/Created:/)).toBeInTheDocument();
    expect(screen.getByText(/Modified:/)).toBeInTheDocument();
  });

  it('renders dismiss button that calls onDismiss when clicked', () => {
    const onDismiss = jest.fn();
    render(<TaskDetailHeader task={mockTask} project={mockProject} onDismiss={onDismiss} />);

    const dismissButton = screen.getByLabelText('Dismiss');
    expect(dismissButton).toBeInTheDocument();
    fireEvent.click(dismissButton);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('does not render dismiss button when onDismiss is not provided', () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    expect(screen.queryByLabelText('Dismiss')).not.toBeInTheDocument();
  });

  it('copies slug to clipboard when copy button clicked', async () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    const copyButton = screen.getByLabelText('Copy slug');
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(mockWriteText).toHaveBeenCalledWith(expectedSlug);
    });
  });

  it('shows snackbar after copying slug', async () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    const copyButton = screen.getByLabelText('Copy slug');
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(screen.getByText(/copied to clipboard/i)).toBeInTheDocument();
    });
  });

  it('copies task link to clipboard when copy link button clicked', async () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    fireEvent.click(screen.getByLabelText('Copy task link'));

    await waitFor(() => {
      expect(mockWriteText).toHaveBeenCalledWith(`[[T:${mockTask.id}|Test Task]]`);
    });
  });

  it('shows snackbar after copying task link', async () => {
    render(<TaskDetailHeader task={mockTask} project={mockProject} />);

    fireEvent.click(screen.getByLabelText('Copy task link'));

    await waitFor(() => {
      expect(screen.getByText('Link copied to clipboard')).toBeInTheDocument();
    });
  });

  it('renders without project', () => {
    render(<TaskDetailHeader task={mockTask} project={null} />);

    expect(screen.getByText(expectedSlug)).toBeInTheDocument();
    expect(screen.queryByText('Test Project')).not.toBeInTheDocument();
  });

  describe('emoji rendering', () => {
    it('renders emoji shortcode in title as emoji when not editing', () => {
      const emojiTask: TaskCache = { ...mockTask, title: ':smile: Great task' };
      const { container } = render(<TaskDetailHeader task={emojiTask} project={mockProject} />);
      // When not focused, the rendered emoji should be visible
      expect(container.textContent).toContain('😊');
      expect(container.textContent).not.toContain(':smile:');
    });

    it('shows emoji autocomplete popup when typing : in edit mode', async () => {
      render(<TaskDetailHeader task={mockTask} project={mockProject} />);

      // Click to enter edit mode
      const titleDisplay = screen.getByText('Test Task');
      fireEvent.click(titleDisplay);

      // Type a : query in the title field (contenteditable)
      const input = screen.getByRole('textbox', { name: /task title/i });
      simulateTyping(input, 'Fix :smi', 8);

      await waitFor(() => {
        expect(screen.getByRole('listbox', { hidden: true })).toBeInTheDocument();
      });
    });

    it('inserts emoji shortcode when popup item is clicked', async () => {
      // Regression: clicking a popup item caused input blur first (browser moves focus to button),
      // which triggered handleTitleBlur, exiting editing mode and unmounting EmojiTextField.
      // The click then fired on a detached element and the shortcode was never inserted.
      const onTitleUpdate = jest.fn();
      render(
        <TaskDetailHeader task={mockTask} project={mockProject} onTitleUpdate={onTitleUpdate} />
      );

      // Enter edit mode
      fireEvent.click(screen.getByText('Test Task'));
      const input = screen.getByRole('textbox', { name: /task title/i });

      // Trigger emoji autocomplete (contenteditable)
      simulateTyping(input, ':smi', 4);
      await waitFor(() => {
        expect(screen.getByRole('listbox', { hidden: true })).toBeInTheDocument();
      });

      const smileOption = screen.getByRole('option', { name: /smile/i, hidden: true });

      // Simulate real browser click: mousedown fires first (which tries to move focus away
      // from the contenteditable), then click fires. The fix (onMouseDown={preventDefault}
      // on the popup) prevents focus from moving so handleTitleBlur is NOT called.
      const mouseDownEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      smileOption.dispatchEvent(mouseDownEvent);
      fireEvent.click(smileOption);

      // Unicode emoji should be inserted directly (not shortcode) so it renders inline.
      // onTitleUpdate fires after the 500ms debounce in handleTitleChange.
      await waitFor(
        () => {
          expect(onTitleUpdate).toHaveBeenCalledWith(expect.stringContaining('😊'));
        },
        { timeout: 2000 }
      );
    });

    it('renders emoji visually in edit mode (not as raw shortcode)', () => {
      // With contenteditable, the emoji is rendered as a visual element while editing,
      // not shown as raw `:smile:` text. This is an improvement over the old input-based approach.
      const emojiTask: TaskCache = { ...mockTask, title: ':smile: Great task' };
      render(<TaskDetailHeader task={emojiTask} project={mockProject} />);

      // Click to enter edit mode
      const titleDisplay = screen.getByText('😊', { exact: false });
      fireEvent.click(titleDisplay);

      // The contenteditable renders :smile: as 😊 (unicode char in text node)
      const input = screen.getByRole('textbox', { name: /task title/i });
      expect(input.textContent).toContain('😊');
      expect(input.textContent).not.toContain(':smile:');
    });
  });

  describe('comment count indicator', () => {
    it('shows comment count chip when commentCount > 0', () => {
      render(<TaskDetailHeader task={mockTask} project={mockProject} commentCount={3} />);

      expect(screen.getByLabelText('3 comments, jump to comments')).toBeInTheDocument();
    });

    it('does not show comment count chip when commentCount is 0', () => {
      render(<TaskDetailHeader task={mockTask} project={mockProject} commentCount={0} />);

      expect(screen.queryByLabelText(/comments/)).not.toBeInTheDocument();
    });

    it('does not show comment count chip when commentCount is not provided', () => {
      render(<TaskDetailHeader task={mockTask} project={mockProject} />);

      expect(screen.queryByLabelText(/comments/)).not.toBeInTheDocument();
    });

    it('calls onJumpToComments when the comment count chip is clicked', () => {
      const onJumpToComments = jest.fn();
      render(
        <TaskDetailHeader
          task={mockTask}
          project={mockProject}
          commentCount={3}
          onJumpToComments={onJumpToComments}
        />
      );

      fireEvent.click(screen.getByLabelText('3 comments, jump to comments'));
      expect(onJumpToComments).toHaveBeenCalledTimes(1);
    });

    it('shows a tooltip on the comment count chip', async () => {
      const onJumpToComments = jest.fn();
      render(
        <TaskDetailHeader
          task={mockTask}
          project={mockProject}
          commentCount={3}
          onJumpToComments={onJumpToComments}
        />
      );

      fireEvent.mouseOver(screen.getByLabelText('3 comments, jump to comments'));
      await waitFor(() => {
        expect(screen.getByText('Jump to comments')).toBeInTheDocument();
      });
    });

    it('does not throw when the chip is clicked without onJumpToComments provided', () => {
      render(<TaskDetailHeader task={mockTask} project={mockProject} commentCount={3} />);

      expect(() => {
        fireEvent.click(screen.getByLabelText('3 comments, jump to comments'));
      }).not.toThrow();
    });
  });

  describe('description indicator', () => {
    it('shows * indicator near slug when task has contentPreview', () => {
      const taskWithContent: TaskCache = { ...mockTask, contentPreview: 'Some content' };
      render(<TaskDetailHeader task={taskWithContent} project={mockProject} />);

      expect(screen.getByLabelText('Has description')).toBeInTheDocument();
    });

    it('does not show * indicator when contentPreview is empty', () => {
      const taskWithoutContent: TaskCache = { ...mockTask, contentPreview: '' };
      render(<TaskDetailHeader task={taskWithoutContent} project={mockProject} />);

      expect(screen.queryByLabelText('Has description')).not.toBeInTheDocument();
    });
  });

  describe('mid-edit clobber race', () => {
    it('keeps the in-progress edit when the task title changes externally while editing', () => {
      const { rerender } = render(<TaskDetailHeader task={mockTask} project={mockProject} />);

      // Enter edit mode and type something that hasn't been saved yet.
      fireEvent.click(screen.getByText('Test Task'));
      const input = screen.getByRole('textbox', { name: /task title/i });
      simulateTyping(input, 'User is typing a new title');

      // Simulate a remote change landing (e.g. sync from another device) without blurring.
      rerender(
        <TaskDetailHeader
          task={{ ...mockTask, title: 'Remotely changed title' }}
          project={mockProject}
        />
      );

      expect(input.textContent).toBe('User is typing a new title');
      expect(input.textContent).not.toContain('Remotely changed title');
    });

    it('flushes the in-progress edit to the previous task instead of silently losing it when the selected task changes', () => {
      const onTitleUpdate = jest.fn();
      const { rerender } = render(
        <TaskDetailHeader task={mockTask} project={mockProject} onTitleUpdate={onTitleUpdate} />
      );

      // Enter edit mode and type something that hasn't been saved yet.
      fireEvent.click(screen.getByText('Test Task'));
      const input = screen.getByRole('textbox', { name: /task title/i });
      simulateTyping(input, 'User is typing a new title');

      // The panel gets pointed at a different task entirely, without the title field
      // ever blurring (e.g. a programmatic selection change, not a click on a sibling).
      const otherTask: TaskCache = { ...mockTask, id: 'other-task-id', title: 'A different task' };
      rerender(
        <TaskDetailHeader task={otherTask} project={mockProject} onTitleUpdate={onTitleUpdate} />
      );

      // The draft must be flushed (not lost), but it must never be committed onto the
      // newly selected task's display.
      expect(onTitleUpdate).toHaveBeenCalledWith('User is typing a new title');
      expect(screen.queryByText('User is typing a new title')).not.toBeInTheDocument();
      expect(screen.getByText('A different task')).toBeInTheDocument();
    });

    it('flushes the in-progress edit via the callback bound to the previous task, not the one bound to the newly selected task', () => {
      // In the real app, onTitleUpdate closes over the task id (see TaskDetailPanel's
      // handleTitleUpdate), so a different function instance is passed in for each task.
      // Flushing via the wrong (new) instance would write the old task's draft onto the
      // new task's id.
      const onTitleUpdateForOldTask = jest.fn();
      const onTitleUpdateForNewTask = jest.fn();
      const { rerender } = render(
        <TaskDetailHeader
          task={mockTask}
          project={mockProject}
          onTitleUpdate={onTitleUpdateForOldTask}
        />
      );

      fireEvent.click(screen.getByText('Test Task'));
      const input = screen.getByRole('textbox', { name: /task title/i });
      simulateTyping(input, 'User is typing a new title');

      const otherTask: TaskCache = { ...mockTask, id: 'other-task-id', title: 'A different task' };
      rerender(
        <TaskDetailHeader
          task={otherTask}
          project={mockProject}
          onTitleUpdate={onTitleUpdateForNewTask}
        />
      );

      expect(onTitleUpdateForOldTask).toHaveBeenCalledWith('User is typing a new title');
      expect(onTitleUpdateForNewTask).not.toHaveBeenCalled();
    });
  });

  describe('blur save-ack race', () => {
    it('ignores a stale save ack for an edit that has since been superseded by a newer one', () => {
      const onTitleUpdate = jest.fn();
      const { rerender } = render(
        <TaskDetailHeader task={mockTask} project={mockProject} onTitleUpdate={onTitleUpdate} />
      );

      // First edit, blurred (save #1 kicked off, not yet acked).
      fireEvent.click(screen.getByText('Test Task'));
      let input = screen.getByRole('textbox', { name: /task title/i });
      simulateTyping(input, 'First save');
      fireEvent.blur(input);

      // User re-enters edit mode and makes a second edit before save #1 is acked, then
      // blurs again (save #2 kicked off).
      fireEvent.click(screen.getByText('First save'));
      input = screen.getByRole('textbox', { name: /task title/i });
      simulateTyping(input, 'Second save');
      fireEvent.blur(input);

      expect(onTitleUpdate).toHaveBeenNthCalledWith(1, 'First save');
      expect(onTitleUpdate).toHaveBeenNthCalledWith(2, 'Second save');

      // Save #1's ack now lands — but it's stale, since save #2 has already superseded it.
      rerender(
        <TaskDetailHeader
          task={{ ...mockTask, title: 'First save' }}
          project={mockProject}
          onTitleUpdate={onTitleUpdate}
        />
      );

      // Must not revert to the stale, already-superseded value.
      expect(screen.getByText('Second save')).toBeInTheDocument();
      expect(screen.queryByText('First save')).not.toBeInTheDocument();
    });

    it('accepts the externally confirmed title once it catches up to the save, and resumes syncing afterwards', () => {
      const onTitleUpdate = jest.fn();
      const { rerender } = render(
        <TaskDetailHeader task={mockTask} project={mockProject} onTitleUpdate={onTitleUpdate} />
      );

      fireEvent.click(screen.getByText('Test Task'));
      const input = screen.getByRole('textbox', { name: /task title/i });
      simulateTyping(input, 'Saved via blur');
      fireEvent.blur(input);

      // Ack arrives: task.title now reflects what was saved.
      rerender(
        <TaskDetailHeader
          task={{ ...mockTask, title: 'Saved via blur' }}
          project={mockProject}
          onTitleUpdate={onTitleUpdate}
        />
      );
      expect(screen.getByText('Saved via blur')).toBeInTheDocument();

      // A later, genuinely new external change (e.g. from another device) must now sync normally.
      rerender(
        <TaskDetailHeader
          task={{ ...mockTask, title: 'Changed elsewhere' }}
          project={mockProject}
          onTitleUpdate={onTitleUpdate}
        />
      );
      expect(screen.getByText('Changed elsewhere')).toBeInTheDocument();
    });
  });

  describe('state colour stripe', () => {
    const stripe = () => screen.getByTestId('task-detail-header');

    it('draws a 4px left stripe in the task state colour', () => {
      render(<TaskDetailHeader task={mockTask} project={mockProject} />);

      const style = window.getComputedStyle(stripe());
      expect(style.borderLeftWidth).toBe('4px');
      expect(style.borderLeftStyle).toBe('solid');
      expect(style.borderLeftColor).toBe('rgb(0, 0, 255)');
    });

    it('updates the stripe when the task state colour changes', () => {
      const { rerender } = render(<TaskDetailHeader task={mockTask} project={mockProject} />);

      rerender(
        <TaskDetailHeader
          task={{ ...mockTask, stateName: 'Done', stateColor: '#00ff00' }}
          project={mockProject}
        />
      );

      expect(window.getComputedStyle(stripe()).borderLeftColor).toBe('rgb(0, 255, 0)');
    });

    it('keeps the stripe at full strength for terminal states', () => {
      render(
        <TaskDetailHeader
          task={{ ...mockTask, stateName: 'Done', stateColor: '#00ff00', isTerminal: true }}
          project={mockProject}
        />
      );

      const style = window.getComputedStyle(stripe());
      expect(style.borderLeftColor).toBe('rgb(0, 255, 0)');
      expect(style.opacity).not.toBe('0.6');
    });
  });
});
