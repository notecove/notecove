/**
 * useChatChannel Hook
 *
 * Fetches a single chat channel's metadata (name, description, etc.) and
 * subscribes to live updates, exposing an updateChannel mutation (gh#131
 * bug fix: channel name/description belong in the channel view's header,
 * replacing the per-channel history button's old header space). Modeled on
 * useChatMessages.ts's channel-scoped load/reload pattern. Built on
 * useLiveResource (gh#131 code review Finding #10).
 */

import { useCallback } from 'react';
import type { ChatChannelResponse } from '../types/electron';
import { useLiveResource } from './useLiveResource';

export function useChatChannel(channelId: string | null | undefined) {
  const {
    data: channel,
    setData: setChannel,
    loading,
    error,
    reload: load,
  } = useLiveResource<ChatChannelResponse | null>(
    null,
    !!channelId,
    () => window.electronAPI.chatChannel.get(channelId!),
    (reload) => {
      const cleanupUpdated = window.electronAPI.chatChannel.onUpdated((changedChannelId) => {
        if (changedChannelId === channelId) reload();
      });
      // A channel renamed/edited on another device only reaches here through
      // ActivitySync's cross-instance reload, which broadcasts
      // chatChannel:syncUpdated - not chatChannel:updated (that's a
      // local-IPC-only signal from this instance's own update handler).
      const cleanupSyncUpdated = window.electronAPI.chatChannel.onSyncUpdated(
        (changedChannelId) => {
          if (changedChannelId === channelId) reload();
        }
      );

      return [cleanupUpdated, cleanupSyncUpdated];
    },
    [channelId]
  );

  const updateChannel = useCallback(
    async (updates: { name?: string; description?: string | null }) => {
      if (!channelId) {
        return { success: false, error: 'No channel selected' };
      }
      try {
        const result = await window.electronAPI.chatChannel.update(channelId, updates);
        if (result.success && result.channel) {
          setChannel(result.channel);
        }
        return result;
      } catch (err) {
        console.error('[useChatChannel] Failed to update channel:', err);
        throw err;
      }
    },
    [channelId, setChannel]
  );

  return {
    channel,
    loading,
    error,
    updateChannel,
    reload: load,
  };
}
