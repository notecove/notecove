import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatMessageResponse } from '../../../types/electron';

jest.mock('../../CommentPanel/CommentEditor', () =>
  jest.requireActual('../../CommentPanel/__tests__/mockCommentEditor')
);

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
});
