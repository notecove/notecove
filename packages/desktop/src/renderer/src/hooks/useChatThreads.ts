/**
 * useChatThreads Hook
 *
 * Fetches threads (messages with replies) across every channel in the
 * active SD that this profile started or replied to, and subscribes to
 * live updates, for the sidebar's "Threads" nav item (gh#131 Threads nav
 * item). Modeled on useChatChannels.ts. Built on useLiveResource (gh#131
 * code review Finding #10).
 */

import type { ChatThreadSummaryResponse } from '../types/electron';
import { useLiveResource } from './useLiveResource';

export function useChatThreads(
  sdId: string | null | undefined,
  profileId: string | null | undefined
) {
  const {
    data: threads,
    loading,
    error,
  } = useLiveResource<ChatThreadSummaryResponse[]>(
    [],
    !!sdId && !!profileId,
    () => window.electronAPI.chatChannel.getThreads(sdId!, profileId!),
    (reload) => {
      // A reply posted anywhere (this window or another) can create a new
      // thread or bump an existing one to the top/unread. Scoped to this SD
      // (gh#131 code review Finding - Performance: unscoped live-update
      // listeners triggered a full reload-and-requery storm on any chat
      // event anywhere, including other SDs this list doesn't show).
      const cleanupReplyAdded = window.electronAPI.chatChannel.onReplyAdded(
        (_channelId, _messageId, _replyId, replySdId) => {
          if (replySdId === sdId) reload();
        }
      );
      // Another window marking a thread read must clear its dot here too -
      // read-state is local-only/per-device, not per-window. Scoped to this
      // SD, same reason as onReplyAdded above.
      const cleanupThreadReadStateChanged = window.electronAPI.chatChannel.onThreadReadStateChanged(
        (_messageId, threadSdId) => {
          if (threadSdId === sdId) reload();
        }
      );
      // A channel (and its threads) synced in from another device must
      // refresh this list too.
      const cleanupSyncUpdated = window.electronAPI.chatChannel.onSyncUpdated(
        (_channelId, updatedSdId) => {
          if (updatedSdId === sdId) reload();
        }
      );
      // A channel being deleted or purged removes its threads from this list.
      const cleanupDeleted = window.electronAPI.chatChannel.onDeleted((_channelId, deletedSdId) => {
        if (deletedSdId === sdId) reload();
      });
      const cleanupPermanentDeleted = window.electronAPI.chatChannel.onPermanentDeleted(() => {
        reload();
      });

      return [
        cleanupReplyAdded,
        cleanupThreadReadStateChanged,
        cleanupSyncUpdated,
        cleanupDeleted,
        cleanupPermanentDeleted,
      ];
    },
    [sdId, profileId]
  );

  const markThreadRead = (messageId: string) =>
    window.electronAPI.chatChannel.markThreadRead(messageId);

  return {
    threads,
    hasUnread: threads.some((t) => t.unread),
    loading,
    error,
    markThreadRead,
  };
}
