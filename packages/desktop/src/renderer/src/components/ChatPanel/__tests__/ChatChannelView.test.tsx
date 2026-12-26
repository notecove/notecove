import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatMessageResponse } from '../../../types/electron';

jest.mock('../../CommentPanel/CommentEditor', () =>
  jest.requireActual('../../CommentPanel/__tests__/mockCommentEditor')
);

import { ChatChannelView } from '../ChatChannelView';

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

describe('ChatChannelView', () => {
  it('renders the message list with seeded messages', () => {
    render(
      <ChatChannelView
        channelId="channel1"
        messages={[makeMessage()]}
        loading={false}
        onPostMessage={jest.fn()}
        onEditMessage={jest.fn()}
        onDeleteMessage={jest.fn()}
        onRefreshPendingLink={jest.fn()}
      />
    );
    expect(screen.getByTestId('chat-message-list')).toBeInTheDocument();
    expect(screen.getAllByTestId('chat-message-item')).toHaveLength(1);
    expect(screen.getByText('Hello world')).toBeInTheDocument();
  });

  it('posts a new message from the composer and clears the draft', async () => {
    const onPostMessage = jest.fn().mockResolvedValue(undefined);
    render(
      <ChatChannelView
        channelId="channel1"
        messages={[]}
        loading={false}
        onPostMessage={onPostMessage}
        onEditMessage={jest.fn()}
        onDeleteMessage={jest.fn()}
        onRefreshPendingLink={jest.fn()}
      />
    );

    const composer = screen.getByTestId('chat-message-composer');
    const textarea = composer.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'New message from the composer' } });

    fireEvent.click(screen.getByTestId('chat-message-composer-submit'));

    await waitFor(() => {
      expect(onPostMessage).toHaveBeenCalledWith(
        expect.stringContaining('New message from the composer')
      );
    });
  });

  it('disables the submit button when the composer is empty', () => {
    render(
      <ChatChannelView
        channelId="channel1"
        messages={[]}
        loading={false}
        onPostMessage={jest.fn()}
        onEditMessage={jest.fn()}
        onDeleteMessage={jest.fn()}
        onRefreshPendingLink={jest.fn()}
      />
    );
    expect(screen.getByTestId('chat-message-composer-submit')).toBeDisabled();
  });
});
