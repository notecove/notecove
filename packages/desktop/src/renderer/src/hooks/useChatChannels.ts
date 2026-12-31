/**
 * useChatChannels Hook
 *
 * Fetches chat channels for the current SD and subscribes to live updates
 * (gh#131 Phase 4). Modeled on useSmartFolders.ts. Built on useLiveResource
 * (gh#131 code review Finding #10).
 */

import type { ChatChannelResponse } from '../types/electron';
import { useLiveResource } from './useLiveResource';

interface ChatChannelsData {
  channels: ChatChannelResponse[];
  deletedChannels: ChatChannelResponse[];
  unreadChannelIds: Set<string>;
}

const EMPTY_CHAT_CHANNELS_DATA: ChatChannelsData = {
  channels: [],
  deletedChannels: [],
  unreadChannelIds: new Set(),
};

export function useChatChannels(sdId: string | null | undefined) {
  const { data, loading, error } = useLiveResource<ChatChannelsData>(
    EMPTY_CHAT_CHANNELS_DATA,
    !!sdId,
    async () => {
      const [active, deleted, unread] = await Promise.all([
        window.electronAPI.chatChannel.list(sdId!),
        window.electronAPI.chatChannel.listDeleted(sdId!),
        window.electronAPI.chatChannel.getUnreadChannelIds(sdId!),
      ]);
      return {
        channels: [...active].sort((a, b) => a.name.localeCompare(b.name)),
        deletedChannels: [...deleted].sort((a, b) => a.name.localeCompare(b.name)),
        unreadChannelIds: new Set(unread),
      };
    },
    (reload) => {
      const cleanupCreated = window.electronAPI.chatChannel.onCreated((_channelId, createdSdId) => {
        if (createdSdId === sdId) reload();
      });
      const cleanupDeleted = window.electronAPI.chatChannel.onDeleted((_channelId, deletedSdId) => {
        if (deletedSdId === sdId) reload();
      });
      const cleanupRestored = window.electronAPI.chatChannel.onRestored(
        (_channelId, restoredSdId) => {
          if (restoredSdId === sdId) reload();
        }
      );
      const cleanupPermanentDeleted = window.electronAPI.chatChannel.onPermanentDeleted(() => {
        reload();
      });
      // A channel created or changed on another device only ever reaches here
      // through ActivitySync's cross-instance reload, which broadcasts
      // chatChannel:syncUpdated - not chatChannel:created/deleted/restored
      // (those are local-IPC-only signals). Without this, a channel synced in
      // from another instance never appears in the list until a manual reload.
      const cleanupSyncUpdated = window.electronAPI.chatChannel.onSyncUpdated(
        (_channelId, updatedSdId) => {
          if (updatedSdId === sdId) reload();
        }
      );
      // A rename/description edit through this instance's own chatChannel:update
      // handler broadcasts chatChannel:updated (not chatChannel:syncUpdated,
      // which is sync-only) — without this, renaming a channel wouldn't
      // refresh its name in this list until something else happened to
      // trigger a reload.
      const cleanupUpdated = window.electronAPI.chatChannel.onUpdated((_channelId, updatedSdId) => {
        if (updatedSdId === sdId) reload();
      });
      // A message posted from another window of this app, into a channel this
      // one isn't currently viewing, must still light up that channel's
      // unread dot here (gh#131 unread indicators). Scoped to this SD (gh#131
      // code review Finding - Performance: unscoped live-update listeners
      // triggered a full reload-and-requery storm on any chat event anywhere,
      // including other SDs this list doesn't show).
      const cleanupMessageAdded = window.electronAPI.chatChannel.onMessageAdded(
        (_channelId, _messageId, messageSdId) => {
          if (messageSdId === sdId) reload();
        }
      );
      // Another window marking a channel read (e.g. by opening it) must clear
      // that channel's dot here too - read-state is local-only/per-device,
      // not per-window (gh#131 unread indicators). Scoped to this SD, same
      // reason as onMessageAdded above.
      const cleanupReadStateChanged = window.electronAPI.chatChannel.onReadStateChanged(
        (_channelId, readStateSdId) => {
          if (readStateSdId === sdId) reload();
        }
      );

      return [
        cleanupCreated,
        cleanupDeleted,
        cleanupRestored,
        cleanupPermanentDeleted,
        cleanupSyncUpdated,
        cleanupUpdated,
        cleanupMessageAdded,
        cleanupReadStateChanged,
      ];
    },
    [sdId]
  );

  const { channels, deletedChannels, unreadChannelIds } = data;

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
