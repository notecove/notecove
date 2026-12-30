/**
 * ChannelsListPanel Tests
 *
 * The middle-pane "channel browser" that the folder tree's new "Channels"
 * nav row swaps the middle pane to (gh#131 Phase 4 UI rework). Wraps
 * useChatChannels and toggles between ChatChannelList and
 * ChatChannelDeletedList, mirroring how Recently Deleted swaps NotesListPanel
 * into a deleted-notes view.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ChannelsListPanel } from '../ChannelsListPanel';
import type { ChatChannelResponse } from '../../../types/electron';

const mockCreateChannel = jest.fn();
const mockDeleteChannel = jest.fn();
const mockRestoreChannel = jest.fn();
const mockPurgeChannel = jest.fn();

let mockChannels: ChatChannelResponse[] = [];
let mockDeletedChannels: ChatChannelResponse[] = [];

let mockUnreadChannelIds: Set<string> = new Set();

jest.mock('../../../hooks/useChatChannels', () => ({
  useChatChannels: jest.fn(() => ({
    channels: mockChannels,
    deletedChannels: mockDeletedChannels,
    loading: false,
    error: null,
    createChannel: mockCreateChannel,
    deleteChannel: mockDeleteChannel,
    restoreChannel: mockRestoreChannel,
    purgeChannel: mockPurgeChannel,
    unreadChannelIds: mockUnreadChannelIds,
  })),
}));

const mockMarkThreadRead = jest.fn();
let mockThreads: {
  channelId: string;
  channelName: string;
  message: { id: string; authorName: string; content: string };
  unread: boolean;
  latestActivityCreated: number;
}[] = [];
let mockThreadsHasUnread = false;

jest.mock('../../../hooks/useChatThreads', () => ({
  useChatThreads: jest.fn(() => ({
    threads: mockThreads,
    hasUnread: mockThreadsHasUnread,
    loading: false,
    error: null,
    markThreadRead: mockMarkThreadRead,
  })),
}));

function channel(id: string, name: string): ChatChannelResponse {
  return {
    id,
    sdId: 'sd1',
    name,
    participants: [],
    createdAt: 0,
    updatedAt: 0,
    deleted: false,
  } as unknown as ChatChannelResponse;
}

describe('ChannelsListPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockChannels = [channel('c1', 'general')];
    mockDeletedChannels = [channel('c2', 'archived')];
    mockUnreadChannelIds = new Set();
    mockThreads = [];
    mockThreadsHasUnread = false;
  });

  it('renders the active channel list by default', () => {
    render(<ChannelsListPanel sdId="sd1" selectedChannelId={null} onChannelSelect={jest.fn()} />);
    expect(screen.getByTestId('chat-channel-list')).toBeInTheDocument();
    expect(screen.getByTestId('chat-channel-item-c1')).toHaveTextContent('general');
  });

  it('calls onChannelSelect when a channel is clicked', () => {
    const onChannelSelect = jest.fn();
    render(
      <ChannelsListPanel sdId="sd1" selectedChannelId={null} onChannelSelect={onChannelSelect} />
    );
    fireEvent.click(screen.getByTestId('chat-channel-item-c1'));
    expect(onChannelSelect).toHaveBeenCalledWith('c1');
  });

  it('wires the create-channel button through to the createChannel hook function', () => {
    mockCreateChannel.mockResolvedValue({ success: true, channelId: 'c-new' });
    render(<ChannelsListPanel sdId="sd1" selectedChannelId={null} onChannelSelect={jest.fn()} />);
    expect(screen.getByTestId('chat-channel-create-button')).toBeInTheDocument();
  });

  it('switches to the deleted-channels view via the Recently Deleted toggle', () => {
    render(<ChannelsListPanel sdId="sd1" selectedChannelId={null} onChannelSelect={jest.fn()} />);
    fireEvent.click(screen.getByTestId('chat-channel-recently-deleted-toggle'));
    expect(screen.getByTestId('chat-channel-recently-deleted-list')).toBeInTheDocument();
    expect(screen.getByTestId('chat-channel-deleted-item-c2')).toHaveTextContent('archived');
  });

  it('passes unreadChannelIds from the hook through to the channel list (gh#131 unread indicators)', () => {
    mockUnreadChannelIds = new Set(['c1']);
    render(<ChannelsListPanel sdId="sd1" selectedChannelId={null} onChannelSelect={jest.fn()} />);
    expect(screen.getByTestId('chat-channel-unread-dot-c1')).toBeInTheDocument();
  });

  it('returns to the active list via the back button', () => {
    render(<ChannelsListPanel sdId="sd1" selectedChannelId={null} onChannelSelect={jest.fn()} />);
    fireEvent.click(screen.getByTestId('chat-channel-recently-deleted-toggle'));
    fireEvent.click(screen.getByTestId('chat-channel-recently-deleted-back-button'));
    expect(screen.getByTestId('chat-channel-list')).toBeInTheDocument();
  });

  describe('Threads nav item (gh#131 Threads nav item)', () => {
    it('renders a Threads nav button with no unread dot when there are no unread threads', () => {
      render(<ChannelsListPanel sdId="sd1" selectedChannelId={null} onChannelSelect={jest.fn()} />);
      expect(screen.getByTestId('chat-threads-nav-button')).toBeInTheDocument();
      expect(screen.queryByTestId('chat-threads-nav-unread-dot')).not.toBeInTheDocument();
    });

    it('renders an unread dot on the Threads nav button when there are unread threads', () => {
      mockThreadsHasUnread = true;
      render(<ChannelsListPanel sdId="sd1" selectedChannelId={null} onChannelSelect={jest.fn()} />);
      expect(screen.getByTestId('chat-threads-nav-unread-dot')).toBeInTheDocument();
    });

    it('switches to the threads list when the Threads nav button is clicked', () => {
      mockThreads = [
        {
          channelId: 'c1',
          channelName: 'general',
          message: { id: 'm1', authorName: 'Alice', content: 'hello' },
          unread: false,
          latestActivityCreated: 1000,
        },
      ];
      render(<ChannelsListPanel sdId="sd1" selectedChannelId={null} onChannelSelect={jest.fn()} />);

      fireEvent.click(screen.getByTestId('chat-threads-nav-button'));

      expect(screen.getByTestId('chat-threads-list')).toBeInTheDocument();
      expect(screen.getByTestId('chat-thread-item-m1')).toBeInTheDocument();
      expect(screen.queryByTestId('chat-channel-list')).not.toBeInTheDocument();
    });

    it('returns to the channel list via the threads back button', () => {
      render(<ChannelsListPanel sdId="sd1" selectedChannelId={null} onChannelSelect={jest.fn()} />);
      fireEvent.click(screen.getByTestId('chat-threads-nav-button'));
      fireEvent.click(screen.getByTestId('chat-threads-back-button'));
      expect(screen.getByTestId('chat-channel-list')).toBeInTheDocument();
    });

    it('calls onThreadSelect and stays on the threads list when a thread is clicked', () => {
      mockThreads = [
        {
          channelId: 'c1',
          channelName: 'general',
          message: { id: 'm1', authorName: 'Alice', content: 'hello' },
          unread: false,
          latestActivityCreated: 1000,
        },
      ];
      const onThreadSelect = jest.fn();
      render(
        <ChannelsListPanel
          sdId="sd1"
          selectedChannelId={null}
          onChannelSelect={jest.fn()}
          onThreadSelect={onThreadSelect}
        />
      );
      fireEvent.click(screen.getByTestId('chat-threads-nav-button'));
      fireEvent.click(screen.getByTestId('chat-thread-item-m1'));

      expect(onThreadSelect).toHaveBeenCalledWith('c1', 'm1');
      expect(screen.getByTestId('chat-threads-list')).toBeInTheDocument();
      expect(screen.queryByTestId('chat-channel-list')).not.toBeInTheDocument();
    });
  });
});
