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
  // The "new messages" divider boundary (gh#131 unread indicators): this
  // device's read-state as of the moment the channel was opened, captured
  // before markChannelRead below clears it. Frozen for the life of this
  // channelId - re-marking read as new messages stream in while the channel
  // stays open must not move it, or the divider would vanish under the user.
  const [unreadDividerBoundary, setUnreadDividerBoundary] = useState<number | null>(null);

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

    const markRead = () => {
      if (!channelId) return;
      window.electronAPI.chatChannel.markChannelRead(channelId).catch((err: unknown) => {
        console.error('[useChatMessages] Failed to mark channel read:', err);
      });
    };

    const reload = () => {
      if (!isActive) return;
      void load();
      markRead();
    };

    const openChannel = async () => {
      if (!channelId) {
        setUnreadDividerBoundary(null);
        void load();
        return;
      }
      // Flip loading true synchronously, before the first await below -
      // load() won't get a chance to do this itself until after getReadState
      // resolves, and callers awaiting "loading is false" must not see the
      // pre-fetch initial state as "already done".
      setLoading(true);
      try {
        const state = await window.electronAPI.chatChannel.getReadState(channelId);
        if (isActive) setUnreadDividerBoundary(state.lastReadCreated);
      } catch (err) {
        console.error('[useChatMessages] Failed to get channel read state:', err);
      }
      await load();
      markRead();
    };

    void openChannel();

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
    // Without this, a reaction removed (especially from another window/
    // device) never reloaded an already-open channel (gh#131 follow-up).
    const cleanupReactionRemoved = window.electronAPI.chatChannel.onReactionRemoved(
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
    // chatChannel:syncUpdated - not chatChannel:messageAdded (that's a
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
      cleanupReactionRemoved();
      cleanupEdited();
      cleanupDeleted();
      cleanupSyncUpdated();
    };
  }, [channelId, load]);

  const postMessage = useCallback(
    async (contentJson: string) => {
      if (!channelId || !userProfile || !contentJson) return;
      try {
        const result = await window.electronAPI.chatChannel.postMessage(channelId, {
          authorId: userProfile.profileId,
          authorName: userProfile.username || 'Anonymous',
          authorHandle: userProfile.handle || '@anonymous',
          content: contentJson,
          format: 'prosemirror',
        });
        if (!result.success) {
          throw new Error(result.error ?? 'Failed to post message');
        }
        void load();
      } catch (err) {
        console.error('[useChatMessages] Failed to post message:', err);
        throw err;
      }
    },
    [channelId, userProfile, load]
  );

  const addReply = useCallback(
    async (messageId: string, contentJson: string) => {
      if (!channelId || !userProfile || !contentJson) return;
      try {
        const result = await window.electronAPI.chatChannel.addReply(channelId, messageId, {
          authorId: userProfile.profileId,
          authorName: userProfile.username || 'Anonymous',
          authorHandle: userProfile.handle || '@anonymous',
          content: contentJson,
          format: 'prosemirror',
        });
        if (!result.success) {
          throw new Error(result.error ?? 'Failed to add reply');
        }
        void load();
      } catch (err) {
        console.error('[useChatMessages] Failed to add reply:', err);
        throw err;
      }
    },
    [channelId, userProfile, load]
  );

  const editMessage = useCallback(
    async (messageId: string, contentJson: string) => {
      if (!channelId || !contentJson) return;
      try {
        const result = await window.electronAPI.chatChannel.editMessage(channelId, messageId, {
          content: contentJson,
          format: 'prosemirror',
        });
        if (!result.success) {
          throw new Error(result.error ?? 'Failed to edit message');
        }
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
        const result = await window.electronAPI.chatChannel.deleteMessage(channelId, messageId);
        if (!result.success) {
          throw new Error(result.error ?? 'Failed to delete message');
        }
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
        const result = await window.electronAPI.chatChannel.refreshPendingLink(
          channelId,
          messageId,
          link
        );
        if (!result.success) {
          throw new Error(result.error ?? 'Failed to refresh pending link');
        }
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
    unreadDividerBoundary,
    reload: load,
    postMessage,
    addReply,
    editMessage,
    deleteMessage,
    refreshPendingLink,
  };
}
