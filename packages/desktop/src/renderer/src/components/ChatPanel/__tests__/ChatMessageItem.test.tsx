import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatMessageResponse } from '../../../types/electron';

jest.mock('../../CommentPanel/CommentEditor', () =>
  jest.requireActual('../../CommentPanel/__tests__/mockCommentEditor')
);

import { ChatMessageItem } from '../ChatMessageItem';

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
    expect(screen.queryByTestId('chat-message-edit-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('chat-message-delete-button')).not.toBeInTheDocument();
  });

  it('shows an edit composer in place when the edit button is clicked, and submits the edit', async () => {
    const onEdit = jest.fn().mockResolvedValue(undefined);
    render(
      <ChatMessageItem
        message={makeMessage()}
        channelId="channel1"
        onEdit={onEdit}
        onDelete={jest.fn()}
        onRefreshPendingLink={jest.fn()}
        formatDate={formatDate}
      />
    );

    fireEvent.click(screen.getByTestId('chat-message-edit-button'));
    const composer = await screen.findByTestId('chat-message-edit-composer');
    const textarea = composer.querySelector('textarea');
    expect(textarea).not.toBeNull();

    fireEvent.change(textarea as HTMLTextAreaElement, { target: { value: 'Updated content' } });
    fireEvent.click(screen.getByTestId('chat-message-edit-submit'));

    await waitFor(() => {
      expect(onEdit).toHaveBeenCalledWith('msg1', expect.stringContaining('Updated content'));
    });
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
      />
    );

    fireEvent.click(screen.getByTestId('chat-message-delete-button'));
    const cancelButton = await screen.findByTestId('chat-message-delete-cancel-button');
    fireEvent.click(cancelButton);
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('chat-message-delete-button'));
    const confirmButton = await screen.findByTestId('chat-message-delete-confirm-button');
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(onDelete).toHaveBeenCalledWith('msg1');
    });
  });
});
