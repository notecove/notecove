/**
 * Accessibility tests for ChatChannelView (WCAG 4.1.3; gh#131 ADR review).
 *
 * Covers the two LiveAnnouncement regions added for this finding: the async-mutation-error
 * announcement (previously a bare Snackbar with no aria-live of its own) and the "New
 * messages" unread-divider announcement (previously role="status" on a Box that react-virtual
 * mounts and unmounts as the user scrolls, so a screen reader could never rely on it already
 * being in the DOM before its text changed).
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatChannelResponse, ChatMessageResponse } from '../../../types/electron';

jest.mock('../../CommentPanel/CommentEditor', () =>
  jest.requireActual('../../CommentPanel/__tests__/mockCommentEditor')
);

jest.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (options: { count: number; estimateSize?: () => number }) => {
    const count = options.count || 0;
    const estimateSize = options.estimateSize ?? ((): number => 50);
    return {
      getTotalSize: () => count * estimateSize(),
      getVirtualItems: () =>
        Array.from({ length: count }, (_, i) => ({
          key: i,
          index: i,
          start: i * estimateSize(),
          size: estimateSize(),
        })),
      measureElement: () => {},
      scrollToOffset: () => {},
      scrollToIndex: () => {},
    };
  },
}));

import { ChatChannelView } from '../ChatChannelView';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

function makeChannel(overrides: Partial<ChatChannelResponse> = {}): ChatChannelResponse {
  return {
    id: 'channel1',
    sdId: 'sd-1',
    name: 'general',
    participants: [],
    pinnedLinkId: null,
    description: null,
    deleted: false,
    created: 1000,
    modified: 1000,
    ...overrides,
  };
}

function makeMessage(overrides: Partial<ChatMessageResponse> = {}): ChatMessageResponse {
  const text = overrides.content ?? 'Hello world';
  return {
    id: 'msg1',
    channelId: 'channel1',
    authorId: 'alice',
    authorName: 'Alice',
    authorHandle: '@alice',
    content: text,
    contentJson: JSON.stringify({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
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

beforeEach(() => {
  jest.clearAllMocks();
  HTMLElement.prototype.scrollIntoView = jest.fn();
  (window as unknown as { electronAPI: unknown }).electronAPI = {
    user: {
      getCurrentProfile: jest.fn().mockResolvedValue({
        profileId: 'alice',
        username: 'Alice',
        handle: '@alice',
      }),
      onProfileChanged: jest.fn().mockImplementation(() => () => {}),
    },
    chatChannelHistory: {
      getSessions: jest.fn().mockResolvedValue([]),
    },
    chatChannel: {
      get: jest.fn().mockResolvedValue(makeChannel()),
      update: jest.fn().mockResolvedValue({ success: true, channel: makeChannel() }),
      onUpdated: jest.fn().mockImplementation(() => () => {}),
      onSyncUpdated: jest.fn().mockImplementation(() => () => {}),
      markThreadRead: jest.fn().mockResolvedValue(undefined),
      addReaction: jest.fn().mockResolvedValue({ success: true }),
      removeReaction: jest.fn().mockResolvedValue({ success: true }),
    },
  };
});

describe('ChatChannelView accessibility', () => {
  it('mounts both live regions unconditionally, starting empty', async () => {
    render(
      <ChatChannelView
        channelId="channel1"
        messages={[makeMessage()]}
        loading={false}
        actions={{
          onPostMessage: jest.fn(),
          onEditMessage: jest.fn(),
          onDeleteMessage: jest.fn(),
          onRefreshPendingLink: jest.fn(),
        }}
      />
    );
    await screen.findByTestId('chat-channel-header');
    expect(screen.getByTestId('chat-error-announcement')).toHaveTextContent('');
    expect(screen.getByTestId('chat-unread-announcement')).toHaveTextContent('');
  });

  it('announces "New messages" once an unread divider is present', async () => {
    render(
      <ChatChannelView
        channelId="channel1"
        messages={[
          makeMessage({ id: 'm1', created: 1000, content: 'old', authorId: 'bob' }),
          makeMessage({ id: 'm2', created: 2000, content: 'new from bob', authorId: 'bob' }),
        ]}
        loading={false}
        actions={{
          onPostMessage: jest.fn(),
          onEditMessage: jest.fn(),
          onDeleteMessage: jest.fn(),
          onRefreshPendingLink: jest.fn(),
        }}
        unreadDividerBoundary={1000}
        currentAuthorId="alice"
      />
    );
    await screen.findByTestId('chat-channel-header');
    await waitFor(() => {
      expect(screen.getByTestId('chat-unread-announcement')).toHaveTextContent('New messages');
    });
  });

  it('does not announce "New messages" when there is no unread divider', async () => {
    render(
      <ChatChannelView
        channelId="channel1"
        messages={[makeMessage({ id: 'm1', created: 1000 })]}
        loading={false}
        actions={{
          onPostMessage: jest.fn(),
          onEditMessage: jest.fn(),
          onDeleteMessage: jest.fn(),
          onRefreshPendingLink: jest.fn(),
        }}
        unreadDividerBoundary={null}
      />
    );
    await screen.findByTestId('chat-channel-header');
    expect(screen.getByTestId('chat-unread-announcement')).toHaveTextContent('');
  });

  it('has no axe violations', async () => {
    const { container } = render(
      <ChatChannelView
        channelId="channel1"
        messages={[
          makeMessage({ id: 'm1', created: 1000, content: 'old', authorId: 'bob' }),
          makeMessage({ id: 'm2', created: 2000, content: 'new from bob', authorId: 'bob' }),
        ]}
        loading={false}
        actions={{
          onPostMessage: jest.fn(),
          onEditMessage: jest.fn(),
          onDeleteMessage: jest.fn(),
          onRefreshPendingLink: jest.fn(),
        }}
        unreadDividerBoundary={1000}
        currentAuthorId="alice"
      />
    );
    await screen.findByTestId('chat-channel-header');
    await expectNoA11yViolations(container);
  });
});
