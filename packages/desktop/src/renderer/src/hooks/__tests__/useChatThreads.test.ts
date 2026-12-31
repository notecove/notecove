/**
 * useChatThreads Hook Tests (gh#131 Threads nav item)
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useChatThreads } from '../useChatThreads';
import type { ChatMessageResponse } from '../../types/electron';

let onReplyAddedCallback:
  ((channelId: string, messageId: string, replyId: string, sdId: string) => void) | null = null;
let onThreadReadStateChangedCallback: ((messageId: string, sdId: string | null) => void) | null =
  null;
let onSyncUpdatedCallback: ((channelId: string, sdId: string) => void) | null = null;
let onDeletedCallback: ((channelId: string, sdId: string) => void) | null = null;
let onPermanentDeletedCallback: ((channelId: string) => void) | null = null;
const mockGetThreads = jest.fn();
const mockMarkThreadRead = jest.fn();
const mockOnReplyAdded = jest.fn().mockImplementation((cb) => {
  onReplyAddedCallback = cb;
  return () => {
    onReplyAddedCallback = null;
  };
});
const mockOnThreadReadStateChanged = jest.fn().mockImplementation((cb) => {
  onThreadReadStateChangedCallback = cb;
  return () => {
    onThreadReadStateChangedCallback = null;
  };
});
const mockOnSyncUpdated = jest.fn().mockImplementation((cb) => {
  onSyncUpdatedCallback = cb;
  return () => {
    onSyncUpdatedCallback = null;
  };
});
const mockOnDeleted = jest.fn().mockImplementation((cb) => {
  onDeletedCallback = cb;
  return () => {
    onDeletedCallback = null;
  };
});
const mockOnPermanentDeleted = jest.fn().mockImplementation((cb) => {
  onPermanentDeletedCallback = cb;
  return () => {
    onPermanentDeletedCallback = null;
  };
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    chatChannel: {
      getThreads: mockGetThreads,
      markThreadRead: mockMarkThreadRead,
      onReplyAdded: mockOnReplyAdded,
      onThreadReadStateChanged: mockOnThreadReadStateChanged,
      onSyncUpdated: mockOnSyncUpdated,
      onDeleted: mockOnDeleted,
      onPermanentDeleted: mockOnPermanentDeleted,
    },
  },
});

function createMockThread(
  overrides: Partial<{
    channelId: string;
    channelName: string;
    message: Partial<ChatMessageResponse>;
    unread: boolean;
    latestActivityCreated: number;
  }> = {}
) {
  return {
    channelId: 'channel-1',
    channelName: 'general',
    unread: false,
    latestActivityCreated: 1000,
    ...overrides,
    message: {
      id: 'message-1',
      channelId: 'channel-1',
      authorId: 'user-1',
      authorName: 'Alice',
      authorHandle: '@alice',
      content: 'root message',
      contentJson: null,
      created: 500,
      modified: 500,
      deleted: false,
      deletedAt: null,
      delivered: true,
      pending: [],
      replies: [],
      reactions: [],
      ...overrides.message,
    },
  };
}

describe('useChatThreads', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onReplyAddedCallback = null;
    onThreadReadStateChangedCallback = null;
    onSyncUpdatedCallback = null;
    onDeletedCallback = null;
    onPermanentDeletedCallback = null;
    mockGetThreads.mockResolvedValue([]);
  });

  it('returns no threads and no unread indicator when there is no active SD or profile', async () => {
    const { result } = renderHook(() => useChatThreads(null, null));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.threads).toEqual([]);
    expect(result.current.hasUnread).toBe(false);
    expect(mockGetThreads).not.toHaveBeenCalled();
  });

  it('loads threads for the active SD and profile', async () => {
    mockGetThreads.mockResolvedValueOnce([createMockThread()]);
    const { result } = renderHook(() => useChatThreads('sd-1', 'user-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(mockGetThreads).toHaveBeenCalledWith('sd-1', 'user-1');
    expect(result.current.threads).toHaveLength(1);
  });

  it('sets hasUnread true when any thread is unread, for the nav item dot', async () => {
    mockGetThreads.mockResolvedValueOnce([
      createMockThread({ unread: false }),
      createMockThread({ unread: true, message: { id: 'message-2' } }),
    ]);
    const { result } = renderHook(() => useChatThreads('sd-1', 'user-1'));

    await waitFor(() => {
      expect(result.current.hasUnread).toBe(true);
    });
  });

  it('reloads threads when a reply is added in this app', async () => {
    mockGetThreads.mockResolvedValueOnce([]);
    const { result } = renderHook(() => useChatThreads('sd-1', 'user-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGetThreads.mockResolvedValueOnce([createMockThread({ unread: true })]);
    act(() => {
      onReplyAddedCallback?.('channel-1', 'message-1', 'reply-1', 'sd-1');
    });

    await waitFor(() => {
      expect(result.current.threads).toHaveLength(1);
    });
  });

  it('ignores a reply added in a different SD (gh#131 code review Finding - Performance: unscoped live-update listeners)', async () => {
    mockGetThreads.mockResolvedValueOnce([]);
    const { result } = renderHook(() => useChatThreads('sd-1', 'user-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGetThreads.mockClear();
    act(() => {
      onReplyAddedCallback?.('channel-other', 'message-1', 'reply-1', 'sd-other');
    });

    expect(mockGetThreads).not.toHaveBeenCalled();
  });

  it('reloads threads when this device marks a thread read in another window', async () => {
    mockGetThreads.mockResolvedValueOnce([createMockThread({ unread: true })]);
    const { result } = renderHook(() => useChatThreads('sd-1', 'user-1'));
    await waitFor(() => {
      expect(result.current.hasUnread).toBe(true);
    });

    mockGetThreads.mockResolvedValueOnce([createMockThread({ unread: false })]);
    act(() => {
      onThreadReadStateChangedCallback?.('message-1', 'sd-1');
    });

    await waitFor(() => {
      expect(result.current.hasUnread).toBe(false);
    });
  });

  it('ignores a thread-read-state change in a different SD (gh#131 code review Finding - Performance: unscoped live-update listeners)', async () => {
    mockGetThreads.mockResolvedValueOnce([createMockThread({ unread: true })]);
    const { result } = renderHook(() => useChatThreads('sd-1', 'user-1'));
    await waitFor(() => {
      expect(result.current.hasUnread).toBe(true);
    });

    mockGetThreads.mockClear();
    act(() => {
      onThreadReadStateChangedCallback?.('message-1', 'sd-other');
    });

    expect(mockGetThreads).not.toHaveBeenCalled();
  });

  it('reloads threads when a chatChannel:syncUpdated sync event fires for the active SD', async () => {
    mockGetThreads.mockResolvedValueOnce([]);
    const { result } = renderHook(() => useChatThreads('sd-1', 'user-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGetThreads.mockClear();
    act(() => {
      onSyncUpdatedCallback?.('channel-1', 'sd-1');
    });

    await waitFor(() => {
      expect(mockGetThreads).toHaveBeenCalled();
    });
  });

  it('ignores a chatChannel:syncUpdated sync event for a different SD', async () => {
    const { result } = renderHook(() => useChatThreads('sd-1', 'user-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGetThreads.mockClear();
    act(() => {
      onSyncUpdatedCallback?.('channel-1', 'sd-other');
    });

    expect(mockGetThreads).not.toHaveBeenCalled();
  });

  it('reloads threads when a channel is deleted or purged', async () => {
    const { result } = renderHook(() => useChatThreads('sd-1', 'user-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGetThreads.mockClear();
    act(() => {
      onDeletedCallback?.('channel-1', 'sd-1');
    });
    await waitFor(() => {
      expect(mockGetThreads).toHaveBeenCalled();
    });

    mockGetThreads.mockClear();
    act(() => {
      onPermanentDeletedCallback?.('channel-1');
    });
    await waitFor(() => {
      expect(mockGetThreads).toHaveBeenCalled();
    });
  });

  it('delegates markThreadRead to the electronAPI', async () => {
    const { result } = renderHook(() => useChatThreads('sd-1', 'user-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockMarkThreadRead.mockResolvedValueOnce(undefined);
    await result.current.markThreadRead('message-1');

    expect(mockMarkThreadRead).toHaveBeenCalledWith('message-1');
  });
});
