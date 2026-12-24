/**
 * CommentPanel Component Tests
 */

import { render, screen, waitFor, fireEvent, act, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CommentPanel } from '../CommentPanel';

// Replace the TipTap composer with a plain textarea for test simplicity
jest.mock('../CommentEditor', () => jest.requireActual('./mockCommentEditor'));

// Mock electronAPI
const mockGetThreads = jest.fn();
const mockGetReplies = jest.fn();
const mockGetReactions = jest.fn();
const mockUpdateThread = jest.fn();
const mockDeleteThread = jest.fn();
const mockAddReply = jest.fn();
const mockAddReaction = jest.fn();
const mockRemoveReaction = jest.fn();
const mockOnThreadAdded = jest.fn((_cb: (noteId: string, threadId: string) => void) => jest.fn());
const mockOnThreadUpdated = jest.fn((_cb: (noteId: string, threadId: string) => void) => jest.fn());
const mockOnThreadDeleted = jest.fn(() => jest.fn());
const mockOnReplyAdded = jest.fn(
  (_cb: (noteId: string, threadId: string, replyId: string) => void) => jest.fn()
);
const mockOnReplyUpdated = jest.fn(
  (_cb: (noteId: string, threadId: string, replyId: string) => void) => jest.fn()
);
const mockOnReplyDeleted = jest.fn(() => jest.fn());
const mockOnReactionAdded = jest.fn(() => jest.fn());
const mockOnReactionRemoved = jest.fn(() => jest.fn());

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    comment: {
      getThreads: mockGetThreads,
      getReplies: mockGetReplies,
      getReactions: mockGetReactions,
      updateThread: mockUpdateThread,
      deleteThread: mockDeleteThread,
      addReply: mockAddReply,
      addReaction: mockAddReaction,
      removeReaction: mockRemoveReaction,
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
      getCurrentProfile: jest.fn().mockResolvedValue({
        profileId: 'test-profile-id',
        username: 'Test User',
        handle: '@testuser',
      }),
      onProfileChanged: jest.fn(() => () => {
        /* unsubscribe */
      }),
    },
  },
});

