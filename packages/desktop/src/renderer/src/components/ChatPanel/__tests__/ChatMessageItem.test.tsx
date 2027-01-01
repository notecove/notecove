import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatMessageResponse } from '../../../types/electron';

jest.mock('../../CommentPanel/CommentEditor', () =>
  jest.requireActual('../../CommentPanel/__tests__/mockCommentEditor')
);

jest.mock('../ChatReactionDisplay', () => ({
  ChatReactionDisplay: ({ targetId }: { targetId: string }) => (
    <div data-testid="chat-reaction-display">{`reactions:${targetId}`}</div>
  ),
}));

jest.mock('../ChatReactionPicker', () => ({
  ChatReactionPicker: ({ targetId }: { targetId: string }) => (
    <div data-testid="chat-reaction-picker">{`picker:${targetId}`}</div>
  ),
}));

import { ChatMessageItem, chatMessageItemAreEqual } from '../ChatMessageItem';

function makeMessage(overrides: Partial<ChatMessageResponse> = {}): ChatMessageResponse {
  return {
    id: 'msg1',
    channelId: 'channel1',
    authorId: 'alice',
    authorName: 'Alice',
    authorHandle: '@alice',
    content: 'Hello world',
    contentJson: JSON.stringify({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello world' }] }],
    }),
    created: Date.now(),
    modified: Date.now(),
    deleted: false,
    deletedAt: null,
    delivered: true,
    pending: [],
    replies: [],
    reactions: [],
    ...overrides,
  };
}

function formatDate(): string {
  return 'just now';
}

