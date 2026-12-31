/**
 * useChatChannel Hook Tests (gh#131 bug fix: channel name/description in
 * the header, replacing the per-channel history button's old header space)
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useChatChannel } from '../useChatChannel';
import type { ChatChannelResponse } from '../../types/electron';

let onUpdatedCallback: ((channelId: string, sdId: string) => void) | null = null;
let onSyncUpdatedCallback: ((channelId: string, sdId: string) => void) | null = null;
const mockGet = jest.fn();
const mockUpdate = jest.fn();
const mockOnUpdated = jest.fn().mockImplementation((cb) => {
  onUpdatedCallback = cb;
  return () => {
    onUpdatedCallback = null;
  };
});
const mockOnSyncUpdated = jest.fn().mockImplementation((cb) => {
  onSyncUpdatedCallback = cb;
  return () => {
    onSyncUpdatedCallback = null;
  };
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    chatChannel: {
      get: mockGet,
      update: mockUpdate,
      onUpdated: mockOnUpdated,
      onSyncUpdated: mockOnSyncUpdated,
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

describe('useChatChannel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onUpdatedCallback = null;
    onSyncUpdatedCallback = null;
  });

  it('loads the channel by id', async () => {
    mockGet.mockResolvedValueOnce(createMockChannel());
    const { result } = renderHook(() => useChatChannel('channel-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(mockGet).toHaveBeenCalledWith('channel-1');
    expect(result.current.channel?.name).toBe('general');
  });

  it('returns null and does not call the electronAPI when channelId is nullish', async () => {
    const { result } = renderHook(() => useChatChannel(null));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(mockGet).not.toHaveBeenCalled();
    expect(result.current.channel).toBeNull();
  });

  it('reloads when a local chatChannel:updated event fires for this channel', async () => {
    mockGet.mockResolvedValueOnce(createMockChannel({ name: 'general' }));
    const { result } = renderHook(() => useChatChannel('channel-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGet.mockResolvedValueOnce(createMockChannel({ name: 'renamed' }));
    act(() => {
      onUpdatedCallback?.('channel-1', 'sd-1');
    });

    await waitFor(() => {
      expect(result.current.channel?.name).toBe('renamed');
    });
  });

  it('ignores a chatChannel:updated event for a different channel', async () => {
    mockGet.mockResolvedValue(createMockChannel({ name: 'general' }));
    const { result } = renderHook(() => useChatChannel('channel-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGet.mockClear();
    act(() => {
      onUpdatedCallback?.('channel-other', 'sd-1');
    });
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('reloads when a cross-instance sync update fires for this channel', async () => {
    mockGet.mockResolvedValueOnce(createMockChannel({ name: 'general' }));
    const { result } = renderHook(() => useChatChannel('channel-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockGet.mockResolvedValueOnce(createMockChannel({ name: 'synced-rename' }));
    act(() => {
      onSyncUpdatedCallback?.('channel-1', 'sd-1');
    });

    await waitFor(() => {
      expect(result.current.channel?.name).toBe('synced-rename');
    });
  });

  it('updateChannel delegates to the electronAPI and updates local state on success', async () => {
    mockGet.mockResolvedValueOnce(createMockChannel({ name: 'general' }));
    const { result } = renderHook(() => useChatChannel('channel-1'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    mockUpdate.mockResolvedValueOnce({
      success: true,
      channel: createMockChannel({ name: 'renamed', description: 'a new description' }),
    });

    let response: { success: boolean; error?: string } = { success: false };
    await act(async () => {
      response = await result.current.updateChannel({
        name: 'renamed',
        description: 'a new description',
      });
    });

    expect(mockUpdate).toHaveBeenCalledWith('channel-1', {
      name: 'renamed',
      description: 'a new description',
    });
    expect(response.success).toBe(true);
    await waitFor(() => {
      expect(result.current.channel?.name).toBe('renamed');
    });
    expect(result.current.channel?.description).toBe('a new description');
  });

  it('updateChannel returns a failure result without calling the electronAPI when there is no channel', async () => {
    const { result } = renderHook(() => useChatChannel(null));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    const response = await result.current.updateChannel({ name: 'x' });

    expect(mockUpdate).not.toHaveBeenCalled();
    expect(response.success).toBe(false);
  });
});
