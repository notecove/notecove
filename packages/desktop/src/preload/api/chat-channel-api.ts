/**
 * Chat Channel API
 *
 * Renderer-facing wrapper for the chatChannel:* IPC handlers (gh#131 Phase 4):
 * channel list/get, message history, posting, replying and reacting.
 */

import { ipcRenderer } from 'electron';
import type { EntityId } from '@notecove/shared';
import type { ActivitySession, DiffResult } from '@notecove/shared/history';
import type { RevisionTag } from '@shared/crdt';

export interface ChatChannelResponse {
  id: EntityId;
  sdId: string;
  name: string;
  participants: string[];
  pinnedLinkId: string | null;
  description: string | null;
  deleted: boolean;
  created: number;
  modified: number;
}

export interface ChatChannelReadState {
  lastReadCreated: number;
  lastReadMessageId: string | null;
}

export interface ChatMessageReplyResponse {
  id: EntityId;
  messageId: EntityId;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  contentJson: string | null;
  created: number;
  modified: number;
}

export interface ChatMessageReactionResponse {
  id: EntityId;
  targetType: 'message' | 'reply';
  targetId: EntityId;
  emoji: string;
  authorId: string;
  authorName: string;
  created: number;
}

export interface ChatMessagePendingLink {
  itemType: 'note' | 'task' | 'folder';
  itemId: EntityId;
  title: string | null;
}

export interface ChatMessageResponse {
  id: EntityId;
  channelId: EntityId;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  contentJson: string | null;
  created: number;
  modified: number;
  editedAt?: number;
  deleted: boolean;
  deletedAt: number | null;
  delivered: boolean;
  pending: ChatMessagePendingLink[];
  replies: ChatMessageReplyResponse[];
  reactions: ChatMessageReactionResponse[];
}

export interface ChatAuthorInput {
  authorId: string;
  authorName: string;
  authorHandle: string;
}

export interface ChatThreadSummaryResponse {
  channelId: EntityId;
  channelName: string;
  message: ChatMessageResponse;
  unread: boolean;
  latestActivityCreated: number;
}

