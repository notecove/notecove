/**
 * useChatChannel Hook
 *
 * Fetches a single chat channel's metadata (name, description, etc.) and
 * subscribes to live updates, exposing an updateChannel mutation (gh#131
 * bug fix: channel name/description belong in the channel view's header,
 * replacing the per-channel history button's old header space). Modeled on
 * useChatMessages.ts's channel-scoped load/reload pattern.
 */

import { useState, useEffect, useCallback } from 'react';
import type { ChatChannelResponse } from '../types/electron';

export function useChatChannel(channelId: string | null | undefined) {
  const [channel, setChannel] = useState<ChatChannelResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    if (!channelId) {
      setChannel(null);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await window.electronAPI.chatChannel.get(channelId);
      setChannel(data);
    } catch (err) {
      console.error('[useChatChannel] Failed to load channel:', err);
      setError(err instanceof Error ? err : new Error('Failed to load channel'));
    } finally {
      setLoading(false);
    }
  }, [channelId]);

  useEffect(() => {
    let isActive = true;

    const reload = (): void => {
      if (isActive) void load();
    };

    void load();

    const cleanupUpdated = window.electronAPI.chatChannel.onUpdated((changedChannelId) => {
      if (changedChannelId === channelId) reload();
    });
    // A channel renamed/edited on another device only reaches here through
    // ActivitySync's cross-instance reload, which broadcasts
    // chatChannel.updated - not channel.updated (that's a local-IPC-only
    // signal from this instance's own update handler).
    const cleanupSyncUpdated = window.electronAPI.chatChannel.onSyncUpdated((changedChannelId) => {
      if (changedChannelId === channelId) reload();
    });

    return () => {
      isActive = false;
      cleanupUpdated();
      cleanupSyncUpdated();
    };
  }, [channelId, load]);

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
    [channelId]
  );

  return {
    channel,
    loading,
    error,
    updateChannel,
    reload: load,
  };
}
