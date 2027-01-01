/**
 * Comment System Types
 *
 * Types for the Google Docs-style commenting feature.
 * Comments are anchored to text selections using Yjs RelativePosition
 * for robust positioning across concurrent edits.
 */

import type { EntityId } from '../types.js';
import { generateCompactId } from '../utils/uuid-encoding.js';

/**
 * A comment thread anchored to a text selection in a note.
 *
 * Threads are the top-level comment entity. Each thread can have
 * multiple replies (single-level threading).
 */
export interface CommentThread {
  /** Unique identifier (EntityId) */
  id: EntityId;

  /** Parent note ID */
  noteId: EntityId;

  /** Yjs RelativePosition for selection start (serialized) */
  anchorStart: Uint8Array;

  /** Yjs RelativePosition for selection end (serialized) */
  anchorEnd: Uint8Array;

  /** Original text at time of comment (for orphan detection/display) */
  originalText: string;

  /** Author's profile ID */
  authorId: string;

  /** Author's display name at creation time */
  authorName: string;

  /** Author's @handle at creation time */
  authorHandle: string;

  /**
   * Comment content (may contain @mentions).
   * Legacy plain text. Empty for rich comments: read it via commentPlainText().
   */
  content: string;

  /**
   * Rich content as a serialized ProseMirror doc (JSON string).
   * Absent on legacy comments, which render from `content`.
   * Plain value (last-writer-wins): comments are not edited collaboratively.
   */
  contentJson?: string;

  /** Creation timestamp (ms since epoch) */
  created: number;

  /** Last modification timestamp (ms since epoch) */
  modified: number;

  /** Whether the thread is resolved */
  resolved: boolean;

  /** Profile ID of who resolved (if resolved) */
  resolvedBy?: string;

  /** Timestamp when resolved (if resolved) */
  resolvedAt?: number;
}

/**
 * A reply in a comment thread.
 *
 * Replies are single-level (flat threading, like Google Docs).
 */
export interface CommentReply {
  /** Unique identifier (EntityId) */
  id: EntityId;

  /** Parent thread ID */
  threadId: EntityId;

  /** Author's profile ID */
  authorId: string;

  /** Author's display name at creation time */
  authorName: string;

  /** Author's @handle at creation time */
  authorHandle: string;

  /** Reply content (may contain @mentions). Legacy plain text; empty for rich replies. */
  content: string;

  /** Rich content as a serialized ProseMirror doc (JSON string); absent on legacy replies. */
  contentJson?: string;

  /** Creation timestamp (ms since epoch) */
  created: number;

  /** Last modification timestamp (ms since epoch) */
  modified: number;
}

/**
 * An emoji reaction on a comment thread or reply.
 */
export interface CommentReaction {
  /** Unique identifier (EntityId) */
  id: EntityId;

  /** Whether this is on a thread or a reply */
  targetType: 'thread' | 'reply';

  /** ID of the thread or reply */
  targetId: EntityId;

  /** Emoji character */
  emoji: string;

  /** Author's profile ID */
  authorId: string;

  /** Author's display name at creation time */
  authorName: string;

  /** Creation timestamp (ms since epoch) */
  created: number;
}

/**
 * A thread with its replies and reactions loaded.
 * Used for displaying full thread context.
 */
export interface CommentThreadWithDetails extends CommentThread {
  replies: CommentReply[];
  reactions: CommentReaction[];
}

/**
 * Aggregated reaction for display.
 * Groups reactions by emoji with count and user info.
 */
export interface AggregatedReaction {
  emoji: string;
  count: number;
  users: Array<{ id: string; name: string }>;
  currentUserReacted: boolean;
}

/**
 * Data for creating a new thread (without generated fields).
 */
export type CreateThreadData = Omit<CommentThread, 'id'>;

/**
 * Data for creating a new reply (without generated fields).
 */
export type CreateReplyData = Omit<CommentReply, 'id'>;

/**
 * Data for creating a new reaction (without generated fields).
 */
export type CreateReactionData = Omit<CommentReaction, 'id'>;

/**
 * Generate a compact EntityId for a new comment entity.
 */
export function generateCommentId(): EntityId {
  return generateCompactId();
}

/**
 * Aggregate reactions by emoji for display.
 *
 * Accepts any reaction-shaped records exposing emoji/authorId/authorName -
 * not just CommentReaction - since the grouping logic only reads those three
 * fields. This lets chat message/reply reactions (ChatMessageReactionResponse,
 * whose targetType is 'message' | 'reply' rather than 'thread' | 'reply')
 * reuse the same aggregation without an adapter or a duplicate copy of it.
 *
 * @param reactions - Array of reactions to aggregate
 * @param currentUserId - Current user's profile ID (for highlighting own reactions)
 * @returns Array of aggregated reactions sorted by count
 */
export function aggregateReactions(
  reactions: Array<Pick<CommentReaction, 'emoji' | 'authorId' | 'authorName'>>,
  currentUserId: string
): AggregatedReaction[] {
  const byEmoji = new Map<string, Map<string, string>>();

  for (const reaction of reactions) {
    let emojiMap = byEmoji.get(reaction.emoji);
    if (!emojiMap) {
      emojiMap = new Map();
      byEmoji.set(reaction.emoji, emojiMap);
    }
    emojiMap.set(reaction.authorId, reaction.authorName);
  }

  return Array.from(byEmoji.entries())
    .map(([emoji, users]) => ({
      emoji,
      count: users.size,
      users: Array.from(users.entries()).map(([id, name]) => ({ id, name })),
      currentUserReacted: users.has(currentUserId),
    }))
    .sort((a, b) => b.count - a.count);
}

/**
 * Maximum recommended length for comment/reply content.
 * Shows warning at half this value.
 */
export const COMMENT_MAX_LENGTH = 10000;
export const COMMENT_WARN_LENGTH = 5000;
