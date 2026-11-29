/**
 * Rich comment content helpers.
 *
 * New comments store a serialized ProseMirror doc in `contentJson`; legacy
 * comments only have plain-text `content`. Every consumer that needs text
 * (search, mentions, notifications, export, ...) goes through these helpers
 * so the two shapes stay interchangeable.
 */

import { markdownToProsemirror } from '../markdown/markdown-to-prosemirror.js';
import { prosemirrorToMarkdown, type JSONContent } from '../utils/prosemirror-to-markdown.js';

export interface CommentContentFields {
  content: string;
  /** null/undefined for legacy plain-text comments (SQL cache rows use null) */
  contentJson?: string | null | undefined;
}

const SAFE_PROTOCOLS = ['http:', 'https:', 'mailto:', 'notecove:'];

const BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'listItem',
  'taskItem',
  'codeBlock',
  'blockquote',
  'tableRow',
  'notecoveImage',
]);

function parseDoc(contentJson: string | null | undefined): JSONContent | null {
  if (!contentJson) return null;
  try {
    const parsed: unknown = JSON.parse(contentJson);
    if (parsed && typeof parsed === 'object' && (parsed as JSONContent).type === 'doc') {
      return parsed as JSONContent;
    }
  } catch {
    // Malformed: caller falls back to legacy content
  }
  return null;
}

function collectBlocks(node: JSONContent, out: string[]): void {
  if (node.type === 'text') {
    out.push(node.text ?? '');
    return;
  }
  if (node.type === 'hardBreak') {
    out.push('\n');
    return;
  }
  const children = node.content ?? [];
  if (children.some((c) => BLOCK_TYPES.has(c.type) || c.type === 'bulletList')) {
    // Container of blocks: each child contributes its own line(s)
    for (const child of children) collectBlocks(child, out);
    return;
  }
  const inner: string[] = [];
  for (const child of children) collectBlocks(child, inner);
  const text = inner.join('');
  if (BLOCK_TYPES.has(node.type)) {
    if (text !== '') out.push(`${text}\n`);
  } else {
    out.push(text);
  }
}

/** Plain text of a comment: contentJson if present and valid, else legacy content. */
export function commentPlainText(comment: CommentContentFields): string {
  const doc = parseDoc(comment.contentJson);
  if (!doc) return comment.content;
  const parts: string[] = [];
  for (const child of doc.content ?? []) collectBlocks(child, parts);
  return parts.join('').replace(/\n+$/, '');
}

/** Markdown of a comment: contentJson converted if present and valid, else legacy content. */
export function commentMarkdown(comment: CommentContentFields): string {
  const doc = parseDoc(comment.contentJson);
  if (!doc) return comment.content;
  return prosemirrorToMarkdown(doc);
}

function isSafeUrl(href: unknown): boolean {
  if (typeof href !== 'string') return false;
  try {
    return SAFE_PROTOCOLS.includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

function sanitizeNode(node: JSONContent): JSONContent | null {
  // Image nodes: notecoveImage references attachments by id and is safe; anything
  // carrying a raw src must use a safe protocol.
  if (node.type === 'importImage') {
    const src = node.attrs?.['src'];
    return isSafeUrl(src) && typeof src === 'string' ? { type: 'text', text: src } : null;
  }
  if (node.type === 'image') {
    return isSafeUrl(node.attrs?.['src']) ? node : null;
  }

  const result: JSONContent = { ...node };
  if (node.marks) {
    const marks = node.marks.filter(
      (m) => m.type !== 'link' || isSafeUrl((m.attrs as { href?: unknown } | undefined)?.href)
    );
    if (marks.length > 0) result.marks = marks;
    else delete result.marks;
  }
  if (node.content) {
    result.content = node.content.map(sanitizeNode).filter((n): n is JSONContent => n !== null);
  }
  return result;
}

/** Drop unsafe link marks and image sources from a comment doc. Text is always kept. */
export function sanitizeCommentDoc(doc: JSONContent): JSONContent {
  return sanitizeNode(doc) ?? { type: 'doc', content: [] };
}

/** Convert markdown (agent/CLI input) into a sanitized serialized comment doc. */
export function markdownToCommentJson(markdown: string): string {
  const doc = markdownToProsemirror(markdown);
  return JSON.stringify(sanitizeCommentDoc(doc));
}

export type CommentInputFormat = 'markdown' | 'prosemirror';

/**
 * Build the stored `contentJson` from CLI/agent input. Markdown is the default;
 * ProseMirror input must be a JSON object whose root node is a `doc`.
 * Either way the result is sanitized. Throws a descriptive Error on bad input.
 */
export function commentContentJsonFromInput(
  input: string,
  format: CommentInputFormat = 'markdown'
): string {
  if (format === 'markdown') return markdownToCommentJson(input);
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error('Invalid ProseMirror JSON: not parseable');
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed) ||
    (parsed as { type?: unknown }).type !== 'doc'
  ) {
    throw new Error('Invalid ProseMirror JSON: root must be a "doc" node');
  }
  return JSON.stringify(sanitizeCommentDoc(parsed as JSONContent));
}

/**
 * Structural container node types that carry no content of their own — only
 * their descendants (text or atom nodes) do. Any node type NOT in this set
 * that has no children (an atom/leaf node, e.g. notecoveImage) is assumed to
 * carry content: this is a block-list, not an allow-list, so a future atom
 * node type (e.g. a generic file-attachment chip) is picked up without
 * needing this set updated.
 */
const CONTAINER_NODE_TYPES = new Set([
  'doc',
  'paragraph',
  'heading',
  'listItem',
  'taskItem',
  'bulletList',
  'orderedList',
  'taskList',
  'codeBlock',
  'blockquote',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
]);

function nodeHasContent(node: JSONContent): boolean {
  if (node.type === 'text') return (node.text ?? '').length > 0;
  if (node.type === 'hardBreak') return false;
  const children = node.content ?? [];
  if (children.length > 0) return children.some(nodeHasContent);
  return !CONTAINER_NODE_TYPES.has(node.type);
}

/**
 * Whether a comment has any content worth rendering — text OR a non-text
 * block such as an image. Unlike commentPlainText, an image-only comment
 * (empty plain text) still returns true here. Read views should use this,
 * not `commentPlainText(...) !== ''`, to decide whether to render the
 * comment body (gh#106: image-only comments were vanishing behind a
 * "No comment text" placeholder).
 */
export function commentHasContent(comment: CommentContentFields): boolean {
  const doc = parseDoc(comment.contentJson);
  if (!doc) return comment.content !== '';
  return (doc.content ?? []).some(nodeHasContent);
}

/**
 * `imageId`s of the notecoveImage nodes in a comment doc. Comment images live in
 * the parent note/task attachment store, so reference scans (garbage collection)
 * must count these.
 */
export function commentImageIds(contentJson: string | null | undefined): string[] {
  const doc = parseDoc(contentJson);
  if (!doc) return [];
  const ids: string[] = [];
  const walk = (node: JSONContent): void => {
    if (node.type === 'notecoveImage') {
      const id = node.attrs?.['imageId'];
      if (typeof id === 'string' && id) ids.push(id);
    }
    for (const child of node.content ?? []) walk(child);
  };
  walk(doc);
  return ids;
}
