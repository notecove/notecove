/**
 * useChatMessages Hook Tests
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useChatMessages } from '../useChatMessages';
import type { ChatMessageResponse } from '../../types/electron';

let onSyncUpdatedCallback: ((channelId: string, sdId: string) => void) | null = null;
let onMessageAddedCallback: ((channelId: string, messageId: string) => void) | null = null;
const mockGetMessages = jest.fn();
const mockGetReadState = jest.fn();
const mockMarkChannelRead = jest.fn();
const mockOnSyncUpdated = jest.fn().mockImplementation((cb) => {
  onSyncUpdatedCallback = cb;
  return () => {
    onSyncUpdatedCallback = null;
  };
});
const mockOnMessageAdded = jest.fn().mockImplementation((cb) => {
  onMessageAddedCallback = cb;
  return () => {
    onMessageAddedCallback = null;
  };
});
const noop = jest.fn().mockImplementation(() => () => {
  /* unsubscribe */
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    user: {
      getCurrentProfile: jest.fn().mockResolvedValue({
        profileId: 'profile-1',
        username: 'Test User',
        handle: '@testuser',
      }),
      onProfileChanged: jest.fn(() => () => {
        /* unsubscribe */
      }),
    },
    chatChannel: {
      getMessages: mockGetMessages,
      getReadState: mockGetReadState,
      markChannelRead: mockMarkChannelRead,
      postMessage: jest.fn().mockResolvedValue(undefined),
      addReply: jest.fn().mockResolvedValue(undefined),
      editMessage: jest.fn().mockResolvedValue(undefined),
      deleteMessage: jest.fn().mockResolvedValue(undefined),
      refreshPendingLink: jest.fn().mockResolvedValue({ success: true }),
      onMessageAdded: mockOnMessageAdded,
      onReplyAdded: noop,
      onReactionAdded: noop,
      onMessageEdited: noop,
      onMessageDeleted: noop,
      onSyncUpdated: mockOnSyncUpdated,
    },
  },
});

function createMockMessage(overrides: Partial<ChatMessageResponse> = {}): ChatMessageResponse {
  return {
    id: 'message-1',
    channelId: 'channel-1',
    authorId: 'profile-1',
    authorName: 'Test User',
    authorHandle: '@testuser',
    content: 'hello',
    contentJson: null,
    created: 1000,
    modified: 1000,
    deleted: false,
    deletedAt: null,
    delivered: true,
    pending: [],
    replies: [],
    reactions: [],
    ...overrides,
  };
}

describe('useChatMessages', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onSyncUpdatedCallback = null;
    onMessageAddedCallback = null;
    mockGetMessages.mockResolvedValue({ messages: [] });
    mockGetReadState.mockResolvedValue({ lastReadCreated: 0, lastReadMessageId: null });
    mockMarkChannelRead.mockResolvedValue(undefined);
  });

  it('posts a reply via addReply using the current user profile, then reloads messages (gh#131 threads)', async () => {
    mockGetMessages.mockResolvedValueOnce({ messages: [] });
    const { result } = renderHook(() => useChatMessages('channel-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGetMessages.mockResolvedValueOnce({
      messages: [
        createMockMessage({
          id: 'message-1',
          replies: [
            {
              id: 'reply-1',
              messageId: 'message-1',
              authorId: 'profile-1',
              authorName: 'Test User',
              authorHandle: '@testuser',
              content: 'a reply',
              contentJson: null,
              created: 2000,
              modified: 2000,
            },
          ],
        }),
      ],
    });

    await act(async () => {
      await result.current.addReply('message-1', 'a reply');
    });

    expect(window.electronAPI.chatChannel.addReply).toHaveBeenCalledWith('channel-1', 'message-1', {
      authorId: 'profile-1',
      authorName: 'Test User',
      authorHandle: '@testuser',
      content: 'a reply',
      format: 'prosemirror',
    });
    await waitFor(() => {
      expect(result.current.messages[0]?.replies).toHaveLength(1);
    });
  });

  it('reloads messages when a chatChannel.updated sync event fires for the open channel', async () => {
    mockGetMessages.mockResolvedValueOnce({ messages: [] });
    const { result } = renderHook(() => useChatMessages('channel-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.messages).toEqual([]);

    // chatChannel.updated is what actually fires when a message is reloaded
    // via cross-instance sync (ActivitySync's chatChannel reload branch) -
    // the onMessageAdded/etc. listeners only fire for this instance's own
    // postMessage calls, so a message posted on another device would
    // otherwise never appear in an already-open channel.
    mockGetMessages.mockResolvedValueOnce({ messages: [createMockMessage({ id: 'message-2' })] });

    act(() => {
      onSyncUpdatedCallback?.('channel-1', 'sd-1');
    });

    await waitFor(() => {
      expect(result.current.messages).toHaveLength(1);
    });
    expect(result.current.messages[0]?.id).toBe('message-2');
  });

  it('ignores a chatChannel.updated sync event for a different channel', async () => {
    const { result } = renderHook(() => useChatMessages('channel-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGetMessages.mockClear();

    act(() => {
      onSyncUpdatedCallback?.('channel-other', 'sd-1');
    });

    expect(mockGetMessages).not.toHaveBeenCalled();
  });

  it('captures the pre-existing read-state as the "new messages" divider boundary, then marks the channel read (gh#131 unread indicators)', async () => {
    mockGetReadState.mockResolvedValueOnce({ lastReadCreated: 5000, lastReadMessageId: 'm-5' });
    const { result } = renderHook(() => useChatMessages('channel-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(mockGetReadState).toHaveBeenCalledWith('channel-1');
    expect(result.current.unreadDividerBoundary).toBe(5000);
    expect(mockMarkChannelRead).toHaveBeenCalledWith('channel-1');
  });

  it('does not touch the divider boundary again when a later message-added event re-marks the channel read', async () => {
    mockGetReadState.mockResolvedValueOnce({ lastReadCreated: 5000, lastReadMessageId: 'm-5' });
    const { result } = renderHook(() => useChatMessages('channel-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.unreadDividerBoundary).toBe(5000);

    mockMarkChannelRead.mockClear();
    mockGetMessages.mockResolvedValueOnce({
      messages: [createMockMessage({ id: 'message-new', created: 9000 })],
    });

    act(() => {
      onMessageAddedCallback?.('channel-1', 'message-new');
    });

    await waitFor(() => {
      expect(result.current.messages).toHaveLength(1);
    });
    // Still marked read again (so the dot doesn't light up while the
    // channel stays open)...
    expect(mockMarkChannelRead).toHaveBeenCalledWith('channel-1');
    // ...but the frozen divider boundary captured at open-time doesn't move.
    expect(result.current.unreadDividerBoundary).toBe(5000);
  });

  it('does not call getReadState or markChannelRead when there is no open channel', async () => {
    const { result } = renderHook(() => useChatMessages(null));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(mockGetReadState).not.toHaveBeenCalled();
    expect(mockMarkChannelRead).not.toHaveBeenCalled();
  });
});
