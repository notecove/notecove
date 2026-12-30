/**
 * useChatThreads Hook
 *
 * Fetches threads (messages with replies) across every channel in the
 * active SD that this profile started or replied to, and subscribes to
 * live updates, for the sidebar's "Threads" nav item (gh#131 Threads nav
 * item). Modeled on useChatChannels.ts.
 */

import { useState, useEffect } from 'react';
import type { ChatThreadSummaryResponse } from '../types/electron';

export function useChatThreads(
  sdId: string | null | undefined,
  profileId: string | null | undefined
) {
  const [threads, setThreads] = useState<ChatThreadSummaryResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!sdId || !profileId) {
      setThreads([]);
      setLoading(false);
      setError(null);
      return;
    }

    let isActive = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await window.electronAPI.chatChannel.getThreads(sdId, profileId);
        if (isActive) {
          setThreads(result);
        }
      } catch (err) {
        console.error('[useChatThreads] Failed to load threads:', err);
        if (isActive) {
          setError(err instanceof Error ? err : new Error('Failed to load threads'));
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
    };

    void load();

    // A reply posted anywhere (this window or another) can create a new
    // thread or bump an existing one to the top/unread.
    const cleanupReplyAdded = window.electronAPI.chatChannel.onReplyAdded(() => {
      if (isActive) void load();
    });
    // Another window marking a thread read must clear its dot here too -
    // read-state is local-only/per-device, not per-window.
    const cleanupThreadReadStateChanged = window.electronAPI.chatChannel.onThreadReadStateChanged(
      () => {
        if (isActive) void load();
      }
    );
    // A channel (and its threads) synced in from another device must
    // refresh this list too.
    const cleanupSyncUpdated = window.electronAPI.chatChannel.onSyncUpdated(
      (_channelId, updatedSdId) => {
        if (isActive && updatedSdId === sdId) void load();
      }
    );
    // A channel being deleted or purged removes its threads from this list.
    const cleanupDeleted = window.electronAPI.chatChannel.onDeleted((_channelId, deletedSdId) => {
      if (isActive && deletedSdId === sdId) void load();
    });
    const cleanupPermanentDeleted = window.electronAPI.chatChannel.onPermanentDeleted(() => {
      if (isActive) void load();
    });

    return () => {
      isActive = false;
      cleanupReplyAdded();
      cleanupThreadReadStateChanged();
      cleanupSyncUpdated();
      cleanupDeleted();
      cleanupPermanentDeleted();
    };
  }, [sdId, profileId]);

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