describe('CommentPanel', () => {
  const mockOnClose = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetThreads.mockResolvedValue([]);
    mockGetReplies.mockResolvedValue([]);
    mockGetReactions.mockResolvedValue([]);
    // jsdom does not implement scrollIntoView
    Element.prototype.scrollIntoView = jest.fn();
  });

  it('should render empty state when no noteId is provided', async () => {
    render(<CommentPanel noteId={null} onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Select a note to view comments')).toBeInTheDocument();
    });
  });

  it('should render header with close button', async () => {
    render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Comments')).toBeInTheDocument();
    });

    // Find and click the close button
    const closeButton = screen.getByRole('button', { name: 'Close comments' });
    expect(closeButton).toBeInTheDocument();
    fireEvent.click(closeButton);
    expect(mockOnClose).toHaveBeenCalled();
  });

  it('should render empty state when no threads exist', async () => {
    mockGetThreads.mockResolvedValue([]);

    render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

    await waitFor(() => {
      expect(
        screen.getByText('No comments yet. Select text and click the comment button or press ⌘⌥M.')
      ).toBeInTheDocument();
    });
  });

  it('should display threads when they exist', async () => {
    const mockThreads = [
      {
        id: 'thread-1',
        noteId: 'test-note',
        authorName: 'Test User',
        authorHandle: '@testuser',
        content: 'This is a test comment',
        originalText: 'Some quoted text',
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
    ];
    mockGetThreads.mockResolvedValue(mockThreads);

    render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
      expect(screen.getByText('This is a test comment')).toBeInTheDocument();
      expect(screen.getByText(/Some quoted text/)).toBeInTheDocument();
    });
  });

  it('constrains the comment content flex item so long unbroken text cannot overflow its frame', async () => {
    const longContent = 'a'.repeat(200);
    const mockThreads = [
      {
        id: 'thread-1',
        noteId: 'test-note',
        authorName: 'Test User',
        authorHandle: '@testuser',
        content: longContent,
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
    ];
    mockGetThreads.mockResolvedValue(mockThreads);

    render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

    const contentEl = await screen.findByText(longContent);
    // The content sits in a `flex: 1` box; without `min-width: 0` a flex item's
    // default min-width ('auto') lets an unbroken run of text force it wider
    // than the available space, overflowing past the comment card's border.
    const flexItem = contentEl.parentElement;
    expect(flexItem).not.toBeNull();
    expect(window.getComputedStyle(flexItem!).minWidth).toBe('0px');
  });

  it('should show resolved threads count when they exist', async () => {
    const mockThreads = [
      {
        id: 'thread-1',
        noteId: 'test-note',
        authorName: 'User 1',
        content: 'Open comment',
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
      {
        id: 'thread-2',
        noteId: 'test-note',
        authorName: 'User 2',
        content: 'Resolved comment',
        created: Date.now(),
        modified: Date.now(),
        resolved: true,
        resolvedBy: 'user-1',
        resolvedAt: Date.now(),
      },
    ];
    mockGetThreads.mockResolvedValue(mockThreads);

    render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

    await waitFor(() => {
      expect(screen.getByText(/1 resolved/)).toBeInTheDocument();
    });
  });

  it('should call onThreadSelect when a thread is clicked', async () => {
    const mockOnThreadSelect = jest.fn();
    const mockThreads = [
      {
        id: 'thread-1',
        noteId: 'test-note',
        authorName: 'Test User',
        content: 'Test comment',
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      },
    ];
    mockGetThreads.mockResolvedValue(mockThreads);

    render(
      <CommentPanel noteId="test-note" onClose={mockOnClose} onThreadSelect={mockOnThreadSelect} />
    );

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument();
    });

    // Click on the thread (the Paper element containing the thread)
    const threadElement = screen.getByText('Test User').closest('[class*="MuiPaper-root"]');
    if (threadElement) {
      fireEvent.click(threadElement);
      expect(mockOnThreadSelect).toHaveBeenCalledWith('thread-1');
    }
  });

  describe('Edit functionality', () => {
    it('should show edit button only for own comments', async () => {
      const mockThreads = [
        {
          id: 'thread-1',
          noteId: 'test-note',
          authorId: 'test-profile-id', // Current user's comment
          authorName: 'You',
          content: 'My comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
        {
          id: 'thread-2',
          noteId: 'test-note',
          authorId: 'other-user', // Someone else's comment
          authorName: 'Other User',
          content: 'Their comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
      ];
      mockGetThreads.mockResolvedValue(mockThreads);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.getByText('My comment')).toBeInTheDocument();
        expect(screen.getByText('Their comment')).toBeInTheDocument();
      });

      // Should show edit button for own comment
      const editButtons = screen.getAllByTitle('Edit comment');
      expect(editButtons).toHaveLength(1);
    });

    it('should enter edit mode when edit button is clicked', async () => {
      const mockThreads = [
        {
          id: 'thread-1',
          noteId: 'test-note',
          authorId: 'test-profile-id',
          authorName: 'You',
          content: 'Original comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
      ];
      mockGetThreads.mockResolvedValue(mockThreads);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.getByText('Original comment')).toBeInTheDocument();
      });

      // Click edit button
      const editButton = screen.getByTitle('Edit comment');
      fireEvent.click(editButton);

      // Should show edit form with textarea
      await waitFor(() => {
        expect(screen.getByDisplayValue('Original comment')).toBeInTheDocument();
        expect(screen.getByText('Save')).toBeInTheDocument();
        expect(screen.getByText('Cancel')).toBeInTheDocument();
      });
    });

    it('should save edited comment when Save is clicked', async () => {
      const mockThreads = [
        {
          id: 'thread-1',
          noteId: 'test-note',
          authorId: 'test-profile-id',
          authorName: 'You',
          content: 'Original comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
      ];
      mockGetThreads.mockResolvedValue(mockThreads);
      mockUpdateThread.mockResolvedValue(undefined);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.getByText('Original comment')).toBeInTheDocument();
      });

      // Click edit button
      fireEvent.click(screen.getByTitle('Edit comment'));

      // Edit the comment
      const textarea = screen.getByDisplayValue('Original comment');
      fireEvent.change(textarea, { target: { value: 'Updated comment' } });

      // Click save
      fireEvent.click(screen.getByText('Save'));

      await waitFor(() => {
        expect(mockUpdateThread).toHaveBeenCalledWith('test-note', 'thread-1', {
          content: '',
          contentJson: expect.stringContaining('Updated comment'),
        });
      });
    });
  });

  describe('Reply expand/collapse behavior', () => {
    const threadWithReplies = {
      id: 'thread-1',
      noteId: 'test-note',
      authorName: 'Test User',
      content: 'Test comment',
      created: Date.now(),
      modified: Date.now(),
      resolved: false,
    };

    const mockReply = {
      id: 'reply-1',
      threadId: 'thread-1',
      noteId: 'test-note',
      authorName: 'Reply Author',
      content: 'A reply',
      created: Date.now(),
      modified: Date.now(),
    };

    it('should expand replies by default when thread has replies', async () => {
      mockGetThreads.mockResolvedValue([threadWithReplies]);
      mockGetReplies.mockResolvedValue([mockReply]);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      // ExpandLessIcon is shown when expanded (not ExpandMoreIcon)
      await waitFor(() => {
        expect(screen.queryByTestId('ExpandLessIcon')).toBeInTheDocument();
        expect(screen.queryByTestId('ExpandMoreIcon')).not.toBeInTheDocument();
      });
    });

    it('should allow user to collapse replies', async () => {
      mockGetThreads.mockResolvedValue([threadWithReplies]);
      mockGetReplies.mockResolvedValue([mockReply]);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.queryByTestId('ExpandLessIcon')).toBeInTheDocument();
      });

      // Click the replies header to collapse
      fireEvent.click(screen.getByText('1 reply'));

      await waitFor(() => {
        expect(screen.queryByTestId('ExpandMoreIcon')).toBeInTheDocument();
        expect(screen.queryByTestId('ExpandLessIcon')).not.toBeInTheDocument();
      });
    });

    it('should re-expand a collapsed thread when a new reply is added', async () => {
      mockGetThreads.mockResolvedValue([threadWithReplies]);
      mockGetReplies.mockResolvedValue([mockReply]);

      let replyAddedCallback: ((noteId: string, threadId: string, replyId: string) => void) | null =
        null;
      mockOnReplyAdded.mockImplementation((cb) => {
        replyAddedCallback = cb;
        return jest.fn();
      });

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.queryByTestId('ExpandLessIcon')).toBeInTheDocument();
      });

      // Collapse the thread
      fireEvent.click(screen.getByText('1 reply'));
      await waitFor(() => {
        expect(screen.queryByTestId('ExpandMoreIcon')).toBeInTheDocument();
      });

      // Simulate a new reply being added via the IPC event
      const newReply = { ...mockReply, id: 'reply-2', content: 'A second reply' };
      mockGetReplies.mockResolvedValue([mockReply, newReply]);
      act(() => {
        replyAddedCallback?.('test-note', 'thread-1', 'reply-2');
      });

      await waitFor(() => {
        expect(screen.queryByTestId('ExpandLessIcon')).toBeInTheDocument();
        expect(screen.queryByTestId('ExpandMoreIcon')).not.toBeInTheDocument();
      });
    });

    it('should re-expand a collapsed thread when a reply arrives without a reply-added event', async () => {
      mockGetThreads.mockResolvedValue([threadWithReplies]);
      mockGetReplies.mockResolvedValue([mockReply]);

      let threadUpdatedCallback: ((noteId: string, threadId: string) => void) | null = null;
      mockOnThreadUpdated.mockImplementation((cb) => {
        threadUpdatedCallback = cb;
        return jest.fn();
      });

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.queryByTestId('ExpandLessIcon')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByText('1 reply'));
      await waitFor(() => {
        expect(screen.queryByTestId('ExpandMoreIcon')).toBeInTheDocument();
      });

      // Sync delivers a reply and the panel reloads for some other event
      const newReply = { ...mockReply, id: 'reply-2', content: 'A second reply' };
      mockGetReplies.mockResolvedValue([mockReply, newReply]);
      act(() => {
        threadUpdatedCallback?.('test-note', 'thread-1');
      });

      await waitFor(() => {
        expect(screen.queryByTestId('ExpandLessIcon')).toBeInTheDocument();
        expect(screen.queryByTestId('ExpandMoreIcon')).not.toBeInTheDocument();
      });
    });

    it('should expand a thread that arrives later already carrying replies', async () => {
      const otherThread = { ...threadWithReplies, id: 'thread-0', content: 'Older comment' };
      mockGetThreads.mockResolvedValue([otherThread]);
      mockGetReplies.mockResolvedValue([]);

      let threadAddedCallback: ((noteId: string, threadId: string) => void) | null = null;
      mockOnThreadAdded.mockImplementation((cb) => {
        threadAddedCallback = cb;
        return jest.fn();
      });

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);
      await waitFor(() => {
        expect(screen.getByText('Older comment')).toBeInTheDocument();
      });

      mockGetThreads.mockResolvedValue([otherThread, threadWithReplies]);
      mockGetReplies.mockImplementation((_noteId: string, threadId: string) =>
        Promise.resolve(threadId === 'thread-1' ? [mockReply] : [])
      );
      act(() => {
        threadAddedCallback?.('test-note', 'thread-1');
      });

      await waitFor(() => {
        expect(screen.queryByTestId('ExpandLessIcon')).toBeInTheDocument();
      });
    });

    it('should keep collapsed thread collapsed when an unrelated event fires', async () => {
      mockGetThreads.mockResolvedValue([threadWithReplies]);
      mockGetReplies.mockResolvedValue([mockReply]);

      let replyUpdatedCallback:
        ((noteId: string, threadId: string, replyId: string) => void) | null = null;
      mockOnReplyUpdated.mockImplementation((cb) => {
        replyUpdatedCallback = cb;
        return jest.fn();
      });

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.queryByTestId('ExpandLessIcon')).toBeInTheDocument();
      });

      // Collapse the thread
      fireEvent.click(screen.getByText('1 reply'));
      await waitFor(() => {
        expect(screen.queryByTestId('ExpandMoreIcon')).toBeInTheDocument();
      });

      // Simulate a reply being updated (unrelated event — should NOT re-expand)
      act(() => {
        replyUpdatedCallback?.('test-note', 'thread-1', 'reply-1');
      });

      await waitFor(() => {
        expect(screen.queryByTestId('ExpandMoreIcon')).toBeInTheDocument();
        expect(screen.queryByTestId('ExpandLessIcon')).not.toBeInTheDocument();
      });
    });
  });

  describe('Delete functionality', () => {
    it('should show delete button only for own comments', async () => {
      const mockThreads = [
        {
          id: 'thread-1',
          noteId: 'test-note',
          authorId: 'test-profile-id',
          authorName: 'You',
          content: 'My comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
        {
          id: 'thread-2',
          noteId: 'test-note',
          authorId: 'other-user',
          authorName: 'Other User',
          content: 'Their comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
      ];
      mockGetThreads.mockResolvedValue(mockThreads);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.getByText('My comment')).toBeInTheDocument();
        expect(screen.getByText('Their comment')).toBeInTheDocument();
      });

      // Should show only one delete button (for own comment)
      const deleteButtons = screen.getAllByText('Delete');
      expect(deleteButtons).toHaveLength(1);
    });

    it('should show confirmation dialog when delete is clicked', async () => {
      const mockThreads = [
        {
          id: 'thread-1',
          noteId: 'test-note',
          authorId: 'test-profile-id',
          authorName: 'You',
          content: 'My comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
      ];
      mockGetThreads.mockResolvedValue(mockThreads);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.getByText('My comment')).toBeInTheDocument();
      });

      // Click delete button
      fireEvent.click(screen.getByText('Delete'));

      // Should show confirmation dialog
      await waitFor(() => {
        expect(screen.getByText('Delete Comment')).toBeInTheDocument();
        expect(
          screen.getByText(
            'Are you sure you want to delete this comment? This action cannot be undone.'
          )
        ).toBeInTheDocument();
      });
    });

    it('should delete comment when confirmed', async () => {
      const mockThreads = [
        {
          id: 'thread-1',
          noteId: 'test-note',
          authorId: 'test-profile-id',
          authorName: 'You',
          content: 'My comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
      ];
      mockGetThreads.mockResolvedValue(mockThreads);
      mockDeleteThread.mockResolvedValue(undefined);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.getByText('My comment')).toBeInTheDocument();
      });

      // Click delete button
      fireEvent.click(screen.getByText('Delete'));

      // Wait for dialog and confirm
      await waitFor(() => {
        expect(screen.getByText('Delete Comment')).toBeInTheDocument();
      });

      // Find and click the Confirm button (not the Delete button on the thread)
      // There are now two Delete buttons - one in thread, one in dialog
      // Get the one in the dialog (it's inside DialogActions)
      const dialogButtons = screen.getAllByText('Delete');
      const confirmDeleteButton = dialogButtons.find((btn) =>
        btn.closest('[class*="MuiDialogActions"]')
      );
      if (confirmDeleteButton) {
        fireEvent.click(confirmDeleteButton);
      }

      await waitFor(() => {
        expect(mockDeleteThread).toHaveBeenCalledWith('test-note', 'thread-1');
      });
    });

    it('should cancel delete when Cancel is clicked', async () => {
      const mockThreads = [
        {
          id: 'thread-1',
          noteId: 'test-note',
          authorId: 'test-profile-id',
          authorName: 'You',
          content: 'My comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
        },
      ];
      mockGetThreads.mockResolvedValue(mockThreads);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.getByText('My comment')).toBeInTheDocument();
      });

      // Click delete button
      fireEvent.click(screen.getByText('Delete'));

      // Wait for dialog
      await waitFor(() => {
        expect(screen.getByText('Delete Comment')).toBeInTheDocument();
      });

      // Click Cancel
      fireEvent.click(screen.getByText('Cancel'));

      // Dialog should close, deleteThread should not be called
      await waitFor(() => {
        expect(screen.queryByText('Delete Comment')).not.toBeInTheDocument();
      });
      expect(mockDeleteThread).not.toHaveBeenCalled();
    });
  });

  describe('Auto-enter edit mode', () => {
    it('should open edit textbox for new comment even when editingThreadId is stale from a closed panel', async () => {
      const threadA = {
        id: 'thread-a',
        noteId: 'test-note',
        authorId: 'test-profile-id',
        authorName: 'You',
        content: '',
        originalText: 'selected text A',
        anchorStart: new Uint8Array([0, 0, 0, 1]),
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      };
      const threadB = {
        id: 'thread-b',
        noteId: 'test-note',
        authorId: 'test-profile-id',
        authorName: 'You',
        content: '',
        originalText: 'selected text B',
        anchorStart: new Uint8Array([0, 0, 0, 2]),
        created: Date.now() + 1,
        modified: Date.now() + 1,
        resolved: false,
      };

      // Capture the onThreadAdded IPC callback so we can fire it manually
      let threadAddedCallback: ((noteId: string, threadId: string) => void) | null = null;
      (mockOnThreadAdded as jest.Mock).mockImplementation(
        (cb: (noteId: string, threadId: string) => void) => {
          threadAddedCallback = cb;
          return jest.fn();
        }
      );

      // Step 1: Render with thread A selected (first comment — empty, owned by current user)
      mockGetThreads.mockResolvedValue([threadA]);
      const { rerender } = render(
        <CommentPanel noteId="test-note" onClose={mockOnClose} selectedThreadId="thread-a" />
      );

      // Auto-enter edit mode fires for thread A (editingThreadId = "thread-a")
      await waitFor(() => {
        expect(screen.getByRole('textbox')).toBeInTheDocument();
      });

      // Step 2: Simulate panel close — selectedThreadId becomes null
      // editingThreadId remains "thread-a" (stale) — this is the bug condition
      rerender(<CommentPanel noteId="test-note" onClose={mockOnClose} selectedThreadId={null} />);

      // Step 3: New comment created — threads updated, selectedThreadId → "thread-b"
      mockGetThreads.mockResolvedValue([threadA, threadB]);
      rerender(
        <CommentPanel noteId="test-note" onClose={mockOnClose} selectedThreadId="thread-b" />
      );

      // Trigger loadThreads via the IPC onThreadAdded event (as the main process would)
      act(() => {
        threadAddedCallback?.('test-note', 'thread-b');
      });

      // Step 4: The edit textbox should appear for thread B, not be blocked by stale editingThreadId
      await waitFor(() => {
        const threadBQuote = screen.getByText(/selected text B/);
        const threadBSection = threadBQuote.closest('[class*="MuiPaper-root"]');
        expect(threadBSection).not.toBeNull();
        expect(within(threadBSection as HTMLElement).getByRole('textbox')).toBeInTheDocument();
      });
    });
  });
  describe('Rich (contentJson) comments', () => {
    const richDoc = JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'rich body', marks: [{ type: 'bold' }] }],
        },
      ],
    });
    const richThread = {
      id: 'thread-rich',
      noteId: 'test-note',
      authorId: 'test-profile-id', // Current user's comment
      authorName: 'You',
      content: '', // rich comments store only contentJson
      contentJson: richDoc,
      created: Date.now(),
      modified: Date.now(),
      resolved: false,
    };

    it('renders a contentJson-only thread with formatting', async () => {
      mockGetThreads.mockResolvedValue([richThread]);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.getByText('rich body').closest('strong')).not.toBeNull();
      });
      expect(screen.queryByText('No comment text')).not.toBeInTheDocument();
    });

    it('renders an image-only thread instead of "No comment text" (gh#106)', async () => {
      const imageDoc = JSON.stringify({
        type: 'doc',
        content: [{ type: 'notecoveImage', attrs: { imageId: 'notes_n_1', sdId: 'sd1' } }],
      });
      const imageOnlyThread = {
        id: 'thread-image',
        noteId: 'test-note',
        authorId: 'test-profile-id',
        authorName: 'You',
        content: '', // image-only: no plain text at all
        contentJson: imageDoc,
        created: Date.now(),
        modified: Date.now(),
        resolved: false,
      };
      mockGetThreads.mockResolvedValue([imageOnlyThread]);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.queryByText('No comment text')).not.toBeInTheDocument();
      });
      // RichCommentContent mounted and attempted to load the image (electronAPI.media
      // isn't mocked in this suite, so it resolves to the loading/error state) rather
      // than the empty-comment placeholder being shown in its place.
      expect(screen.queryByText(/Loading image|Image unavailable/)).toBeInTheDocument();
    });

    it('does not treat a rich thread as an empty draft (no auto-edit, no discard on unmount)', async () => {
      mockGetThreads.mockResolvedValue([richThread]);

      const { unmount } = render(
        <CommentPanel noteId="test-note" onClose={mockOnClose} selectedThreadId="thread-rich" />
      );

      await waitFor(() => {
        expect(screen.getByText('rich body')).toBeInTheDocument();
      });
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

      unmount();
      expect(mockDeleteThread).not.toHaveBeenCalled();
    });

    it('lets the author edit a rich thread, saving contentJson only', async () => {
      mockGetThreads.mockResolvedValue([richThread]);
      mockUpdateThread.mockResolvedValue(undefined);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

      await waitFor(() => {
        expect(screen.getByText('rich body')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByTitle('Edit comment'));
      const textarea = await screen.findByDisplayValue('rich body');
      fireEvent.change(textarea, { target: { value: 'rich body edited' } });
      fireEvent.click(screen.getByText('Save'));

      await waitFor(() => {
        expect(mockUpdateThread).toHaveBeenCalledWith('test-note', 'thread-rich', {
          content: '',
          contentJson: expect.stringContaining('rich body edited'),
        });
      });
    });

    it('renders a contentJson-only reply', async () => {
      mockGetThreads.mockResolvedValue([
        { ...richThread, id: 'thread-r', contentJson: null, content: 'parent' },
      ]);
      mockGetReplies.mockResolvedValue([
        {
          id: 'reply-1',
          threadId: 'thread-r',
          authorId: 'other-user',
          authorName: 'Other',
          content: '',
          contentJson: richDoc,
          created: Date.now(),
          modified: Date.now(),
        },
      ]);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} selectedThreadId="thread-r" />);

      await waitFor(() => {
        expect(screen.getByText('rich body')).toBeInTheDocument();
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
          noteId: 'test-note',
          authorName: 'Test User',
          authorHandle: '@testuser',
          content: 'This is a test comment',
          created: Date.now() - 3600000,
          modified: Date.now() - 3600000,
          resolved: false,
        },
      ]);

      render(<CommentPanel noteId="test-note" onClose={mockOnClose} />);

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
