/**
 * useChatMessages Hook Tests
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useChatMessages } from '../useChatMessages';
import type { ChatMessageResponse } from '../../types/electron';

let onSyncUpdatedCallback: ((channelId: string, sdId: string) => void) | null = null;
const mockGetMessages = jest.fn();
const mockOnSyncUpdated = jest.fn().mockImplementation((cb) => {
  onSyncUpdatedCallback = cb;
  return () => {
    onSyncUpdatedCallback = null;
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
      postMessage: jest.fn().mockResolvedValue(undefined),
      editMessage: jest.fn().mockResolvedValue(undefined),
      deleteMessage: jest.fn().mockResolvedValue(undefined),
      refreshPendingLink: jest.fn().mockResolvedValue({ success: true }),
      onMessageAdded: noop,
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
    mockGetMessages.mockResolvedValue({ messages: [] });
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
});
