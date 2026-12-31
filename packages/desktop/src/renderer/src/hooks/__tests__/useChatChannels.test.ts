/**
 * useChatChannels Hook Tests
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useChatChannels } from '../useChatChannels';
import type { ChatChannelResponse } from '../../types/electron';

let onCreatedCallback: ((channelId: string, sdId: string) => void) | null = null;
let onDeletedCallback: ((channelId: string, sdId: string) => void) | null = null;
let onRestoredCallback: ((channelId: string, sdId: string) => void) | null = null;
let onSyncUpdatedCallback: ((channelId: string, sdId: string) => void) | null = null;
let onUpdatedCallback: ((channelId: string, sdId: string) => void) | null = null;
let onMessageAddedCallback: ((channelId: string, messageId: string, sdId: string) => void) | null =
  null;
let onReadStateChangedCallback: ((channelId: string, sdId: string) => void) | null = null;
const mockList = jest.fn();
const mockListDeleted = jest.fn();
const mockGetUnreadChannelIds = jest.fn();
const mockOnCreated = jest.fn().mockImplementation((cb) => {
  onCreatedCallback = cb;
  return () => {
    onCreatedCallback = null;
  };
});
const mockOnDeleted = jest.fn().mockImplementation((cb) => {
  onDeletedCallback = cb;
  return () => {
    onDeletedCallback = null;
  };
});
const mockOnRestored = jest.fn().mockImplementation((cb) => {
  onRestoredCallback = cb;
  return () => {
    onRestoredCallback = null;
  };
});
const mockOnPermanentDeleted = jest.fn().mockImplementation(() => () => {
  /* unsubscribe */
});
const mockOnSyncUpdated = jest.fn().mockImplementation((cb) => {
  onSyncUpdatedCallback = cb;
  return () => {
    onSyncUpdatedCallback = null;
  };
});
const mockOnUpdated = jest.fn().mockImplementation((cb) => {
  onUpdatedCallback = cb;
  return () => {
    onUpdatedCallback = null;
  };
});
const mockOnMessageAdded = jest.fn().mockImplementation((cb) => {
  onMessageAddedCallback = cb;
  return () => {
    onMessageAddedCallback = null;
  };
});
const mockOnReadStateChanged = jest.fn().mockImplementation((cb) => {
  onReadStateChangedCallback = cb;
  return () => {
    onReadStateChangedCallback = null;
  };
});
const mockCreate = jest.fn();
const mockDelete = jest.fn();
const mockRestore = jest.fn();
const mockPurge = jest.fn();

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    chatChannel: {
      create: mockCreate,
      list: mockList,
      listDeleted: mockListDeleted,
      getUnreadChannelIds: mockGetUnreadChannelIds,
      onCreated: mockOnCreated,
      onDeleted: mockOnDeleted,
      onRestored: mockOnRestored,
      onPermanentDeleted: mockOnPermanentDeleted,
      onSyncUpdated: mockOnSyncUpdated,
      onUpdated: mockOnUpdated,
      onMessageAdded: mockOnMessageAdded,
      onReadStateChanged: mockOnReadStateChanged,
      delete: mockDelete,
      restore: mockRestore,
      purge: mockPurge,
    },
  },
});

