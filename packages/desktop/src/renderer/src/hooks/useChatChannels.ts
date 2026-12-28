/**
 * useChatChannels Hook
 *
 * Fetches chat channels for the current SD and subscribes to live updates
 * (gh#131 Phase 4). Modeled on useSmartFolders.ts.
 */

import { useState, useEffect } from 'react';
import type { ChatChannelResponse } from '../types/electron';

export function useChatChannels(sdId: string | null | undefined) {
  const [channels, setChannels] = useState<ChatChannelResponse[]>([]);
  const [deletedChannels, setDeletedChannels] = useState<ChatChannelResponse[]>([]);
  const [unreadChannelIds, setUnreadChannelIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!sdId) {
      setChannels([]);
      setDeletedChannels([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [active, deleted, unread] = await Promise.all([
          window.electronAPI.chatChannel.list(sdId),
          window.electronAPI.chatChannel.listDeleted(sdId),
          window.electronAPI.chatChannel.getUnreadChannelIds(sdId),
        ]);
        if (isActive) {
          setChannels([...active].sort((a, b) => a.name.localeCompare(b.name)));
          setDeletedChannels([...deleted].sort((a, b) => a.name.localeCompare(b.name)));
          setUnreadChannelIds(new Set(unread));
        }
      } catch (err) {
        console.error('[useChatChannels] Failed to load chat channels:', err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load chat channels'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void load();

    const cleanupCreated = window.electronAPI.chatChannel.onCreated((_channelId, createdSdId) => {
      if (isActive && createdSdId === sdId) void load();
    });
    const cleanupDeleted = window.electronAPI.chatChannel.onDeleted((_channelId, deletedSdId) => {
      if (isActive && deletedSdId === sdId) void load();
    });
    const cleanupRestored = window.electronAPI.chatChannel.onRestored(
      (_channelId, restoredSdId) => {
        if (isActive && restoredSdId === sdId) void load();
      }
    );
    const cleanupPermanentDeleted = window.electronAPI.chatChannel.onPermanentDeleted(() => {
      if (isActive) void load();
    });
    // A channel created or changed on another device only ever reaches here
    // through ActivitySync's cross-instance reload, which broadcasts
    // chatChannel.updated - not channel.created/deleted/restored (those are
    // local-IPC-only signals). Without this, a channel synced in from
    // another instance never appears in the list until a manual reload.
    const cleanupSyncUpdated = window.electronAPI.chatChannel.onSyncUpdated(
      (_channelId, updatedSdId) => {
        if (isActive && updatedSdId === sdId) void load();
      }
    );
    // A rename/description edit through this instance's own chatChannel:update
    // handler broadcasts channel.updated (not chatChannel.updated, which is
    // sync-only) — without this, renaming a channel wouldn't refresh its
    // name in this list until something else happened to trigger a reload.
    const cleanupUpdated = window.electronAPI.chatChannel.onUpdated((_channelId, updatedSdId) => {
      if (isActive && updatedSdId === sdId) void load();
    });
    // A message posted from another window of this app, into a channel this
    // one isn't currently viewing, must still light up that channel's
    // unread dot here (gh#131 unread indicators).
    const cleanupMessageAdded = window.electronAPI.chatChannel.onMessageAdded(() => {
      if (isActive) void load();
    });
    // Another window marking a channel read (e.g. by opening it) must clear
    // that channel's dot here too - read-state is local-only/per-device,
    // not per-window (gh#131 unread indicators).
    const cleanupReadStateChanged = window.electronAPI.chatChannel.onReadStateChanged(() => {
      if (isActive) void load();
    });

    return () => {
      isActive = false;
      cleanupCreated();
      cleanupDeleted();
      cleanupRestored();
      cleanupPermanentDeleted();
      cleanupSyncUpdated();
      cleanupUpdated();
      cleanupMessageAdded();
      cleanupReadStateChanged();
    };
  }, [sdId]);

  const createChannel = (name: string, participants?: string[]) => {
    if (!sdId) {
      return Promise.resolve({ success: false, error: 'No active storage directory' });
    }
    return window.electronAPI.chatChannel.create(sdId, name, participants);
  };
  const deleteChannel = (channelId: string) => window.electronAPI.chatChannel.delete(channelId);
  const restoreChannel = (channelId: string) => window.electronAPI.chatChannel.restore(channelId);
  const purgeChannel = (channelId: string) => window.electronAPI.chatChannel.purge(channelId);

  return {
    channels,
    deletedChannels,
    unreadChannelIds,
    loading,
    error,
    createChannel,
    deleteChannel,
    restoreChannel,
    purgeChannel,
  };
}