export const chatChannelApi = {
  /**
   * Create a new chat channel in a sync directory
   * @param sdId Sync directory ID
   * @param name Channel name
   * @param participants Optional initial participant list
   */
  create: (
    sdId: string,
    name: string,
    participants?: string[]
  ): Promise<{
    success: boolean;
    channelId?: string;
    channel?: ChatChannelResponse;
    error?: string;
  }> =>
    ipcRenderer.invoke('chatChannel:create', sdId, name, participants) as Promise<{
      success: boolean;
      channelId?: string;
      channel?: ChatChannelResponse;
      error?: string;
    }>,

  /**
   * List all chat channels for a sync directory
   * @param sdId Sync directory ID
   */
  list: (sdId: string): Promise<ChatChannelResponse[]> =>
    ipcRenderer.invoke('chatChannel:list', sdId) as Promise<ChatChannelResponse[]>,

  /**
   * List soft-deleted (not yet purged) chat channels for a sync directory
   * @param sdId Sync directory ID
   */
  listDeleted: (sdId: string): Promise<ChatChannelResponse[]> =>
    ipcRenderer.invoke('chatChannel:listDeleted', sdId) as Promise<ChatChannelResponse[]>,

  /**
   * Get a single chat channel's metadata
   * @param channelId Channel ID
   * @returns The channel, or null if it doesn't exist
   */
  get: (channelId: EntityId): Promise<ChatChannelResponse | null> =>
    ipcRenderer.invoke('chatChannel:get', channelId) as Promise<ChatChannelResponse | null>,

  /**
   * Get this device's local read-state for a channel (gh#131 unread
   * indicators) - the last message it's been read up to. Call this before
   * markChannelRead when opening a channel, to capture the "new messages"
   * divider boundary; once marked read, the boundary is gone.
   */
  getReadState: (channelId: EntityId): Promise<ChatChannelReadState> =>
    ipcRenderer.invoke('chatChannel:getReadState', channelId) as Promise<ChatChannelReadState>,

  /**
   * Mark a channel read up to its current latest message on this device
   * (gh#131 unread indicators).
   */
  markChannelRead: (channelId: EntityId): Promise<void> =>
    ipcRenderer.invoke('chatChannel:markChannelRead', channelId) as Promise<void>,

  /**
   * Which channels in this SD have unread messages on this device (gh#131
   * unread indicators), for the channel list's unread dot.
   */
  getUnreadChannelIds: (sdId: string): Promise<EntityId[]> =>
    ipcRenderer.invoke('chatChannel:getUnreadChannelIds', sdId) as Promise<EntityId[]>,

  /**
   * Threads (messages with replies) across every channel in this SD that
   * this profile started or replied to (gh#131 Threads nav item), for the
   * sidebar's "Threads" list - unread threads first, each group
   * newest-activity-first.
   */
  getThreads: (sdId: string, profileId: string): Promise<ChatThreadSummaryResponse[]> =>
    ipcRenderer.invoke('chatChannel:getThreads', sdId, profileId) as Promise<
      ChatThreadSummaryResponse[]
    >,

  /**
   * Mark a thread read up to its current latest reply on this device
   * (gh#131 Threads nav item).
   */
  markThreadRead: (messageId: EntityId): Promise<void> =>
    ipcRenderer.invoke('chatChannel:markThreadRead', messageId) as Promise<void>,

  /**
   * Get a page of message history for a channel, oldest-first
   * @param channelId Channel ID
   * @param options Optional keyset cursor (`since`, from a prior page's `nextCursor`) and page `limit`
   */
  getMessages: (
    channelId: EntityId,
    options?: { since?: string; limit?: number }
  ): Promise<{ messages: ChatMessageResponse[]; nextCursor: string | null }> =>
    ipcRenderer.invoke('chatChannel:getMessages', channelId, options) as Promise<{
      messages: ChatMessageResponse[];
      nextCursor: string | null;
    }>,

  /**
   * Post a new message to a channel
   * @param channelId Channel ID
   * @param input Author identity, content, and optional format ("markdown" or "prosemirror"; defaults to markdown)
   */
  postMessage: (
    channelId: EntityId,
    input: ChatAuthorInput & { content: string; format?: string }
  ): Promise<{
    success: boolean;
    messageId?: string;
    message?: ChatMessageResponse;
    error?: string;
  }> =>
    ipcRenderer.invoke('chatChannel:postMessage', channelId, input) as Promise<{
      success: boolean;
      messageId?: string;
      message?: ChatMessageResponse;
      error?: string;
    }>,

  /**
   * Add a reply to a message
   * @param channelId Channel ID
   * @param messageId Message ID being replied to
   * @param input Author identity, content, and optional format
   */
  addReply: (
    channelId: EntityId,
    messageId: EntityId,
    input: ChatAuthorInput & { content: string; format?: string }
  ): Promise<{
    success: boolean;
    replyId?: string;
    reply?: ChatMessageReplyResponse;
    error?: string;
  }> =>
    ipcRenderer.invoke('chatChannel:addReply', channelId, messageId, input) as Promise<{
      success: boolean;
      replyId?: string;
      reply?: ChatMessageReplyResponse;
      error?: string;
    }>,

  /**
   * Add a reaction to a message, or (with targetType: 'reply') to one of its replies
   * @param channelId Channel ID
   * @param messageId Message ID owning the reaction (and, for a reply reaction, the parent of targetId)
   * @param input Emoji, author identity (authorHandle not needed for reactions), and optional
   *   targetType/targetId (defaults to targeting the message itself)
   */
  addReaction: (
    channelId: EntityId,
    messageId: EntityId,
    input: Pick<ChatAuthorInput, 'authorId' | 'authorName'> & {
      emoji: string;
      targetType?: 'message' | 'reply';
      targetId?: string;
    }
  ): Promise<{
    success: boolean;
    reactionId?: string;
    reaction?: ChatMessageReactionResponse;
    error?: string;
  }> =>
    ipcRenderer.invoke('chatChannel:addReaction', channelId, messageId, input) as Promise<{
      success: boolean;
      reactionId?: string;
      reaction?: ChatMessageReactionResponse;
      error?: string;
    }>,

  /**
   * Remove a reaction from a message
   * @param channelId Channel ID
   * @param messageId Message ID the reaction belongs to
   * @param reactionId Reaction ID to remove
   */
  removeReaction: (
    channelId: EntityId,
    messageId: EntityId,
    reactionId: string
  ): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('chatChannel:removeReaction', channelId, messageId, reactionId) as Promise<{
      success: boolean;
      error?: string;
    }>,

  /**
   * Edit an existing message's content in-place
   * @param channelId Channel ID
   * @param messageId Message ID being edited
   * @param input New content and optional format ("markdown" or "prosemirror"; defaults to markdown)
   */
  editMessage: (
    channelId: EntityId,
    messageId: EntityId,
    input: { content: string; format?: string }
  ): Promise<{
    success: boolean;
    message?: ChatMessageResponse;
    error?: string;
  }> =>
    ipcRenderer.invoke('chatChannel:editMessage', channelId, messageId, input) as Promise<{
      success: boolean;
      message?: ChatMessageResponse;
      error?: string;
    }>,

  /**
   * Soft-delete a message, replacing its content with a tombstone
   * @param channelId Channel ID
   * @param messageId Message ID being deleted
   */
  deleteMessage: (
    channelId: EntityId,
    messageId: EntityId
  ): Promise<{
    success: boolean;
    message?: ChatMessageResponse;
    error?: string;
  }> =>
    ipcRenderer.invoke('chatChannel:deleteMessage', channelId, messageId) as Promise<{
      success: boolean;
      message?: ChatMessageResponse;
      error?: string;
    }>,

  /**
   * Force a fresh delivery check for one of a message's pending embedded
   * links (the "catching up" indicator's refresh action)
   * @param channelId Channel ID
   * @param messageId Message containing the pending link
   * @param link The pending link to refresh
   */
  refreshPendingLink: (
    channelId: EntityId,
    messageId: EntityId,
    link: { itemType: 'note' | 'task' | 'folder'; itemId: EntityId }
  ): Promise<{
    success: boolean;
    message?: ChatMessageResponse;
    error?: string;
  }> =>
    ipcRenderer.invoke('chatChannel:refreshPendingLink', channelId, messageId, link) as Promise<{
      success: boolean;
      message?: ChatMessageResponse;
      error?: string;
    }>,

  /**
   * Update a channel's name and/or description
   * @param channelId Channel ID
   * @param updates Fields to update
   */
  update: (
    channelId: EntityId,
    updates: { name?: string; description?: string | null }
  ): Promise<{ success: boolean; channel?: ChatChannelResponse; error?: string }> =>
    ipcRenderer.invoke('chatChannel:update', channelId, updates) as Promise<{
      success: boolean;
      channel?: ChatChannelResponse;
      error?: string;
    }>,

  /**
   * Soft-delete an active channel, moving it to Recently Deleted
   * @param channelId Channel ID
   */
  delete: (
    channelId: EntityId
  ): Promise<{ success: boolean; channel?: ChatChannelResponse; error?: string }> =>
    ipcRenderer.invoke('chatChannel:delete', channelId) as Promise<{
      success: boolean;
      channel?: ChatChannelResponse;
      error?: string;
    }>,

  /**
   * Restore a soft-deleted channel back to the active channel list
   * @param channelId Channel ID
   */
  restore: (
    channelId: EntityId
  ): Promise<{ success: boolean; channel?: ChatChannelResponse; error?: string }> =>
    ipcRenderer.invoke('chatChannel:restore', channelId) as Promise<{
      success: boolean;
      channel?: ChatChannelResponse;
      error?: string;
    }>,

  /**
   * Permanently delete an already-soft-deleted channel
   * @param channelId Channel ID
   */
  purge: (channelId: EntityId): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('chatChannel:purge', channelId) as Promise<{
      success: boolean;
      error?: string;
    }>,

  // Event listeners for chat-channel updates broadcast from the main process
  onCreated: (callback: (channelId: EntityId, sdId: string) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { channelId: EntityId; sdId: string }
    ): void => {
      callback(data.channelId, data.sdId);
    };
    ipcRenderer.on('chatChannel:created', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:created', listener);
    };
  },
  onDeleted: (callback: (channelId: EntityId, sdId: string) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { channelId: EntityId; sdId: string }
    ): void => {
      callback(data.channelId, data.sdId);
    };
    ipcRenderer.on('chatChannel:deleted', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:deleted', listener);
    };
  },
  onRestored: (callback: (channelId: EntityId, sdId: string) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { channelId: EntityId; sdId: string }
    ): void => {
      callback(data.channelId, data.sdId);
    };
    ipcRenderer.on('chatChannel:restored', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:restored', listener);
    };
  },
  onUpdated: (callback: (channelId: EntityId, sdId: string) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { channelId: EntityId; sdId: string }
    ): void => {
      callback(data.channelId, data.sdId);
    };
    ipcRenderer.on('chatChannel:updated', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:updated', listener);
    };
  },
  onMessageAdded: (
    callback: (channelId: EntityId, messageId: string, sdId: string) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      channelId: EntityId,
      messageId: string,
      sdId: string
    ): void => {
      callback(channelId, messageId, sdId);
    };
    ipcRenderer.on('chatChannel:messageAdded', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:messageAdded', listener);
    };
  },
  /**
   * Fires when this device's read-state for a channel changes (gh#131
   * unread indicators) - i.e. another window of this same running app
   * marked it read. Local-only, not cross-device.
   */
  onReadStateChanged: (callback: (channelId: EntityId, sdId: string) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      channelId: EntityId,
      sdId: string
    ): void => {
      callback(channelId, sdId);
    };
    ipcRenderer.on('chatChannel:readStateChanged', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:readStateChanged', listener);
    };
  },
  /**
   * Fires when this device's read-state for a thread changes (gh#131
   * Threads nav item) - i.e. another window of this same running app
   * marked it read. Local-only, not cross-device.
   */
  onThreadReadStateChanged: (
    callback: (messageId: EntityId, sdId: string | null) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      messageId: EntityId,
      sdId: string | null
    ): void => {
      callback(messageId, sdId);
    };
    ipcRenderer.on('chatChannel:threadReadStateChanged', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:threadReadStateChanged', listener);
    };
  },
  onReplyAdded: (
    callback: (channelId: EntityId, messageId: string, replyId: string, sdId: string) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      channelId: EntityId,
      messageId: string,
      replyId: string,
      sdId: string
    ): void => {
      callback(channelId, messageId, replyId, sdId);
    };
    ipcRenderer.on('chatChannel:replyAdded', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:replyAdded', listener);
    };
  },
  onReactionAdded: (
    callback: (channelId: EntityId, messageId: string, reactionId: string) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      channelId: EntityId,
      messageId: string,
      reactionId: string
    ): void => {
      callback(channelId, messageId, reactionId);
    };
    ipcRenderer.on('chatChannel:reactionAdded', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:reactionAdded', listener);
    };
  },
  onReactionRemoved: (
    callback: (channelId: EntityId, messageId: string, reactionId: string) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      channelId: EntityId,
      messageId: string,
      reactionId: string
    ): void => {
      callback(channelId, messageId, reactionId);
    };
    ipcRenderer.on('chatChannel:reactionRemoved', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:reactionRemoved', listener);
    };
  },
  onPermanentDeleted: (callback: (channelId: EntityId) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, channelId: EntityId): void => {
      callback(channelId);
    };
    ipcRenderer.on('chatChannel:permanentDeleted', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:permanentDeleted', listener);
    };
  },
  onMessageEdited: (callback: (channelId: EntityId, messageId: string) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      channelId: EntityId,
      messageId: string
    ): void => {
      callback(channelId, messageId);
    };
    ipcRenderer.on('chatChannel:messageEdited', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:messageEdited', listener);
    };
  },
  onMessageDeleted: (callback: (channelId: EntityId, messageId: string) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      channelId: EntityId,
      messageId: string
    ): void => {
      callback(channelId, messageId);
    };
    ipcRenderer.on('chatChannel:messageDeleted', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:messageDeleted', listener);
    };
  },
  /**
   * Fires when a channel's own CRDT doc was reloaded from a cross-instance
   * sync (ActivitySync's chatChannel reload branch in
   * sd-watcher-callbacks.ts), covering both a brand-new channel first
   * appearing on this instance and any change (message, metadata, etc.) to
   * one already known here. The other `on*` listeners above only fire for
   * actions taken through *this* instance's own IPC handlers, so without
   * this, a channel or message created on another device never live-updates
   * the UI here.
   */
  onSyncUpdated: (callback: (channelId: EntityId, sdId: string) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { channelId: EntityId; sdId: string }
    ): void => {
      callback(data.channelId, data.sdId);
    };
    ipcRenderer.on('chatChannel:syncUpdated', listener);
    return () => {
      ipcRenderer.removeListener('chatChannel:syncUpdated', listener);
    };
  },
};

