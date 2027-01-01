import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatChannelResponse, ChatMessageResponse } from '../../../types/electron';

jest.mock('../../CommentPanel/CommentEditor', () =>
  jest.requireActual('../../CommentPanel/__tests__/mockCommentEditor')
);

// Scroll mechanics moved from direct scrollTop/scrollIntoView manipulation to
// virtualizer.scrollToIndex (gh#131 code review Finding - Performance:
// virtualized message list). The shared jest.setup.js mock renders every item
// regardless of scroll position (JSDOM has no layout engine), which is enough
// for the divider/content tests below, but its scrollToIndex is a bare no-op
// recreated on every render - not something call assertions can target. This
// file overrides it with a stable, spy-able mock instead.
const mockScrollToIndex = jest.fn();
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
      scrollToIndex: mockScrollToIndex,
    };
  },
}));

import { ChatChannelView } from '../ChatChannelView';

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

const mockGetChannel = jest.fn();
const mockUpdateChannel = jest.fn();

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
  // jsdom doesn't implement scrollIntoView; the component calls it as part
  // of the open-scroll behavior (gh#131 bug fix), so stub it everywhere.
  HTMLElement.prototype.scrollIntoView = jest.fn();
  mockGetChannel.mockResolvedValue(makeChannel());
  mockUpdateChannel.mockResolvedValue({ success: true, channel: makeChannel() });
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
      get: mockGetChannel,
      update: mockUpdateChannel,
      onUpdated: jest.fn().mockImplementation(() => () => {}),
      onSyncUpdated: jest.fn().mockImplementation(() => () => {}),
      markThreadRead: jest.fn().mockResolvedValue(undefined),
      addReaction: jest.fn().mockResolvedValue({ success: true }),
      removeReaction: jest.fn().mockResolvedValue({ success: true }),
    },
  };
});

