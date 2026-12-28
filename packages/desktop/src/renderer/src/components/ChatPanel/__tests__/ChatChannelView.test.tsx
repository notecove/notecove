import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ChatChannelResponse, ChatMessageResponse } from '../../../types/electron';

jest.mock('../../CommentPanel/CommentEditor', () =>
  jest.requireActual('../../CommentPanel/__tests__/mockCommentEditor')
);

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
  mockGetChannel.mockResolvedValue(makeChannel());
  mockUpdateChannel.mockResolvedValue({ success: true, channel: makeChannel() });
  (window as unknown as { electronAPI: unknown }).electronAPI = {
    chatChannelHistory: {
      getSessions: jest.fn().mockResolvedValue([]),
    },
    chatChannel: {
      get: mockGetChannel,
      update: mockUpdateChannel,
      onUpdated: jest.fn().mockImplementation(() => () => {}),
      onSyncUpdated: jest.fn().mockImplementation(() => () => {}),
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
        onPostMessage={jest.fn()}
        onEditMessage={jest.fn()}
        onDeleteMessage={jest.fn()}
        onRefreshPendingLink={jest.fn()}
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
        onPostMessage={onPostMessage}
        onEditMessage={jest.fn()}
        onDeleteMessage={jest.fn()}
        onRefreshPendingLink={jest.fn()}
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

  it('disables the submit button when the composer is empty', async () => {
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
    await screen.findByTestId('chat-channel-header');
    expect(screen.getByTestId('chat-message-composer-submit')).toBeDisabled();
  });

  describe('channel history (gh#131 bug fix: Tools > View History, not a per-channel button)', () => {
    it('does not render a per-channel history button', async () => {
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
      await screen.findByTestId('chat-channel-header');
      expect(screen.queryByTestId('chat-channel-history-button')).not.toBeInTheDocument();
    });

    it('does not render the history overlay when showHistoryPanel is false', async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[]}
          loading={false}
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          showHistoryPanel={false}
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
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          showHistoryPanel={true}
          onHistoryPanelClose={jest.fn()}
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
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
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
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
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
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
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
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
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
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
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
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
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
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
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

    it('does not render a divider when unreadDividerBoundary is null (first-ever open)', async () => {
      render(
        <ChatChannelView
          channelId="channel1"
          messages={[makeMessage({ id: 'm1', created: 1000 })]}
          loading={false}
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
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
          onPostMessage={jest.fn()}
          onEditMessage={jest.fn()}
          onDeleteMessage={jest.fn()}
          onRefreshPendingLink={jest.fn()}
          unreadDividerBoundary={5000}
        />
      );
      await screen.findByTestId('chat-channel-header');
      expect(screen.queryByTestId('chat-unread-divider')).not.toBeInTheDocument();
    });
  });
});
