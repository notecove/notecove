/**
 * TaskCommentsSection Tests
 */

import { createRef } from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TaskCommentsSection, type TaskCommentsSectionHandle } from '../TaskCommentsSection';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';

// Mock the comment-related components
jest.mock('../../CommentPanel/CommentContent', () => ({
  CommentContent: ({ content }: { content: string }) => (
    <span data-testid="comment-content">{content}</span>
  ),
}));

jest.mock('../../CommentPanel/ReactionPicker', () => ({
  ReactionPicker: () => <div data-testid="reaction-picker">ReactionPicker</div>,
}));

jest.mock('../../CommentPanel/ReactionDisplay', () => ({
  ReactionDisplay: () => <div data-testid="reaction-display">ReactionDisplay</div>,
}));

jest.mock('../../CommentPanel/MentionAutocomplete', () => ({
  MentionAutocomplete: () => <div data-testid="mention-autocomplete">MentionAutocomplete</div>,
}));

// Replace the TipTap composer with a plain textarea for test simplicity
jest.mock('../../CommentPanel/CommentEditor', () =>
  jest.requireActual('../../CommentPanel/__tests__/mockCommentEditor')
);

// Mock electronAPI
const mockGetThreads = jest.fn();
const mockGetReplies = jest.fn();
const mockGetReactions = jest.fn();
const mockAddThread = jest.fn();
const mockUpdateThread = jest.fn();
const mockDeleteThread = jest.fn();
const mockAddReply = jest.fn();
const mockGetCurrentProfile = jest.fn();
const mockOnProfileChanged = jest.fn(() => jest.fn());
const mockOnThreadAdded = jest.fn(() => jest.fn());
const mockOnThreadUpdated = jest.fn(() => jest.fn());
const mockOnThreadDeleted = jest.fn(() => jest.fn());
const mockOnReplyAdded = jest.fn(() => jest.fn());
const mockOnReplyUpdated = jest.fn(() => jest.fn());
const mockOnReplyDeleted = jest.fn(() => jest.fn());
const mockOnReactionAdded = jest.fn(() => jest.fn());
const mockOnReactionRemoved = jest.fn(() => jest.fn());

beforeEach(() => {
  jest.clearAllMocks();

  // Default mock implementations
  mockGetCurrentProfile.mockResolvedValue({
    profileId: 'user-1',
    username: 'Test User',
    handle: '@testuser',
  });

  mockGetThreads.mockResolvedValue([]);
  mockGetReplies.mockResolvedValue([]);
  mockGetReactions.mockResolvedValue([]);
  mockAddThread.mockResolvedValue({ success: true, threadId: 'thread-1' });
  mockAddReply.mockResolvedValue({ success: true, replyId: 'reply-1' });

  setWindowElectronAPI({
    comment: {
      getThreads: mockGetThreads,
      getReplies: mockGetReplies,
      getReactions: mockGetReactions,
      addThread: mockAddThread,
      updateThread: mockUpdateThread,
      deleteThread: mockDeleteThread,
      addReply: mockAddReply,
      onThreadAdded: mockOnThreadAdded,
      onThreadUpdated: mockOnThreadUpdated,
      onThreadDeleted: mockOnThreadDeleted,
      onReplyAdded: mockOnReplyAdded,
      onReplyUpdated: mockOnReplyUpdated,
      onReplyDeleted: mockOnReplyDeleted,
      onReactionAdded: mockOnReactionAdded,
      onReactionRemoved: mockOnReactionRemoved,
    },
    user: {
      getCurrentProfile: mockGetCurrentProfile,
      onProfileChanged: mockOnProfileChanged,
    },
  });
});

