/**
 * useChatMessages Hook
 *
 * Fetches message history for a chat channel and subscribes to live updates,
 * and exposes post/edit/delete mutations (gh#131 Phase 4). Modeled on
 * useTaskComments.ts (mutations + current-user profile) and
 * useChatChannels.ts (channel-scoped live refresh).
 */

import { useState, useEffect, useCallback } from 'react';
import type { ChatMessageResponse, ChatMessagePendingLink } from '../types/electron';

interface UserProfile {
  profileId: string;
  username: string;
  handle: string;
}

export function useChatMessages(channelId: string | null | undefined) {
  const [messages, setMessages] = useState<ChatMessageResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  useEffect(() => {
    window.electronAPI.user
      .getCurrentProfile()
      .then((profile) => {
        setUserProfile(profile);
      })
      .catch((err: unknown) => {
        console.error('[useChatMessages] Failed to get user profile:', err);
        setUserProfile({ profileId: 'unknown', username: 'Anonymous', handle: '@anonymous' });
      });

    return window.electronAPI.user.onProfileChanged((profile) => {
      setUserProfile(profile);
    });
  }, []);

  const load = useCallback(async () => {
    if (!channelId) {
      setMessages([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { messages: data } = await window.electronAPI.chatChannel.getMessages(channelId);
      setMessages(data);
    } catch (err) {
      console.error('[useChatMessages] Failed to load messages:', err);
      setError(err instanceof Error ? err : new Error('Failed to load messages'));
    } finally {
      setLoading(false);
    }
  }, [channelId]);

  useEffect(() => {
    let isActive = true;

    const reload = () => {
      if (isActive) void load();
    };

    void load();

    const cleanupAdded = window.electronAPI.chatChannel.onMessageAdded((changedChannelId) => {
      if (changedChannelId === channelId) reload();
    });
    const cleanupReplyAdded = window.electronAPI.chatChannel.onReplyAdded((changedChannelId) => {
      if (changedChannelId === channelId) reload();
    });
    const cleanupReactionAdded = window.electronAPI.chatChannel.onReactionAdded(
      (changedChannelId) => {
        if (changedChannelId === channelId) reload();
      }
    );
    const cleanupEdited = window.electronAPI.chatChannel.onMessageEdited((changedChannelId) => {
      if (changedChannelId === channelId) reload();
    });
    const cleanupDeleted = window.electronAPI.chatChannel.onMessageDeleted((changedChannelId) => {
      if (changedChannelId === channelId) reload();
    });
    // A message posted on another device only ever reaches here through
    // ActivitySync's cross-instance reload, which broadcasts
    // chatChannel.updated - not chatChannel:messageAdded (that's a
    // local-IPC-only signal from this instance's own postMessage handler).
    // Without this, a message synced in from another instance never
    // appears in an already-open channel until it's reopened.
    const cleanupSyncUpdated = window.electronAPI.chatChannel.onSyncUpdated((changedChannelId) => {
      if (changedChannelId === channelId) reload();
    });

    return () => {
      isActive = false;
      cleanupAdded();
      cleanupReplyAdded();
      cleanupReactionAdded();
      cleanupEdited();
      cleanupDeleted();
      cleanupSyncUpdated();
    };
  }, [channelId, load]);

  const postMessage = useCallback(
    async (contentJson: string) => {
      if (!channelId || !userProfile || !contentJson) return;
      try {
        await window.electronAPI.chatChannel.postMessage(channelId, {
          authorId: userProfile.profileId,
          authorName: userProfile.username || 'Anonymous',
          authorHandle: userProfile.handle || '@anonymous',
          content: contentJson,
          format: 'prosemirror',
        });
        void load();
      } catch (err) {
        console.error('[useChatMessages] Failed to post message:', err);
        throw err;
      }
    },
    [channelId, userProfile, load]
  );

  const editMessage = useCallback(
    async (messageId: string, contentJson: string) => {
      if (!channelId || !contentJson) return;
      try {
        await window.electronAPI.chatChannel.editMessage(channelId, messageId, {
          content: contentJson,
          format: 'prosemirror',
        });
        void load();
      } catch (err) {
        console.error('[useChatMessages] Failed to edit message:', err);
        throw err;
      }
    },
    [channelId, load]
  );

  const deleteMessage = useCallback(
    async (messageId: string) => {
      if (!channelId) return;
      try {
        await window.electronAPI.chatChannel.deleteMessage(channelId, messageId);
        void load();
      } catch (err) {
        console.error('[useChatMessages] Failed to delete message:', err);
        throw err;
      }
    },
    [channelId, load]
  );

  const refreshPendingLink = useCallback(
    async (messageId: string, link: Pick<ChatMessagePendingLink, 'itemType' | 'itemId'>) => {
      if (!channelId) return;
      try {
        await window.electronAPI.chatChannel.refreshPendingLink(channelId, messageId, link);
        void load();
      } catch (err) {
        console.error('[useChatMessages] Failed to refresh pending link:', err);
        throw err;
      }
    },
    [channelId, load]
  );

  return {
    messages,
    loading,
    error,
    userProfile,
    reload: load,
    postMessage,
    editMessage,
    deleteMessage,
    refreshPendingLink,
  };
}
