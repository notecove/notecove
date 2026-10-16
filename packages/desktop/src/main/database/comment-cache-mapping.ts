/**
 * Mapping between CRDT comment shapes (optional fields) and SQL cache rows
 * (nullable fields). Keeps every cache upsert in one place so new comment
 * fields only need to be added here.
 */

import type { CommentThreadCache, CommentReplyCache } from '@notecove/shared';
import type { CommentThread, CommentReply } from '@notecove/shared/comments';

export function threadToCache(t: CommentThread): CommentThreadCache {
  return {
    id: t.id,
    noteId: t.noteId,
    anchorStart: t.anchorStart,
    anchorEnd: t.anchorEnd,
    originalText: t.originalText,
    authorId: t.authorId,
    authorName: t.authorName,
    authorHandle: t.authorHandle,
    content: t.content,
    contentJson: t.contentJson ?? null,
    created: t.created,
    modified: t.modified,
    resolved: t.resolved,
    resolvedBy: t.resolvedBy ?? null,
    resolvedAt: t.resolvedAt ?? null,
  };
}

export function replyToCache(r: CommentReply): CommentReplyCache {
  return {
    id: r.id,
    threadId: r.threadId,
    authorId: r.authorId,
    authorName: r.authorName,
    authorHandle: r.authorHandle,
    content: r.content,
    contentJson: r.contentJson ?? null,
    created: r.created,
    modified: r.modified,
  };
}

export function cacheToThread(c: CommentThreadCache): CommentThread {
  const { resolvedBy, resolvedAt, contentJson, ...rest } = c;
  return {
    ...rest,
    ...(contentJson !== null && { contentJson }),
    ...(resolvedBy !== null && { resolvedBy }),
    ...(resolvedAt !== null && { resolvedAt }),
  };
}

export function cacheToReply(c: CommentReplyCache): CommentReply {
  const { contentJson, ...rest } = c;
  return { ...rest, ...(contentJson !== null && { contentJson }) };
}