function createMockChannel(overrides: Partial<ChatChannelResponse> = {}): ChatChannelResponse {
  return {
    id: 'channel-1',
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

describe('useChatChannels', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onCreatedCallback = null;
    onDeletedCallback = null;
    onRestoredCallback = null;
    onSyncUpdatedCallback = null;
    onUpdatedCallback = null;
    onMessageAddedCallback = null;
    onReadStateChangedCallback = null;
    mockList.mockResolvedValue([]);
    mockListDeleted.mockResolvedValue([]);
    mockGetUnreadChannelIds.mockResolvedValue([]);
  });

  it('reloads the channel list when a chatChannel:created event fires for the active SD', async () => {
    mockList.mockResolvedValueOnce([]);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.channels).toEqual([]);

    mockList.mockResolvedValueOnce([createMockChannel({ id: 'channel-new', name: 'general' })]);

    act(() => {
      onCreatedCallback?.('channel-new', 'sd-1');
    });

    await waitFor(() => {
      expect(result.current.channels).toHaveLength(1);
    });
    expect(result.current.channels[0]?.id).toBe('channel-new');
  });

  it('ignores a chatChannel:created event for a different SD', async () => {
    mockList.mockResolvedValue([]);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockList.mockClear();

    act(() => {
      onCreatedCallback?.('channel-other', 'sd-other');
    });

    expect(mockList).not.toHaveBeenCalled();
  });

  it('loads deleted channels alongside active channels', async () => {
    mockListDeleted.mockResolvedValueOnce([
      createMockChannel({ id: 'channel-deleted', name: 'gone', deleted: true }),
    ]);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.deletedChannels).toHaveLength(1);
    expect(result.current.deletedChannels[0]?.id).toBe('channel-deleted');
  });

  it('reloads both lists when a chatChannel:deleted event fires for the active SD', async () => {
    const { result } = renderHook(() => useChatChannels('sd-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockList.mockClear();
    mockListDeleted.mockClear();

    act(() => {
      onDeletedCallback?.('channel-1', 'sd-1');
    });

    await waitFor(() => {
      expect(mockList).toHaveBeenCalled();
    });
    expect(mockListDeleted).toHaveBeenCalled();
  });

  it('reloads both lists when a chatChannel:restored event fires for the active SD', async () => {
    const { result } = renderHook(() => useChatChannels('sd-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockList.mockClear();
    mockListDeleted.mockClear();

    act(() => {
      onRestoredCallback?.('channel-1', 'sd-1');
    });

    await waitFor(() => {
      expect(mockList).toHaveBeenCalled();
    });
    expect(mockListDeleted).toHaveBeenCalled();
  });

  it('reloads the channel list when a chatChannel:syncUpdated sync event fires for the active SD', async () => {
    mockList.mockResolvedValueOnce([]);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.channels).toEqual([]);

    // Unlike chatChannel:created (fired only by this instance's own IPC
    // handlers), chatChannel:syncUpdated is what actually fires when a channel
    // is reloaded via cross-instance sync - a channel synced in from
    // another device must also refresh the list.
    mockList.mockResolvedValueOnce([createMockChannel({ id: 'channel-synced', name: 'general' })]);

    act(() => {
      onSyncUpdatedCallback?.('channel-synced', 'sd-1');
    });

    await waitFor(() => {
      expect(result.current.channels).toHaveLength(1);
    });
    expect(result.current.channels[0]?.id).toBe('channel-synced');
  });

  it('ignores a chatChannel:syncUpdated sync event for a different SD', async () => {
    mockList.mockResolvedValue([]);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockList.mockClear();

    act(() => {
      onSyncUpdatedCallback?.('channel-other', 'sd-other');
    });

    expect(mockList).not.toHaveBeenCalled();
  });

  it('reloads the channel list when a local chatChannel:updated event fires for the active SD (gh#131 bug fix: renaming a channel must refresh the sidebar list)', async () => {
    mockList.mockResolvedValueOnce([createMockChannel({ id: 'channel-1', name: 'general' })]);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.channels[0]?.name).toBe('general');

    mockList.mockResolvedValueOnce([createMockChannel({ id: 'channel-1', name: 'renamed' })]);

    act(() => {
      onUpdatedCallback?.('channel-1', 'sd-1');
    });

    await waitFor(() => {
      expect(result.current.channels[0]?.name).toBe('renamed');
    });
  });

  it('ignores a local chatChannel:updated event for a different SD', async () => {
    mockList.mockResolvedValue([]);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockList.mockClear();

    act(() => {
      onUpdatedCallback?.('channel-other', 'sd-other');
    });

    expect(mockList).not.toHaveBeenCalled();
  });

  it('loads unread channel ids alongside the channel list (gh#131 unread indicators)', async () => {
    mockGetUnreadChannelIds.mockResolvedValueOnce(['channel-1', 'channel-2']);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(mockGetUnreadChannelIds).toHaveBeenCalledWith('sd-1');
    expect(result.current.unreadChannelIds).toEqual(new Set(['channel-1', 'channel-2']));
  });

  it('refreshes unread channel ids when a chatChannel:messageAdded event fires (gh#131 unread indicators: a message posted in another window into a channel this one is not viewing)', async () => {
    mockGetUnreadChannelIds.mockResolvedValueOnce([]);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.unreadChannelIds).toEqual(new Set());

    mockGetUnreadChannelIds.mockResolvedValueOnce(['channel-1']);
    act(() => {
      onMessageAddedCallback?.('channel-1', 'message-1', 'sd-1');
    });

    await waitFor(() => {
      expect(result.current.unreadChannelIds).toEqual(new Set(['channel-1']));
    });
  });

  it('ignores a chatChannel:messageAdded event for a different SD (gh#131 code review Finding - Performance: unscoped live-update listeners)', async () => {
    mockGetUnreadChannelIds.mockResolvedValueOnce([]);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGetUnreadChannelIds.mockClear();
    act(() => {
      onMessageAddedCallback?.('channel-other', 'message-1', 'sd-other');
    });

    expect(mockGetUnreadChannelIds).not.toHaveBeenCalled();
  });

  it('refreshes unread channel ids when a chatChannel:readStateChanged event fires (gh#131 unread indicators: another window marked a channel read)', async () => {
    mockGetUnreadChannelIds.mockResolvedValueOnce(['channel-1']);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.unreadChannelIds).toEqual(new Set(['channel-1']));
    });

    mockGetUnreadChannelIds.mockResolvedValueOnce([]);
    act(() => {
      onReadStateChangedCallback?.('channel-1', 'sd-1');
    });

    await waitFor(() => {
      expect(result.current.unreadChannelIds).toEqual(new Set());
    });
  });

  it('ignores a chatChannel:readStateChanged event for a different SD (gh#131 code review Finding - Performance: unscoped live-update listeners)', async () => {
    mockGetUnreadChannelIds.mockResolvedValueOnce(['channel-1']);
    const { result } = renderHook(() => useChatChannels('sd-1'));

    await waitFor(() => {
      expect(result.current.unreadChannelIds).toEqual(new Set(['channel-1']));
    });

    mockGetUnreadChannelIds.mockClear();
    act(() => {
      onReadStateChangedCallback?.('channel-other', 'sd-other');
    });

    expect(mockGetUnreadChannelIds).not.toHaveBeenCalled();
  });

  it('delegates createChannel to the electronAPI with the active sdId', async () => {
    const { result } = renderHook(() => useChatChannels('sd-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockCreate.mockResolvedValueOnce({ success: true, channelId: 'channel-new' });

    const response = await result.current.createChannel('project-updates', ['user-1']);

    expect(mockCreate).toHaveBeenCalledWith('sd-1', 'project-updates', ['user-1']);
    expect(response).toEqual({ success: true, channelId: 'channel-new' });
  });

  it('returns a failure result from createChannel without calling the electronAPI when there is no active SD', async () => {
    const { result } = renderHook(() => useChatChannels(null));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    const response = await result.current.createChannel('project-updates');

    expect(mockCreate).not.toHaveBeenCalled();
    expect(response.success).toBe(false);
  });

  it('delegates deleteChannel/restoreChannel/purgeChannel to the electronAPI', async () => {
    const { result } = renderHook(() => useChatChannels('sd-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockDelete.mockResolvedValueOnce({ success: true });
    mockRestore.mockResolvedValueOnce({ success: true });
    mockPurge.mockResolvedValueOnce({ success: true });

    await result.current.deleteChannel('channel-1');
    expect(mockDelete).toHaveBeenCalledWith('channel-1');

    await result.current.restoreChannel('channel-1');
    expect(mockRestore).toHaveBeenCalledWith('channel-1');

    await result.current.purgeChannel('channel-1');
    expect(mockPurge).toHaveBeenCalledWith('channel-1');
  });
});
