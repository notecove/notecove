/**
 * Projection of comment cache rows into CLI responses.
 *
 * Per ADR/integration/cli-json-output-conventions.md, responses are built by
 * explicit projection (never a row spread), and the bulky `contentJson` is
 * opt-in via `?fields=contentJson`. `content` is always markdown: rich comments
 * are rendered from `contentJson`, legacy comments keep their stored text.
 */

import { commentMarkdown } from '@notecove/shared/comments';
import type { CommentThreadCache, CommentReplyCache } from '@notecove/shared';

export const COMMENT_OPTIONAL_FIELDS: readonly string[] = ['contentJson'];

export type ResolveCommentFieldsResult =
  { ok: true; includeContentJson: boolean } | { ok: false; error: string };

export function resolveCommentFields(fieldsParam?: string): ResolveCommentFieldsResult {
  if (fieldsParam === undefined || fieldsParam.trim() === '') {
    return { ok: true, includeContentJson: false };
  }
  const requested = fieldsParam
    .split(',')
    .map((f) => f.trim())
    .filter((f) => f.length > 0);
  const invalid = requested.filter((f) => !COMMENT_OPTIONAL_FIELDS.includes(f));
  if (invalid.length > 0) {
    return {
      ok: false,
      error: `Invalid field(s): ${invalid.join(', ')}. Allowed optional fields: ${COMMENT_OPTIONAL_FIELDS.join(', ')}`,
    };
  }
  return { ok: true, includeContentJson: requested.includes('contentJson') };
}

export function projectCommentReply(
  reply: CommentReplyCache,
  includeContentJson: boolean
): Record<string, unknown> {
  return {
    id: reply.id,
    threadId: reply.threadId,
    authorId: reply.authorId,
    authorName: reply.authorName,
    authorHandle: reply.authorHandle,
    content: commentMarkdown(reply),
    created: reply.created,
    modified: reply.modified,
    ...(includeContentJson ? { contentJson: reply.contentJson } : {}),
  };
}

export function projectCommentThread(
  thread: CommentThreadCache,
  replies: CommentReplyCache[],
  includeContentJson: boolean
): Record<string, unknown> {
  return {
    id: thread.id,
    noteId: thread.noteId,
    originalText: thread.originalText,
    authorId: thread.authorId,
    authorName: thread.authorName,
    authorHandle: thread.authorHandle,
    content: commentMarkdown(thread),
    created: thread.created,
    modified: thread.modified,
    resolved: thread.resolved,
    resolvedBy: thread.resolvedBy,
    resolvedAt: thread.resolvedAt,
    ...(includeContentJson ? { contentJson: thread.contentJson } : {}),
    replies: replies.map((r) => projectCommentReply(r, includeContentJson)),
  };
}

/**
 * Rows with `content` replaced by markdown, anchors kept. For internal
 * consumers (markdown-with-comments) that still need anchorStart/anchorEnd.
 */
export function withMarkdownContent(
  thread: CommentThreadCache,
  replies: CommentReplyCache[]
): CommentThreadCache & { replies: CommentReplyCache[] } {
  return {
    ...thread,
    content: commentMarkdown(thread),
    replies: replies.map((r) => ({ ...r, content: commentMarkdown(r) })),
  };
}
