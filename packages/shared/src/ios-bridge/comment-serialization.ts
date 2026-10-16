/**
 * iOS Bridge Comment Serialization
 *
 * Helpers for serializing/deserializing comments between Swift and JavaScript.
 */

import type { CommentThread, CommentReply, CommentReaction } from '../comments/types.js';
import type {
  SerializedCommentThread,
  SerializedCommentReply,
  SerializedCommentReaction,
} from './types.js';
import { base64ToUint8Array, uint8ArrayToBase64 } from './utils.js';

/**
 * Serialize a CommentThread for Swift.
 */
export function serializeCommentThread(thread: CommentThread): SerializedCommentThread {
  // Debug: log thread fields
  console.log('[ios-bridge] serializeCommentThread:', {
    id: thread.id,
    noteId: thread.noteId,
    hasAnchorStart: !!thread.anchorStart,
    hasAnchorEnd: !!thread.anchorEnd,
  });

  return {
    id: thread.id,
    noteId: thread.noteId,
    anchorStartBase64: uint8ArrayToBase64(thread.anchorStart),
    anchorEndBase64: uint8ArrayToBase64(thread.anchorEnd),
    originalText: thread.originalText,
    authorId: thread.authorId,
    authorName: thread.authorName,
    authorHandle: thread.authorHandle,
    content: thread.content,
    ...(thread.contentJson !== undefined && { contentJson: thread.contentJson }),
    created: thread.created,
    modified: thread.modified,
    resolved: thread.resolved,
    resolvedBy: thread.resolvedBy,
    resolvedAt: thread.resolvedAt,
  };
}

/**
 * Deserialize a CommentThread from Swift.
 */
export function deserializeCommentThread(
  serialized: Omit<SerializedCommentThread, 'id'>
): Omit<CommentThread, 'id'> {
  return {
    noteId: serialized.noteId,
    anchorStart: base64ToUint8Array(serialized.anchorStartBase64),
    anchorEnd: base64ToUint8Array(serialized.anchorEndBase64),
    originalText: serialized.originalText,
    authorId: serialized.authorId,
    authorName: serialized.authorName,
    authorHandle: serialized.authorHandle,
    content: serialized.content,
    ...(serialized.contentJson !== undefined && { contentJson: serialized.contentJson }),
    created: serialized.created,
    modified: serialized.modified,
    resolved: serialized.resolved,
    resolvedBy: serialized.resolvedBy,
    resolvedAt: serialized.resolvedAt,
  };
}

/**
 * Serialize a CommentReply for Swift.
 */
export function serializeCommentReply(reply: CommentReply): SerializedCommentReply {
  return {
    id: reply.id,
    threadId: reply.threadId,
    authorId: reply.authorId,
    authorName: reply.authorName,
    authorHandle: reply.authorHandle,
    content: reply.content,
    ...(reply.contentJson !== undefined && { contentJson: reply.contentJson }),
    created: reply.created,
    modified: reply.modified,
  };
}

/**
 * Serialize a CommentReaction for Swift.
 */
export function serializeCommentReaction(reaction: CommentReaction): SerializedCommentReaction {
  return {
    id: reaction.id,
    targetType: reaction.targetType,
    targetId: reaction.targetId,
    emoji: reaction.emoji,
    authorId: reaction.authorId,
    authorName: reaction.authorName,
    created: reaction.created,
  };
}