/**
 * Chat Channel History API
 *
 * Renderer-facing wrapper for the chatChannelHistory:* IPC handlers
 * (gh#131 Phase 4): session list, diff between two points, and revision
 * tags. Deliberately has no restore/duplicate/reconstructAt/getFullStateAt
 * equivalents — see chat-channel-history-handlers.ts's module header.
 */
export const chatChannelHistoryApi = {
  /** Session list, including raw update bytes so the renderer can decode a ChannelDoc locally at any scrubber position. */
  getSessions: (channelId: EntityId): Promise<ActivitySession[]> =>
    ipcRenderer.invoke('chatChannelHistory:getSessions', channelId) as Promise<ActivitySession[]>,
  computeDiff: (
    channelId: EntityId,
    pointA: { timestamp: number },
    pointB: { timestamp: number }
  ): Promise<DiffResult> =>
    ipcRenderer.invoke(
      'chatChannelHistory:computeDiff',
      channelId,
      pointA,
      pointB
    ) as Promise<DiffResult>,
  createTag: (
    channelId: EntityId,
    name: string,
    stateVector: Uint8Array,
    historyTimestamp?: number
  ): Promise<string> =>
    ipcRenderer.invoke(
      'chatChannelHistory:createTag',
      channelId,
      name,
      stateVector,
      historyTimestamp
    ) as Promise<string>,
  getTags: (channelId: EntityId): Promise<RevisionTag[]> =>
    ipcRenderer.invoke('chatChannelHistory:getTags', channelId) as Promise<RevisionTag[]>,
  updateTag: (channelId: EntityId, tagId: string, name: string): Promise<void> =>
    ipcRenderer.invoke('chatChannelHistory:updateTag', channelId, tagId, name) as Promise<void>,
  deleteTag: (channelId: EntityId, tagId: string): Promise<void> =>
    ipcRenderer.invoke('chatChannelHistory:deleteTag', channelId, tagId) as Promise<void>,
};