describe('ChatChannelView', () => {
  it('renders the message list with seeded messages', async () => {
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
        actions={{
          onPostMessage: onPostMessage,
          onEditMessage: jest.fn(),
          onDeleteMessage: jest.fn(),
          onRefreshPendingLink: jest.fn(),
        }}
      />
    );

    await screen.findByTestId('chat-channel-header');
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

  it('shows an error snackbar when posting a message fails (gh#131 code review Finding #5)', async () => {
    const onPostMessage = jest.fn().mockRejectedValue(new Error('Channel not found'));
    render(
      <ChatChannelView
        channelId="channel1"
        messages={[]}
        loading={false}
        actions={{
          onPostMessage: onPostMessage,
          onEditMessage: jest.fn(),
          onDeleteMessage: jest.fn(),
          onRefreshPendingLink: jest.fn(),
        }}
      />
    );

    await screen.findByTestId('chat-channel-header');
    const composer = screen.getByTestId('chat-message-composer');
    const textarea = composer.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'New message from the composer' } });

    fireEvent.click(screen.getByTestId('chat-message-composer-submit'));

    await waitFor(() => {
      // Both the visual Snackbar and the screen-reader-only live region
      // (gh#131 ADR review - accessibility) render the error text, so two
      // matches are expected here.
      expect(screen.getAllByText('Channel not found')).toHaveLength(2);
    });
    expect(screen.getByTestId('chat-error-announcement')).toHaveAttribute('role', 'alert');
  });

  it('disables the submit button when the composer is empty', async () => {
    render(
      <ChatChannelView
        channelId="channel1"
        messages={[]}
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
    expect(screen.getByTestId('chat-message-composer-submit')).toBeDisabled();
  });

  describe('back/forward navigation buttons (gh#131 bug fix: chat panes need nav parity with notes/tasks)', () => {
    it('renders back/forward buttons, disabled state reflecting canGoBack/canGoForward', async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
          panelNav={{
            canGoBack: true,
            canGoForward: false,
            onGoBack: jest.fn(),
            onGoForward: jest.fn(),
          }}
        />
      );
      await screen.findByTestId('chat-channel-header');
      expect(screen.getByTestId('nav-back-button')).not.toBeDisabled();
      expect(screen.getByTestId('nav-forward-button')).toBeDisabled();
    });

    it('calls onGoBack/onGoForward when the buttons are clicked', async () => {
      const onGoBack = jest.fn();
      const onGoForward = jest.fn();
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
          panelNav={{
            canGoBack: true,
            canGoForward: true,
            onGoBack: onGoBack,
            onGoForward: onGoForward,
          }}
        />
      );
      await screen.findByTestId('chat-channel-header');
      fireEvent.click(screen.getByTestId('nav-back-button'));
      fireEvent.click(screen.getByTestId('nav-forward-button'));
      expect(onGoBack).toHaveBeenCalledTimes(1);
      expect(onGoForward).toHaveBeenCalledTimes(1);
    });
  });

  describe('channel history (gh#131 bug fix: Tools > View History, not a per-channel button)', () => {
    it('does not render a per-channel history button', async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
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
      expect(screen.queryByTestId('chat-channel-history-button')).not.toBeInTheDocument();
    });

    it('does not render the history overlay when showHistoryPanel is false', async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
          historyPanel={{
            show: false,
          }}
        />
      );
      await screen.findByTestId('chat-channel-header');
      expect(screen.queryByTestId('channel-history-overlay')).not.toBeInTheDocument();
    });

    it('renders the history overlay when showHistoryPanel is true (driven externally, e.g. Tools > View History)', async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
          historyPanel={{
            show: true,
            onClose: jest.fn(),
          }}
        />
      );
      await screen.findByTestId('chat-channel-header');
      expect(screen.getByTestId('channel-history-overlay')).toBeInTheDocument();
    });
  });

  describe('channel header (gh#131 bug fix: channel name/description in the header)', () => {
    it('shows the channel name once loaded', async () => {
      mockGetChannel.mockResolvedValueOnce(makeChannel({ name: 'project-updates' }));
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
        />
      );
      expect(await screen.findByTestId('chat-channel-name')).toHaveTextContent('project-updates');
    });

    it('shows an "Add a description" placeholder when the channel has no description', async () => {
      mockGetChannel.mockResolvedValueOnce(makeChannel({ description: null }));
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
        />
      );
      expect(await screen.findByTestId('chat-channel-description')).toHaveTextContent(
        'Add a description'
      );
    });

    it('shows the existing description when the channel has one', async () => {
      mockGetChannel.mockResolvedValueOnce(makeChannel({ description: 'For eng project updates' }));
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
        />
      );
      expect(await screen.findByTestId('chat-channel-description')).toHaveTextContent(
        'For eng project updates'
      );
    });

    it('renaming the channel: clicking the name, editing it, and blurring saves the new name', async () => {
      mockGetChannel.mockResolvedValueOnce(makeChannel({ name: 'general' }));
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
        />
      );

      const nameDisplay = await screen.findByTestId('chat-channel-name');
      fireEvent.click(nameDisplay);

      const nameInput = screen.getByLabelText('Channel name');
      fireEvent.change(nameInput, { target: { value: 'renamed-channel' } });
      fireEvent.blur(nameInput);

      await waitFor(() => {
        expect(mockUpdateChannel).toHaveBeenCalledWith('channel1', { name: 'renamed-channel' });
      });
    });

    it('setting a description: clicking the placeholder, typing, and blurring saves it', async () => {
      mockGetChannel.mockResolvedValueOnce(makeChannel({ description: null }));
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
        />
      );

      const descriptionDisplay = await screen.findByTestId('chat-channel-description');
      fireEvent.click(descriptionDisplay);

      const descriptionInput = screen.getByLabelText('Channel description');
      fireEvent.change(descriptionInput, { target: { value: 'A channel for updates' } });
      fireEvent.blur(descriptionInput);

      await waitFor(() => {
        expect(mockUpdateChannel).toHaveBeenCalledWith('channel1', {
          description: 'A channel for updates',
        });
      });
    });

    it('does not call update when blurring the name field without changing it', async () => {
      mockGetChannel.mockResolvedValueOnce(makeChannel({ name: 'general' }));
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
        />
      );

      const nameDisplay = await screen.findByTestId('chat-channel-name');
      fireEvent.click(nameDisplay);
      const nameInput = screen.getByLabelText('Channel name');
      fireEvent.blur(nameInput);

      await waitFor(() => {
        expect(screen.getByTestId('chat-channel-name')).toBeInTheDocument();
      });
      expect(mockUpdateChannel).not.toHaveBeenCalled();
    });
  });

  describe('"new messages" divider (gh#131 unread indicators)', () => {
    it('renders the divider immediately above the first message newer than unreadDividerBoundary', async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[
            makeMessage({ id: 'm1', created: 1000, content: 'old' }),
            makeMessage({ id: 'm2', created: 2000, content: 'new1' }),
            makeMessage({ id: 'm3', created: 3000, content: 'new2' }),
          ]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
          unreadDividerBoundary={1000}
        />
      );
      await screen.findByTestId('chat-channel-header');
      const list = screen.getByTestId('chat-message-list');
      const children = Array.from(
        list.querySelectorAll(
          '[data-testid="chat-unread-divider"], [data-testid="chat-message-item"]'
        )
      );
      const dividerIndex = children.findIndex(
        (el) => el.getAttribute('data-testid') === 'chat-unread-divider'
      );
      const firstNewIndex = children.findIndex((el) => el.textContent?.includes('new1'));
      expect(dividerIndex).toBeGreaterThan(-1);
      expect(dividerIndex).toBe(firstNewIndex - 1);
    });

    it('skips messages authored by the current profile and anchors on the first message from someone else', async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[
            makeMessage({ id: 'm1', created: 1000, content: 'old', authorId: 'bob' }),
            makeMessage({ id: 'm2', created: 2000, content: 'my own echo', authorId: 'alice' }),
            makeMessage({ id: 'm3', created: 3000, content: 'from bob', authorId: 'bob' }),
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
      const list = screen.getByTestId('chat-message-list');
      const children = Array.from(
        list.querySelectorAll(
          '[data-testid="chat-unread-divider"], [data-testid="chat-message-item"]'
        )
      );
      const dividerIndex = children.findIndex(
        (el) => el.getAttribute('data-testid') === 'chat-unread-divider'
      );
      const fromBobIndex = children.findIndex((el) => el.textContent?.includes('from bob'));
      expect(dividerIndex).toBeGreaterThan(-1);
      expect(dividerIndex).toBe(fromBobIndex - 1);
    });

    it("does not render a divider when every message newer than the boundary is the current profile's own", async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[
            makeMessage({ id: 'm1', created: 1000, content: 'old', authorId: 'bob' }),
            makeMessage({ id: 'm2', created: 2000, content: 'my own echo', authorId: 'alice' }),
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
      expect(screen.queryByTestId('chat-unread-divider')).not.toBeInTheDocument();
    });

    it('does not render a divider when unreadDividerBoundary is null (first-ever open)', async () => {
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
      expect(screen.queryByTestId('chat-unread-divider')).not.toBeInTheDocument();
    });

    it('does not render a divider when no message is newer than the boundary', async () => {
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
          unreadDividerBoundary={5000}
        />
      );
      await screen.findByTestId('chat-channel-header');
      expect(screen.queryByTestId('chat-unread-divider')).not.toBeInTheDocument();
    });
  });

  describe('auto-scroll on open (gh#131 bug fix: land at the bottom or at the unread divider)', () => {
    it('scrolls the message list to the bottom (last message index) when there is no unread divider', async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[
            makeMessage({ id: 'm1', created: 1000, content: 'first' }),
            makeMessage({ id: 'm2', created: 2000, content: 'second' }),
          ]}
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

      await waitFor(() => {
        expect(mockScrollToIndex).toHaveBeenCalledWith(1, { align: 'end' });
      });
    });

    it('scrolls to the unread divider index instead of the bottom when one is present', async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[
            makeMessage({ id: 'm1', created: 1000, content: 'old' }),
            makeMessage({ id: 'm2', created: 2000, content: 'new1' }),
          ]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
          unreadDividerBoundary={1000}
        />
      );
      await screen.findByTestId('chat-channel-header');
      await screen.findByTestId('chat-unread-divider');

      await waitFor(() => {
        expect(mockScrollToIndex).toHaveBeenCalledWith(1, { align: 'start' });
      });
      expect(mockScrollToIndex).not.toHaveBeenCalledWith(1, { align: 'end' });
    });

    it('does not re-scroll to the new bottom when a new message arrives but the user has scrolled up to read history', async () => {
      Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
        configurable: true,
        value: 500,
      });
      Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
        configurable: true,
        value: 0,
      });
      const { rerender } = render(
        <ChatChannelView
          channelId="channel1"
          messages={[makeMessage({ id: 'm1', created: 1000, content: 'first' })]}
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
      const list = screen.getByTestId('chat-message-list');
      await waitFor(() => {
        expect(mockScrollToIndex).toHaveBeenCalledWith(0, { align: 'end' });
      });
      mockScrollToIndex.mockClear();

      // Simulate the user scrolling up to read history, which the scroll
      // handler observes as "not near the bottom" (gh#131 bug fix: a new
      // message arriving shouldn't yank them back down while they're doing
      // that).
      list.scrollTop = 50;
      fireEvent.scroll(list);

      rerender(
        <ChatChannelView
          channelId="channel1"
          messages={[
            makeMessage({ id: 'm1', created: 1000, content: 'first' }),
            makeMessage({ id: 'm2', created: 2000, content: 'second' }),
          ]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
        />
      );

      expect(mockScrollToIndex).not.toHaveBeenCalled();
    });

    it('auto-scrolls to the new bottom index when a new message arrives and the user is already scrolled to the bottom (gh#131 feature: live stick-to-bottom)', async () => {
      Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
        configurable: true,
        value: 500,
      });
      Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
        configurable: true,
        value: 0,
      });
      const { rerender } = render(
        <ChatChannelView
          channelId="channel1"
          messages={[makeMessage({ id: 'm1', created: 1000, content: 'first' })]}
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
      const list = screen.getByTestId('chat-message-list');
      await waitFor(() => {
        expect(mockScrollToIndex).toHaveBeenCalledWith(0, { align: 'end' });
      });
      mockScrollToIndex.mockClear();

      // The user hasn't scrolled away - still at the bottom - when a new
      // message arrives. Simulate what a real scrollToIndex call would have
      // left scrollTop at (the mocked one, unlike the real implementation,
      // doesn't touch scrollTop itself).
      list.scrollTop = 500;
      fireEvent.scroll(list);

      rerender(
        <ChatChannelView
          channelId="channel1"
          messages={[
            makeMessage({ id: 'm1', created: 1000, content: 'first' }),
            makeMessage({ id: 'm2', created: 2000, content: 'second' }),
          ]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
          }}
        />
      );

      await waitFor(() => {
        expect(mockScrollToIndex).toHaveBeenCalledWith(1, { align: 'end' });
      });
    });
  });

  describe('thread side panel (gh#131: start/open a thread from a message)', () => {
    it('opens the side panel showing the message and its replies when the thread row is clicked', async () => {
      const message = makeMessage({
        id: 'msg1',
        content: 'root message',
        replies: [
          {
            id: 'reply1',
            messageId: 'msg1',
            authorId: 'bob',
            authorName: 'Bob',
            authorHandle: '@bob',
            content: 'a reply',
            contentJson: JSON.stringify({
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a reply' }] }],
            }),
            created: 2000,
            modified: 2000,
          },
        ],
      });
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[message]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
            onAddReply: jest.fn().mockResolvedValue(undefined),
          }}
        />
      );
      await screen.findByTestId('chat-channel-header');
      expect(screen.queryByTestId('chat-thread-panel')).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId('chat-message-thread-row'));

      const panel = await screen.findByTestId('chat-thread-panel');
      expect(panel).toHaveTextContent('root message');
      expect(panel).toHaveTextContent('Bob');
      expect(panel).toHaveTextContent('a reply');
    });

    it('closes the side panel when its close button is clicked', async () => {
      const message = makeMessage({
        id: 'msg1',
        replies: [
          {
            id: 'reply1',
            messageId: 'msg1',
            authorId: 'bob',
            authorName: 'Bob',
            authorHandle: '@bob',
            content: 'a reply',
            contentJson: null,
            created: 2000,
            modified: 2000,
          },
        ],
      });
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[message]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
            onAddReply: jest.fn().mockResolvedValue(undefined),
          }}
        />
      );
      await screen.findByTestId('chat-channel-header');
      fireEvent.click(screen.getByTestId('chat-message-thread-row'));
      await screen.findByTestId('chat-thread-panel');

      fireEvent.click(screen.getByTestId('chat-thread-panel-close'));

      expect(screen.queryByTestId('chat-thread-panel')).not.toBeInTheDocument();
    });

    it('submits a reply from the thread panel composer via onAddReply', async () => {
      const onAddReply = jest.fn().mockResolvedValue(undefined);
      const message = makeMessage({
        id: 'msg1',
        replies: [
          {
            id: 'reply1',
            messageId: 'msg1',
            authorId: 'bob',
            authorName: 'Bob',
            authorHandle: '@bob',
            content: 'a reply',
            contentJson: null,
            created: 2000,
            modified: 2000,
          },
        ],
      });
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[message]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
            onAddReply: onAddReply,
          }}
        />
      );
      await screen.findByTestId('chat-channel-header');
      fireEvent.click(screen.getByTestId('chat-message-thread-row'));
      const panel = await screen.findByTestId('chat-thread-panel');

      const textarea = panel.querySelector('textarea') as HTMLTextAreaElement;
      fireEvent.change(textarea, { target: { value: 'my new reply' } });
      fireEvent.click(screen.getByTestId('chat-thread-reply-submit'));

      await waitFor(() => {
        expect(onAddReply).toHaveBeenCalledWith('msg1', expect.stringContaining('my new reply'));
      });
    });

    it('shows an error snackbar when adding a reply fails (gh#131 code review Finding #5)', async () => {
      const onAddReply = jest.fn().mockRejectedValue(new Error('Message not found'));
      const message = makeMessage({
        id: 'msg1',
        replies: [
          {
            id: 'reply1',
            messageId: 'msg1',
            authorId: 'bob',
            authorName: 'Bob',
            authorHandle: '@bob',
            content: 'a reply',
            contentJson: null,
            created: 2000,
            modified: 2000,
          },
        ],
      });
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[message]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
            onAddReply: onAddReply,
          }}
        />
      );
      await screen.findByTestId('chat-channel-header');
      fireEvent.click(screen.getByTestId('chat-message-thread-row'));
      const panel = await screen.findByTestId('chat-thread-panel');

      const textarea = panel.querySelector('textarea') as HTMLTextAreaElement;
      fireEvent.change(textarea, { target: { value: 'my new reply' } });
      fireEvent.click(screen.getByTestId('chat-thread-reply-submit'));

      await waitFor(() => {
        expect(screen.getAllByText('Message not found')).toHaveLength(2);
      });
    });

    it('marks the thread read when it is opened by clicking the thread row', async () => {
      const message = makeMessage({
        id: 'msg1',
        replies: [
          {
            id: 'reply1',
            messageId: 'msg1',
            authorId: 'bob',
            authorName: 'Bob',
            authorHandle: '@bob',
            content: 'a reply',
            contentJson: null,
            created: 2000,
            modified: 2000,
          },
        ],
      });
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[message]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
            onAddReply: jest.fn().mockResolvedValue(undefined),
          }}
        />
      );
      await screen.findByTestId('chat-channel-header');
      fireEvent.click(screen.getByTestId('chat-message-thread-row'));
      await screen.findByTestId('chat-thread-panel');

      await waitFor(() => {
        expect(window.electronAPI.chatChannel.markThreadRead).toHaveBeenCalledWith('msg1');
      });
    });
  });

  describe('cross-channel thread navigation (gh#131 Threads nav item)', () => {
    it('opens the thread panel for initialThreadMessageId on mount', async () => {
      const message = makeMessage({
        id: 'msg1',
        content: 'root message',
        replies: [
          {
            id: 'reply1',
            messageId: 'msg1',
            authorId: 'bob',
            authorName: 'Bob',
            authorHandle: '@bob',
            content: 'a reply',
            contentJson: null,
            created: 2000,
            modified: 2000,
          },
        ],
      });
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[message]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
            onAddReply: jest.fn().mockResolvedValue(undefined),
          }}
          threadNav={{
            initialMessageId: 'msg1',
          }}
        />
      );

      const panel = await screen.findByTestId('chat-thread-panel');
      expect(panel).toHaveTextContent('root message');
    });

    it('calls onThreadOpened once the initialThreadMessageId has been applied', async () => {
      const onThreadOpened = jest.fn();
      const message = makeMessage({ id: 'msg1', replies: [] });
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[message]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
            onAddReply: jest.fn().mockResolvedValue(undefined),
          }}
          threadNav={{
            initialMessageId: 'msg1',
            onOpened: onThreadOpened,
          }}
        />
      );

      await waitFor(() => {
        expect(onThreadOpened).toHaveBeenCalled();
      });
    });

    it('marks the thread read when it is opened via initialThreadMessageId', async () => {
      const message = makeMessage({ id: 'msg1', replies: [] });
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[message]}
          loading={false}
          actions={{
            onPostMessage: jest.fn(),
            onEditMessage: jest.fn(),
            onDeleteMessage: jest.fn(),
            onRefreshPendingLink: jest.fn(),
            onAddReply: jest.fn().mockResolvedValue(undefined),
          }}
          threadNav={{
            initialMessageId: 'msg1',
          }}
        />
      );

      await waitFor(() => {
        expect(window.electronAPI.chatChannel.markThreadRead).toHaveBeenCalledWith('msg1');
      });
    });
  });
});