describe('ChatMessageItem', () => {
  it('renders author name and content', () => {
    render(
      <ChatMessageItem
        message={makeMessage()}
        channelId="channel1"
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onRefreshPendingLink={jest.fn()}
        formatDate={formatDate}
      />
    );
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Hello world')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-message-edited-marker')).not.toBeInTheDocument();
  });

  it('opens a note link chip via onOpenNote when clicked (GH #131 follow-up)', () => {
    const onOpenNote = jest.fn();
    render(
      <ChatMessageItem
        message={makeMessage({
          content: 'see My Note',
          contentJson: JSON.stringify({
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'see [[abcdefghijklmnopqrstuvwxyz|My Note]]' }],
              },
            ],
          }),
        })}
        channelId="channel1"
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onRefreshPendingLink={jest.fn()}
        formatDate={formatDate}
        onOpenNote={onOpenNote}
      />
    );

    fireEvent.click(screen.getByText('My Note'));
    expect(onOpenNote).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz', undefined);
  });

  it('opens a task link chip via onOpenTask when clicked (GH #131 follow-up)', () => {
    const onOpenTask = jest.fn();
    render(
      <ChatMessageItem
        message={makeMessage({
          content: 'see My Task',
          contentJson: JSON.stringify({
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'see [[T:abcdefghijklmnopqrstuvwxyz|My Task]]' }],
              },
            ],
          }),
        })}
        channelId="channel1"
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onRefreshPendingLink={jest.fn()}
        formatDate={formatDate}
        onOpenTask={onOpenTask}
      />
    );

    fireEvent.click(screen.getByText('My Task'));
    expect(onOpenTask).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz');
  });

  it('shows the edited marker when editedAt is set', () => {
    render(
      <ChatMessageItem
        message={makeMessage({ editedAt: Date.now() })}
        channelId="channel1"
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onRefreshPendingLink={jest.fn()}
        formatDate={formatDate}
      />
    );
    expect(screen.getByTestId('chat-message-edited-marker')).toBeInTheDocument();
  });

  it('renders a tombstone placeholder instead of content when deleted', () => {
    render(
      <ChatMessageItem
        message={makeMessage({ deleted: true, content: '' })}
        channelId="channel1"
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onRefreshPendingLink={jest.fn()}
        formatDate={formatDate}
      />
    );
    expect(screen.getByTestId('chat-message-deleted-placeholder')).toBeInTheDocument();
    expect(screen.queryByText('Hello world')).not.toBeInTheDocument();
    expect(screen.queryByTestId('chat-message-more-button')).not.toBeInTheDocument();
  });

  describe('"..." message actions menu (gh#131 bug fix: replaces separate edit/delete icon buttons)', () => {
    it('does not render separate edit/delete icon buttons', () => {
      render(
        <ChatMessageItem
          message={makeMessage()}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
        />
      );
      expect(screen.queryByTestId('chat-message-edit-button')).not.toBeInTheDocument();
      expect(screen.queryByTestId('chat-message-delete-button')).not.toBeInTheDocument();
      expect(screen.getByTestId('chat-message-more-button')).toBeInTheDocument();
    });

    it('opens a menu with Edit and Delete items when the "..." button is clicked', async () => {
      render(
        <ChatMessageItem
          message={makeMessage()}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
          currentAuthorId="alice"
        />
      );
      fireEvent.click(screen.getByTestId('chat-message-more-button'));
      expect(await screen.findByTestId('chat-message-edit-menu-item')).toBeInTheDocument();
      expect(screen.getByTestId('chat-message-delete-menu-item')).toBeInTheDocument();
    });

    it('hides Edit and Delete items for a message authored by someone else (gh#131 code review Finding #7)', async () => {
      render(
        <ChatMessageItem
          message={makeMessage({ authorId: 'alice' })}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
          currentAuthorId="bob"
        />
      );
      fireEvent.click(screen.getByTestId('chat-message-more-button'));
      expect(await screen.findByTestId('chat-message-copy-text-menu-item')).toBeInTheDocument();
      expect(screen.queryByTestId('chat-message-edit-menu-item')).not.toBeInTheDocument();
      expect(screen.queryByTestId('chat-message-delete-menu-item')).not.toBeInTheDocument();
    });

    it('shows an edit composer in place when the Edit menu item is clicked, and submits the edit', async () => {
      const onEdit = jest.fn().mockResolvedValue(undefined);
      render(
        <ChatMessageItem
          message={makeMessage()}
          channelId="channel1"
          onEdit={onEdit}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
          currentAuthorId="alice"
        />
      );

      fireEvent.click(screen.getByTestId('chat-message-more-button'));
      fireEvent.click(await screen.findByTestId('chat-message-edit-menu-item'));
      const composer = await screen.findByTestId('chat-message-edit-composer');
      const textarea = composer.querySelector('textarea');
      expect(textarea).not.toBeNull();

      fireEvent.change(textarea as HTMLTextAreaElement, { target: { value: 'Updated content' } });
      fireEvent.click(screen.getByTestId('chat-message-edit-submit'));

      await waitFor(() => {
        expect(onEdit).toHaveBeenCalledWith('msg1', expect.stringContaining('Updated content'));
      });
    });

    it('reports the error via onError when editing fails (gh#131 code review Finding #5)', async () => {
      const onEdit = jest.fn().mockRejectedValue(new Error('Not authorized to edit this message'));
      const onError = jest.fn();
      render(
        <ChatMessageItem
          message={makeMessage()}
          channelId="channel1"
          onEdit={onEdit}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
          onError={onError}
          currentAuthorId="alice"
        />
      );

      fireEvent.click(screen.getByTestId('chat-message-more-button'));
      fireEvent.click(await screen.findByTestId('chat-message-edit-menu-item'));
      const composer = await screen.findByTestId('chat-message-edit-composer');
      const textarea = composer.querySelector('textarea');

      fireEvent.change(textarea as HTMLTextAreaElement, { target: { value: 'Updated content' } });
      fireEvent.click(screen.getByTestId('chat-message-edit-submit'));

      await waitFor(() => {
        expect(onError).toHaveBeenCalledWith('Not authorized to edit this message');
      });
      // The edit composer stays open on failure, so the user doesn't lose their draft.
      expect(screen.getByTestId('chat-message-edit-composer')).toBeInTheDocument();
    });

    it('asks for confirmation before deleting, and calls onDelete only when confirmed', async () => {
      const onDelete = jest.fn().mockResolvedValue(undefined);
      render(
        <ChatMessageItem
          message={makeMessage()}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={onDelete}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
          currentAuthorId="alice"
        />
      );

      fireEvent.click(screen.getByTestId('chat-message-more-button'));
      fireEvent.click(await screen.findByTestId('chat-message-delete-menu-item'));
      const cancelButton = await screen.findByTestId('chat-message-delete-cancel-button');
      fireEvent.click(cancelButton);
      expect(onDelete).not.toHaveBeenCalled();

      fireEvent.click(screen.getByTestId('chat-message-more-button'));
      fireEvent.click(await screen.findByTestId('chat-message-delete-menu-item'));
      const confirmButton = await screen.findByTestId('chat-message-delete-confirm-button');
      fireEvent.click(confirmButton);

      await waitFor(() => {
        expect(onDelete).toHaveBeenCalledWith('msg1');
      });
    });

    it('reports the error via onError when deleting fails (gh#131 code review Finding #5)', async () => {
      const onDelete = jest
        .fn()
        .mockRejectedValue(new Error('Not authorized to delete this message'));
      const onError = jest.fn();
      render(
        <ChatMessageItem
          message={makeMessage()}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={onDelete}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
          onError={onError}
          currentAuthorId="alice"
        />
      );

      fireEvent.click(screen.getByTestId('chat-message-more-button'));
      fireEvent.click(await screen.findByTestId('chat-message-delete-menu-item'));
      const confirmButton = await screen.findByTestId('chat-message-delete-confirm-button');
      fireEvent.click(confirmButton);

      await waitFor(() => {
        expect(onError).toHaveBeenCalledWith('Not authorized to delete this message');
      });
    });

    it('copies the plain-text content to the clipboard via the Copy message text item', async () => {
      const writeText = jest.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      render(
        <ChatMessageItem
          message={makeMessage({ content: 'Hello world' })}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
        />
      );

      fireEvent.click(screen.getByTestId('chat-message-more-button'));
      fireEvent.click(await screen.findByTestId('chat-message-copy-text-menu-item'));

      expect(writeText).toHaveBeenCalledWith('Hello world');
    });

    it('calls onOpenThread when the Reply in thread item is clicked', async () => {
      const onOpenThread = jest.fn();
      render(
        <ChatMessageItem
          message={makeMessage({ id: 'msg1' })}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
          onOpenThread={onOpenThread}
        />
      );

      fireEvent.click(screen.getByTestId('chat-message-more-button'));
      fireEvent.click(await screen.findByTestId('chat-message-reply-in-thread-menu-item'));

      expect(onOpenThread).toHaveBeenCalledWith('msg1');
    });
  });

  describe('reactions (gh#131 follow-up: reaction UI was missing entirely from chat)', () => {
    it('renders ChatReactionDisplay for the message when not deleted', () => {
      render(
        <ChatMessageItem
          message={makeMessage({ id: 'msg1' })}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
        />
      );
      expect(screen.getByTestId('chat-reaction-display')).toHaveTextContent('reactions:msg1');
    });

    it('does not render ChatReactionDisplay when the message is deleted', () => {
      render(
        <ChatMessageItem
          message={makeMessage({ deleted: true, content: '' })}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
        />
      );
      expect(screen.queryByTestId('chat-reaction-display')).not.toBeInTheDocument();
    });

    it('opens the reaction picker when the "Add reaction" button is clicked', async () => {
      render(
        <ChatMessageItem
          message={makeMessage({ id: 'msg1' })}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
        />
      );
      expect(screen.queryByTestId('chat-reaction-picker')).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId('chat-message-react-button'));
      expect(await screen.findByTestId('chat-reaction-picker')).toHaveTextContent('picker:msg1');
    });
  });

  describe('thread participants/count row (gh#131: start/open a thread from a message)', () => {
    it('does not render a thread row when there are no replies', () => {
      render(
        <ChatMessageItem
          message={makeMessage({ replies: [] })}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
        />
      );
      expect(screen.queryByTestId('chat-message-thread-row')).not.toBeInTheDocument();
    });

    it('shows participant initials and a reply count, and opens the thread when clicked', () => {
      const onOpenThread = jest.fn();
      render(
        <ChatMessageItem
          message={makeMessage({
            id: 'msg1',
            replies: [
              {
                id: 'r1',
                messageId: 'msg1',
                authorId: 'bob',
                authorName: 'Bob',
                authorHandle: '@bob',
                content: 'reply 1',
                contentJson: null,
                created: 1,
                modified: 1,
              },
              {
                id: 'r2',
                messageId: 'msg1',
                authorId: 'carol',
                authorName: 'Carol',
                authorHandle: '@carol',
                content: 'reply 2',
                contentJson: null,
                created: 2,
                modified: 2,
              },
            ],
          })}
          channelId="channel1"
          onEdit={jest.fn()}
          onDelete={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          formatDate={formatDate}
          onOpenThread={onOpenThread}
        />
      );

      const row = screen.getByTestId('chat-message-thread-row');
      expect(row).toHaveTextContent('2 replies');
      expect(screen.getByText('B')).toBeInTheDocument();
      expect(screen.getByText('C')).toBeInTheDocument();

      fireEvent.click(row);
      expect(onOpenThread).toHaveBeenCalledWith('msg1');
    });
  });

  // useChatMessages' load() replaces the whole message array with freshly
  // deserialized objects on every reload (gh#131 code review Finding -
  // Performance) - no message object reference ever survives a poll. Without
  // a comparator that looks past reference identity, wrapping ChatMessageItem
  // in React.memo would buy nothing: every item would still be judged
  // "changed" on every single reload.
  describe('chatMessageItemAreEqual (gh#131 code review Finding - Performance)', () => {
    function makeProps(overrides: Partial<ChatMessageResponse> = {}) {
      return {
        message: makeMessage(overrides),
        channelId: 'channel1',
        onEdit: jest.fn(),
        onDelete: jest.fn(),
        onRefreshPendingLink: jest.fn(),
        formatDate,
      };
    }

    it('treats a freshly-deserialized but content-identical message as equal', () => {
      const prev = makeProps();
      const next = { ...prev, message: makeMessage() };
      expect(prev.message).not.toBe(next.message);
      expect(chatMessageItemAreEqual(prev, next)).toBe(true);
    });

    it('detects a content change behind a new message object', () => {
      const prev = makeProps();
      const next = { ...prev, message: makeMessage({ content: 'edited content' }) };
      expect(chatMessageItemAreEqual(prev, next)).toBe(false);
    });

    it('detects an editedAt change behind a new message object', () => {
      const prev = makeProps();
      const next = { ...prev, message: makeMessage({ editedAt: Date.now() }) };
      expect(chatMessageItemAreEqual(prev, next)).toBe(false);
    });

    it('detects a deleted change behind a new message object', () => {
      const prev = makeProps();
      const next = { ...prev, message: makeMessage({ deleted: true }) };
      expect(chatMessageItemAreEqual(prev, next)).toBe(false);
    });

    it('detects a delivered change behind a new message object', () => {
      const prev = makeProps();
      const next = { ...prev, message: makeMessage({ delivered: false }) };
      expect(chatMessageItemAreEqual(prev, next)).toBe(false);
    });

    it('detects a new reply added behind a new message object', () => {
      const prev = makeProps();
      const next = {
        ...prev,
        message: makeMessage({
          replies: [
            {
              id: 'r1',
              messageId: 'msg1',
              authorId: 'bob',
              authorName: 'Bob',
              authorHandle: '@bob',
              content: 'reply',
              contentJson: null,
              created: 1,
              modified: 1,
            },
          ],
        }),
      };
      expect(chatMessageItemAreEqual(prev, next)).toBe(false);
    });

    it('detects a reaction added behind a new message object', () => {
      const prev = makeProps();
      const next = {
        ...prev,
        message: makeMessage({
          reactions: [
            {
              id: 'r1',
              targetType: 'message' as const,
              targetId: 'msg1',
              emoji: '👍',
              authorId: 'bob',
              authorName: 'Bob',
              created: 1,
            },
          ],
        }),
      };
      expect(chatMessageItemAreEqual(prev, next)).toBe(false);
    });

    it('treats equivalent pending links as equal despite a new array reference', () => {
      const pending = [{ itemType: 'note' as const, itemId: 'n1', title: 'Note 1' }];
      const prev = makeProps({ pending });
      const next = { ...prev, message: makeMessage({ pending: [...pending] }) };
      expect(chatMessageItemAreEqual(prev, next)).toBe(true);
    });

    it('ignores an unchanged message reference and only compares the other props', () => {
      const message = makeMessage();
      const prev = { ...makeProps(), message };
      const next = { ...prev, currentAuthorId: 'alice' };
      expect(chatMessageItemAreEqual(prev, next)).toBe(false);
    });
  });
});