describe('TaskCommentsSection', () => {
  it('renders with empty comments', async () => {
    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByText(/Discussion/)).toBeInTheDocument();
    });

    expect(screen.getByText(/No comments yet/)).toBeInTheDocument();
  });

  it('shows loading state initially', async () => {
    // Make getThreads never resolve to keep loading
    mockGetThreads.mockImplementation(() => new Promise((_resolve) => {}));

    render(<TaskCommentsSection taskId="task-1" />);

    // Should show loading indicator (CircularProgress)
    expect(screen.getByRole('progressbar')).toBeInTheDocument();

    // Let the (always-resolving) profile fetch settle before the test ends, so its
    // state update doesn't land after RTL's cleanup and warn on a later test.
    await waitFor(() => {
      expect(mockGetCurrentProfile).toHaveBeenCalled();
    });
  });

  it('renders comment threads', async () => {
    mockGetThreads.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-1',
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'user-1',
        authorName: 'Test User',
        authorHandle: '@testuser',
        content: 'This is a comment',
        created: Date.now() - 3600000, // 1 hour ago
        modified: Date.now() - 3600000,
        resolved: false,
      },
    ]);

    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });

    expect(screen.getByTestId('comment-content')).toHaveTextContent('This is a comment');
  });

  it('renders comment input', async () => {
    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/Add a comment/)).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /Comment/i })).toBeInTheDocument();
  });

  it('disables submit button when comment is empty', async () => {
    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Comment/i })).toBeDisabled();
    });
  });

  it('enables submit button when comment has text', async () => {
    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/Add a comment/)).toBeInTheDocument();
    });

    const input = screen.getByPlaceholderText(/Add a comment/);
    fireEvent.change(input, { target: { value: 'New comment' } });

    expect(screen.getByRole('button', { name: /Comment/i })).not.toBeDisabled();
  });

  it('submits new comment', async () => {
    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/Add a comment/)).toBeInTheDocument();
    });

    const input = screen.getByPlaceholderText(/Add a comment/);
    fireEvent.change(input, { target: { value: 'New comment text' } });

    const submitButton = screen.getByRole('button', { name: /Comment/i });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(mockAddThread).toHaveBeenCalledWith(
        'task-1',
        expect.objectContaining({
          content: '',
          contentJson: expect.stringContaining('New comment text'),
          authorId: 'user-1',
          authorName: 'Test User',
        })
      );
    });
  });

  it('shows reply button on comment', async () => {
    mockGetThreads.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-1',
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'user-2',
        authorName: 'Other User',
        authorHandle: '@otheruser',
        content: 'A comment',
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
    ]);

    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Reply/i })).toBeInTheDocument();
    });
  });

  it('renders an image-only comment instead of "No comment text" (gh#106)', async () => {
    const imageDoc = JSON.stringify({
      type: 'doc',
      content: [{ type: 'notecoveImage', attrs: { imageId: 'tasks_task-1_0', sdId: 'sd1' } }],
    });
    mockGetThreads.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-1',
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'user-2',
        authorName: 'Other User',
        authorHandle: '@otheruser',
        content: '', // image-only: no plain text at all
        contentJson: imageDoc,
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
    ]);

    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByText(/Discussion/)).toBeInTheDocument();
    });
    expect(screen.queryByText('No comment text')).not.toBeInTheDocument();
    // RichCommentContent mounted and attempted to load the image (electronAPI.media
    // isn't mocked in this suite, so it resolves to the loading/error state) rather
    // than the empty-comment placeholder being shown in its place.
    expect(screen.queryByText(/Loading image|Image unavailable/)).toBeInTheDocument();
  });

  it('shows edit button for own comments', async () => {
    mockGetThreads.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-1',
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'user-1', // Same as current user
        authorName: 'Test User',
        authorHandle: '@testuser',
        content: 'My comment',
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
    ]);

    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByTitle('Edit')).toBeInTheDocument();
    });
  });

  it('does not show edit button for others comments', async () => {
    mockGetThreads.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-1',
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'user-2', // Different user
        authorName: 'Other User',
        authorHandle: '@otheruser',
        content: 'Their comment',
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
    ]);

    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByText('Other User')).toBeInTheDocument();
    });

    expect(screen.queryByTitle('Edit')).not.toBeInTheDocument();
  });

  it('does not show resolve or reopen button on comment threads', async () => {
    mockGetThreads.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-1',
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'user-1',
        authorName: 'Test User',
        authorHandle: '@testuser',
        content: 'A comment',
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
    ]);

    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByTestId('comment-content')).toBeInTheDocument();
    });

    expect(screen.queryByTitle('Resolve')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Reopen')).not.toBeInTheDocument();
  });

  it('does not show the show-resolved toggle even when resolved threads exist', async () => {
    mockGetThreads.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-1',
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'user-1',
        authorName: 'Test User',
        authorHandle: '@testuser',
        content: 'Resolved comment',
        created: Date.now(),
        modified: Date.now(),
        resolved: true,
      },
    ]);

    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      // Wait for threads to load (no-comment state disappears)
      expect(screen.queryByText(/No comments yet/)).not.toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: /resolved/i })).not.toBeInTheDocument();
  });

  it('shows previously-resolved threads without requiring toggle', async () => {
    mockGetThreads.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-1',
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'user-1',
        authorName: 'Test User',
        authorHandle: '@testuser',
        content: 'Previously resolved comment',
        created: Date.now(),
        modified: Date.now(),
        resolved: true,
      },
    ]);

    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByTestId('comment-content')).toBeInTheDocument();
    });

    expect(screen.getByTestId('comment-content')).toHaveTextContent('Previously resolved comment');
  });

  it('shows replies count when thread has replies', async () => {
    mockGetThreads.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-1',
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'user-1',
        authorName: 'Test User',
        authorHandle: '@testuser',
        content: 'Comment with replies',
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
    ]);

    mockGetReplies.mockResolvedValue([
      {
        id: 'reply-1',
        threadId: 'thread-1',
        authorId: 'user-2',
        authorName: 'Replier',
        authorHandle: '@replier',
        content: 'A reply',
        created: Date.now(),
        modified: Date.now(),
      },
    ]);

    render(<TaskCommentsSection taskId="task-1" />);

    await waitFor(() => {
      expect(screen.getByText(/1 reply/)).toBeInTheDocument();
    });
  });

  it('constrains the comment content flex item so long unbroken text cannot overflow its frame', async () => {
    mockGetThreads.mockResolvedValue([
      {
        id: 'thread-1',
        noteId: 'task-1',
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'user-1',
        authorName: 'Test User',
        authorHandle: '@testuser',
        content: 'a'.repeat(200),
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
    ]);

    render(<TaskCommentsSection taskId="task-1" />);

    const content = await screen.findByTestId('comment-content');
    // The content sits in a `flex: 1` box; without `min-width: 0` a flex item's
    // default min-width ('auto') lets an unbroken run of text force it wider
    // than the available space, overflowing past the comment card's border.
    const flexItem = content.parentElement;
    expect(flexItem).not.toBeNull();
    expect(window.getComputedStyle(flexItem!).minWidth).toBe('0px');
  });

  describe('reply expansion', () => {
    const thread = {
      id: 'thread-1',
      noteId: 'task-1',
      anchorStart: new Uint8Array(0),
      anchorEnd: new Uint8Array(0),
      originalText: '',
      authorId: 'user-2',
      authorName: 'Other User',
      authorHandle: '@otheruser',
      content: 'A comment',
      created: Date.now(),
      modified: Date.now(),
      resolved: false,
    };
    const makeReply = (id: string, content: string) => ({
      id,
      threadId: 'thread-1',
      authorId: 'user-2',
      authorName: 'Replier',
      authorHandle: '@replier',
      content,
      created: Date.now(),
      modified: Date.now(),
    });

    /** Handler registered for onReplyAdded by the hook (the renderer-side event) */
    const fireReplyAdded = async () => {
      const calls = mockOnReplyAdded.mock.calls as unknown as [(...args: unknown[]) => void][];
      const handler = calls[calls.length - 1]?.[0];
      expect(handler).toBeDefined();
      await act(async () => {
        handler?.('task-1', 'thread-1', 'reply-2');
        await Promise.resolve();
      });
    };

    it('shows replies expanded when a task with replies is opened', async () => {
      mockGetThreads.mockResolvedValue([thread]);
      mockGetReplies.mockResolvedValue([makeReply('reply-1', 'Existing reply')]);

      render(<TaskCommentsSection taskId="task-1" />);

      await waitFor(() => {
        expect(screen.getByText('Existing reply')).toBeVisible();
      });
    });

    it('shows the reply right after the user submits it', async () => {
      mockGetThreads.mockResolvedValue([thread]);
      mockGetReplies.mockResolvedValue([]);

      render(<TaskCommentsSection taskId="task-1" />);
      fireEvent.click(await screen.findByRole('button', { name: /^Reply$/ }));

      // Once the reply is saved the reload returns it
      mockGetReplies.mockResolvedValue([makeReply('reply-1', 'Saved reply text')]);
      fireEvent.change(await screen.findByPlaceholderText(/Write a reply/), {
        target: { value: 'My new reply' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^Reply$/ }));

      await waitFor(() => {
        expect(mockAddReply).toHaveBeenCalled();
        expect(screen.getByText('Saved reply text')).toBeVisible();
      });
    });

    it('re-expands a manually collapsed thread when a reply arrives', async () => {
      mockGetThreads.mockResolvedValue([thread]);
      mockGetReplies.mockResolvedValue([makeReply('reply-1', 'Existing reply')]);

      render(<TaskCommentsSection taskId="task-1" />);
      fireEvent.click(await screen.findByText(/1 reply/));
      await waitFor(() => {
        expect(screen.getByText('Existing reply')).not.toBeVisible();
      });

      mockGetReplies.mockResolvedValue([
        makeReply('reply-1', 'Existing reply'),
        makeReply('reply-2', 'Remote reply'),
      ]);
      await fireReplyAdded();

      await waitFor(() => {
        expect(screen.getByText('Remote reply')).toBeVisible();
      });
    });

    it('keeps a manually collapsed thread collapsed when the reply count is unchanged', async () => {
      mockGetThreads.mockResolvedValue([thread]);
      mockGetReplies.mockResolvedValue([makeReply('reply-1', 'Existing reply')]);

      render(<TaskCommentsSection taskId="task-1" />);
      fireEvent.click(await screen.findByText(/1 reply/));
      await waitFor(() => {
        expect(screen.getByText('Existing reply')).not.toBeVisible();
      });

      // Unrelated reload (e.g. a reaction event) with the same replies
      const calls = mockOnReactionAdded.mock.calls as unknown as [(...args: unknown[]) => void][];
      await act(async () => {
        calls[calls.length - 1]?.[0]('task-1');
        await Promise.resolve();
      });
      await waitFor(() => {
        expect(mockGetThreads.mock.calls.length).toBeGreaterThan(1);
      });

      expect(screen.getByText('Existing reply')).not.toBeVisible();
    });

    it('does not touch an in-progress reply draft when a reply arrives', async () => {
      mockGetThreads.mockResolvedValue([thread]);
      mockGetReplies.mockResolvedValue([makeReply('reply-1', 'Existing reply')]);

      render(<TaskCommentsSection taskId="task-1" />);
      fireEvent.click(await screen.findByRole('button', { name: /^Reply$/ }));
      fireEvent.change(await screen.findByPlaceholderText(/Write a reply/), {
        target: { value: 'half-written' },
      });

      mockGetReplies.mockResolvedValue([
        makeReply('reply-1', 'Existing reply'),
        makeReply('reply-2', 'Remote reply'),
      ]);
      await fireReplyAdded();

      await waitFor(() => {
        expect(screen.getByText('Remote reply')).toBeVisible();
      });
      expect(screen.getByDisplayValue('half-written')).toBeInTheDocument();
    });
  });

  describe('hasUnsavedDraft ref handle', () => {
    it('is false when nothing has been typed', async () => {
      const ref = createRef<TaskCommentsSectionHandle>();
      render(<TaskCommentsSection ref={ref} taskId="task-1" />);

      await screen.findByPlaceholderText(/Add a comment/);
      await waitFor(() => {
        expect(mockGetCurrentProfile).toHaveBeenCalled();
      });
      expect(ref.current?.hasUnsavedDraft()).toBe(false);
    });

    it('is true while a new comment draft is in progress', async () => {
      const ref = createRef<TaskCommentsSectionHandle>();
      render(<TaskCommentsSection ref={ref} taskId="task-1" />);

      fireEvent.change(await screen.findByPlaceholderText(/Add a comment/), {
        target: { value: 'half-written' },
      });

      await waitFor(() => {
        expect(ref.current?.hasUnsavedDraft()).toBe(true);
      });
    });

    it('is true while a reply draft is in progress', async () => {
      mockGetThreads.mockResolvedValue([
        {
          id: 'thread-1',
          noteId: 'task-1',
          anchorStart: new Uint8Array(0),
          anchorEnd: new Uint8Array(0),
          originalText: '',
          authorId: 'user-2',
          authorName: 'Other User',
          authorHandle: '@otheruser',
          content: 'A comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
      ]);
      const ref = createRef<TaskCommentsSectionHandle>();
      render(<TaskCommentsSection ref={ref} taskId="task-1" />);

      fireEvent.click(await screen.findByRole('button', { name: /^Reply$/ }));
      fireEvent.change(await screen.findByPlaceholderText(/Write a reply/), {
        target: { value: 'half-written reply' },
      });

      await waitFor(() => {
        expect(ref.current?.hasUnsavedDraft()).toBe(true);
      });
    });

    it('is true while editing an existing comment', async () => {
      mockGetThreads.mockResolvedValue([
        {
          id: 'thread-1',
          noteId: 'task-1',
          anchorStart: new Uint8Array(0),
          anchorEnd: new Uint8Array(0),
          originalText: '',
          authorId: 'user-1',
          authorName: 'Test User',
          authorHandle: '@testuser',
          content: 'My comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
      ]);
      const ref = createRef<TaskCommentsSectionHandle>();
      render(<TaskCommentsSection ref={ref} taskId="task-1" />);

      fireEvent.click(await screen.findByTitle('Edit'));
      fireEvent.change(await screen.findByPlaceholderText(/Edit comment/), {
        target: { value: 'My comment, edited' },
      });

      await waitFor(() => {
        expect(ref.current?.hasUnsavedDraft()).toBe(true);
      });
    });

    it('is false again after the new comment is cleared', async () => {
      const ref = createRef<TaskCommentsSectionHandle>();
      render(<TaskCommentsSection ref={ref} taskId="task-1" />);

      const input = await screen.findByPlaceholderText(/Add a comment/);
      fireEvent.change(input, { target: { value: 'half-written' } });
      await waitFor(() => {
        expect(ref.current?.hasUnsavedDraft()).toBe(true);
      });

      fireEvent.change(input, { target: { value: '' } });
      await waitFor(() => {
        expect(ref.current?.hasUnsavedDraft()).toBe(false);
      });
    });
  });

  describe('live timestamp updates', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2024-01-01T12:00:00.000Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('updates the relative comment time as the clock advances, without a remount', async () => {
      mockGetThreads.mockResolvedValue([
        {
          id: 'thread-1',
          noteId: 'task-1',
          anchorStart: new Uint8Array(0),
          anchorEnd: new Uint8Array(0),
          originalText: '',
          authorId: 'user-1',
          authorName: 'Test User',
          authorHandle: '@testuser',
          content: 'This is a comment',
          created: Date.now() - 3600000,
          modified: Date.now() - 3600000,
          resolved: false,
        },
      ]);

      render(<TaskCommentsSection taskId="task-1" />);

      await waitFor(() => {
        expect(screen.getByText('1h ago')).toBeInTheDocument();
      });

      await act(async () => {
        jest.advanceTimersByTime(3600000);
      });

      await waitFor(() => {
        expect(screen.getByText('2h ago')).toBeInTheDocument();
      });
    });
  });
});
