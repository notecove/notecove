/**
 * useChatChannels Hook Tests
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useChatChannels } from '../useChatChannels';
import type { ChatChannelResponse } from '../../types/electron';

let onCreatedCallback: ((channelId: string, sdId: string) => void) | null = null;
const mockList = jest.fn();
const mockOnCreated = jest.fn().mockImplementation((cb) => {
  onCreatedCallback = cb;
  return () => {
    onCreatedCallback = null;
  };
});
const mockOnPermanentDeleted = jest.fn().mockImplementation(() => () => {
  /* unsubscribe */
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    chatChannel: {
      list: mockList,
      onCreated: mockOnCreated,
      onPermanentDeleted: mockOnPermanentDeleted,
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
    mockList.mockResolvedValue([]);
  });

  it('reloads the channel list when a channel.created event fires for the active SD', async () => {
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

  it('ignores a channel.created event for a different SD', async () => {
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
});
