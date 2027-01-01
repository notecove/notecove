import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatMessageResponse } from '../../../types/electron';

jest.mock('../../CommentPanel/CommentEditor', () =>
  jest.requireActual('../../CommentPanel/__tests__/mockCommentEditor')
);

jest.mock('../ChatReactionDisplay', () => ({
  ChatReactionDisplay: ({ targetType, targetId }: { targetType: string; targetId: string }) => (
    <div data-testid="chat-reaction-display">{`reactions:${targetType}:${targetId}`}</div>
  ),
}));

jest.mock('../ChatReactionPicker', () => ({
  ChatReactionPicker: ({ targetType, targetId }: { targetType: string; targetId: string }) => (
    <div data-testid="chat-reaction-picker">{`picker:${targetType}:${targetId}`}</div>
  ),
}));

import { ChatThreadPanel } from '../ChatThreadPanel';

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

describe('ChatThreadPanel', () => {
  it('moves focus to the reply composer when a thread opens (gh#131 code review Finding - Accessibility)', () => {
    render(
      <ChatThreadPanel
        message={makeMessage()}
        channelId="channel1"
        onClose={jest.fn()}
        onAddReply={jest.fn()}
        formatDate={(ts) => new Date(ts).toISOString()}
      />
    );
    expect(screen.getByLabelText('Thread reply composer')).toHaveFocus();
  });

  describe('reactions (gh#131 follow-up: reaction UI was missing entirely from chat)', () => {
    it('renders reaction display and an "Add reaction" trigger for the root message', () => {
      render(
        <ChatThreadPanel
          message={makeMessage({ id: 'msg1' })}
          channelId="channel1"
          onClose={jest.fn()}
          onAddReply={jest.fn()}
          formatDate={(ts) => new Date(ts).toISOString()}
        />
      );
      expect(screen.getByTestId('chat-reaction-display')).toHaveTextContent(
        'reactions:message:msg1'
      );
      fireEvent.click(screen.getByTestId('chat-thread-message-react-button'));
      expect(screen.getByTestId('chat-reaction-picker')).toHaveTextContent('picker:message:msg1');
    });

    it('renders reaction display and an "Add reaction" trigger for each reply', () => {
      render(
        <ChatThreadPanel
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
            ],
          })}
          channelId="channel1"
          onClose={jest.fn()}
          onAddReply={jest.fn()}
          formatDate={(ts) => new Date(ts).toISOString()}
        />
      );
      const displays = screen.getAllByTestId('chat-reaction-display');
      expect(displays.some((d) => d.textContent === 'reactions:reply:r1')).toBe(true);
      fireEvent.click(screen.getByTestId('chat-thread-reply-react-button'));
      expect(screen.getByTestId('chat-reaction-picker')).toHaveTextContent('picker:reply:r1');
    });
  });
});
