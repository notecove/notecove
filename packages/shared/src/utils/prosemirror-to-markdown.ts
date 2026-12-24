/**
 * ProseMirror to Markdown Conversion
 *
 * Converts ProseMirror/TipTap JSON to Markdown format.
 * Simplified version for CLI output - handles core formatting only.
 */

import { convertTableNode } from './table-to-markdown.js';
import { parseMediaRef } from './media-ref.js';

export interface JSONContent {
  type: string;
  attrs?: Record<string, unknown>;
  content?: JSONContent[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

export type ProsemirrorAttachmentType = 'image' | 'pdf' | 'video' | 'file';

export interface ProsemirrorAttachment {
  type: ProsemirrorAttachmentType;
  attachmentId: string;
  filename?: string;
  alt?: string;
  caption?: string;
  mimeType?: string;
}

/**
 * Extract the bare attachment ID from a notecoveImage imageId.
 * Falls back to the full string if the format is unexpected or the
 * attachmentId segment fails validation (see parseMediaRef).
 */
function extractAttachmentId(imageId: string): string {
  return parseMediaRef(imageId)?.attachmentId ?? imageId;
}

/**
 * Extract all attachment nodes from a ProseMirror document tree.
 * Walks the full tree recursively, including nested content.
 */
export function extractAttachmentsFromProsemirror(content: JSONContent): ProsemirrorAttachment[] {
  const results: ProsemirrorAttachment[] = [];
  collectAttachments(content, results);
  return results;
}

function collectAttachments(node: JSONContent, results: ProsemirrorAttachment[]): void {
  switch (node.type) {
    case 'notecoveImage': {
      const imageId = (node.attrs?.['imageId'] as string) ?? '';
      const alt = (node.attrs?.['alt'] as string) ?? '';
      const caption = (node.attrs?.['caption'] as string) ?? '';
      results.push({
        type: 'image',
        attachmentId: extractAttachmentId(imageId),
        ...(alt ? { alt } : {}),
        ...(caption ? { caption } : {}),
      });
      return;
    }
    case 'notecovePdf': {
      const attachmentId = (node.attrs?.['attachmentId'] as string) ?? '';
      const filename = (node.attrs?.['filename'] as string | null) ?? null;
      results.push({
        type: 'pdf',
        attachmentId,
        ...(filename ? { filename } : {}),
      });
      return;
    }
    case 'notecoveVideo': {
      const attachmentId = (node.attrs?.['attachmentId'] as string) ?? '';
      const filename = (node.attrs?.['filename'] as string | null) ?? null;
      results.push({
        type: 'video',
        attachmentId,
        ...(filename ? { filename } : {}),
      });
      return;
    }
    case 'notecoveFile': {
      const attachmentId = (node.attrs?.['attachmentId'] as string) ?? '';
      const filename = (node.attrs?.['filename'] as string | null) ?? null;
      const mimeType = (node.attrs?.['mimeType'] as string | null) ?? null;
      results.push({
        type: 'file',
        attachmentId,
        ...(filename ? { filename } : {}),
        ...(mimeType ? { mimeType } : {}),
      });
      return;
    }
    default:
      break;
  }

  if (node.content) {
    for (const child of node.content) {
      collectAttachments(child, results);
    }
  }
}

/**
 * Convert ProseMirror JSON content to Markdown string
 */
export function prosemirrorToMarkdown(content: JSONContent): string {
  if (!content.content || content.content.length === 0) {
    return '';
  }

  const lines: string[] = [];

  for (const node of content.content) {
    const line = convertNode(node, '');
    if (line !== null) {
      lines.push(line);
    }
  }

  return lines.join('\n\n');
}

/**
 * Convert a single node to markdown.
 *
 * `parentIndent` is the exact whitespace prefix that a list item's
 * continuation content must start at. It's a string rather than a depth
 * count because list markers have varying width ("- " is 2 chars, "10. " is
 * 4), so nested content must be indented to match the actual marker that
 * precedes it, not a fixed 2-spaces-per-level guess. See GH #75 / #77.
 */
function convertNode(node: JSONContent, parentIndent: string): string | null {
  switch (node.type) {
    case 'paragraph':
      return convertParagraph(node);

    case 'heading':
      return convertHeading(node);

    case 'bulletList':
      return convertBulletList(node, parentIndent);

    case 'orderedList':
      return convertOrderedList(node, parentIndent);

    case 'listItem':
      return convertListItem(node, parentIndent);

    case 'taskItem':
      return convertTaskItem(node, parentIndent);

    case 'taskList':
      return convertTaskList(node, parentIndent);

    case 'blockquote':
      return convertBlockquote(node);

    case 'codeBlock':
      return convertCodeBlock(node);

    case 'table':
      return convertTableNode(
        node,
        (inline) =>
          inline
            .map((n) => convertNode(n, ''))
            .filter((s) => s !== null)
            .join(''),
        (block) => convertNode(block, '')
      );

    case 'horizontalRule':
      return '---';

    case 'text':
      return convertTextNode(node);

    case 'hardBreak':
      return '\n';

    case 'notecoveImage':
      return convertNotecoveImage(node);

    case 'notecovePdf':
      return convertNotecoveAttachment(node, 'pdf');

    case 'notecoveVideo':
      return convertNotecoveAttachment(node, 'video');

    case 'notecoveFile':
      return convertNotecoveAttachment(node, 'file');

    default:
      // For unknown nodes, try to extract text content
      if (node.content) {
        return node.content
          .map((n) => convertNode(n, parentIndent))
          .filter((s) => s !== null)
          .join('');
      }
      return null;
  }
}

function convertParagraph(node: JSONContent): string {
  if (!node.content || node.content.length === 0) {
    return '';
  }

  return node.content
    .map((n) => convertNode(n, ''))
    .filter((s) => s !== null)
    .join('');
}

function convertHeading(node: JSONContent): string {
  const level = (node.attrs?.['level'] as number) ?? 1;
  const prefix = '#'.repeat(level) + ' ';

  if (!node.content || node.content.length === 0) {
    return prefix;
  }

  const text = node.content
    .map((n) => convertNode(n, ''))
    .filter((s) => s !== null)
    .join('');

  return prefix + text;
}

const LIST_ITEM_NESTED_LIST_TYPES: ReadonlySet<string> = new Set(['bulletList', 'orderedList']);
const TASK_ITEM_NESTED_LIST_TYPES: ReadonlySet<string> = new Set([
  'bulletList',
  'orderedList',
  'taskList',
]);

function convertBulletList(node: JSONContent, parentIndent: string): string {
  if (!node.content) return '';

  return node.content.map((item) => renderListLine(parentIndent, '- ', item)).join('\n');
}

function convertOrderedList(node: JSONContent, parentIndent: string): string {
  if (!node.content) return '';

  return node.content
    .map((item, index) => renderListLine(parentIndent, `${index + 1}. `, item))
    .join('\n');
}

function convertTaskList(node: JSONContent, parentIndent: string): string {
  if (!node.content) return '';

  const marker = '- ';
  const itemIndent = indentFor(parentIndent, marker.length);

  return node.content
    .map((item) => {
      const taskPrefix = getTaskPrefix(item);
      const itemContent = convertTaskItem(item, itemIndent);
      return `${parentIndent}${marker}${taskPrefix} ${itemContent}`;
    })
    .join('\n');
}

/**
 * Render one `- `/`N. ` list line. A bulletList/orderedList may contain
 * either a plain listItem or a checkbox taskItem, so this routes to
 * whichever applies.
 *
 * The checkbox (`[ ] `/`[x] `) is inline content of the item's own first
 * paragraph, not part of the CommonMark list marker, so it does NOT widen
 * the indent required for the item's *later* children — that indent is
 * still just the marker width, same as a plain listItem. Indenting further
 * would push those children 4+ spaces past the item's required column,
 * which CommonMark reinterprets as an indented code block (swallowing e.g.
 * a nested fence as literal text instead of parsing it).
 */
function renderListLine(parentIndent: string, marker: string, item: JSONContent): string {
  const itemIndent = indentFor(parentIndent, marker.length);

  if (item.type === 'taskItem') {
    const taskPrefix = getTaskPrefix(item);
    const itemContent = convertTaskItem(item, itemIndent);
    return `${parentIndent}${marker}${taskPrefix} ${itemContent}`;
  }

  const itemContent = convertListItem(item, itemIndent);
  return `${parentIndent}${marker}${itemContent}`;
}

/** Child indent one marker further in than `base`. */
function indentFor(base: string, width: number): string {
  return base + ' '.repeat(width);
}

function convertListItem(node: JSONContent, contentIndent: string): string {
  return convertListItemChildren(node, contentIndent, LIST_ITEM_NESTED_LIST_TYPES);
}

function convertTaskItem(node: JSONContent, contentIndent: string): string {
  return convertListItemChildren(node, contentIndent, TASK_ITEM_NESTED_LIST_TYPES);
}

/**
 * Convert a listItem/taskItem's children to markdown. `nestedListTypes`
 * distinguishes the two: a taskItem may nest a taskList as well as a plain
 * bulletList/orderedList; a plain listItem may not.
 *
 * The first child renders directly after the list marker on the same
 * output line, so it's never blank-line-separated or indented on its own
 * first line — only its own continuation lines (if it's a multi-line block)
 * and any later sibling need that treatment.
 */
function convertListItemChildren(
  node: JSONContent,
  contentIndent: string,
  nestedListTypes: ReadonlySet<string>
): string {
  if (!node.content) return '';

  const parts: string[] = [];

  for (const child of node.content) {
    const isFirst = parts.length === 0;

    if (child.type === 'paragraph') {
      const text = convertParagraph(child);
      parts.push(isFirst ? text : '\n\n' + indentForListContent(text, contentIndent));
    } else if (nestedListTypes.has(child.type)) {
      const nestedList = convertNode(child, contentIndent);
      if (nestedList) {
        parts.push('\n' + nestedList);
      }
    } else {
      const text = convertNode(child, contentIndent);
      if (text !== null) {
        parts.push(
          isFirst
            ? indentForListContent(text, contentIndent, false)
            : '\n\n' + indentForListContent(text, contentIndent)
        );
      }
    }
  }

  return parts.join('');
}

/**
 * Indent a block's rendered markdown so it stays nested inside a list item's
 * continuation content (fence/blockquote/heading/hr/table children, which —
 * unlike nested lists — don't indent themselves). See GH #75.
 *
 * `indentFirstLine: false` is for a block that is the first child of its
 * list item: its first line already follows the marker on the same output
 * line, so only its own later lines need the indent.
 */
function indentForListContent(text: string, indent: string, indentFirstLine = true): string {
  return text
    .split('\n')
    .map((line, i) => (line.length > 0 && (indentFirstLine || i > 0) ? indent + line : line))
    .join('\n');
}

function getTaskPrefix(node: JSONContent): string {
  const checked = node.attrs?.['checked'];

  if (checked === true || checked === 'checked') {
    return '[x]';
  } else if (checked === 'nope') {
    return '[-]';
  }
  return '[ ]';
}

function convertBlockquote(node: JSONContent): string {
  if (!node.content) return '>';

  const content = node.content
    .map((n) => convertNode(n, ''))
    .filter((s) => s !== null)
    .join('\n\n');

  return content
    .split('\n')
    .map((line) => '> ' + line)
    .join('\n');
}

function convertCodeBlock(node: JSONContent): string {
  const language = (node.attrs?.['language'] as string | undefined) ?? '';
  const code = node.content?.map((n) => n.text ?? '').join('') ?? '';

  return '```' + language + '\n' + code + '\n```';
}

// Marks whose delimiters are CommonMark emphasis-style, flanking-rule-sensitive
// (a closer can't be preceded by whitespace, an opener can't be followed by
// it). Whitespace inside their delimiters must move outside instead, or a
// re-parse can produce a forced-reopen that leaks the mark onto a sibling
// node - see gh#119. `code` (backticks) and `link` (brackets) aren't
// flanking-sensitive, so they're left untouched.
const FLANKING_SENSITIVE_MARKS: ReadonlySet<string> = new Set(['bold', 'italic', 'strike']);

function convertTextNode(node: JSONContent): string {
  const rawText = node.text ?? '';
  const marks = node.marks ?? [];

  if (marks.length === 0) {
    return rawText;
  }

  if (!marks.some((mark) => FLANKING_SENSITIVE_MARKS.has(mark.type))) {
    let text = rawText;
    for (const mark of marks) {
      text = applyMark(text, mark);
    }
    return text;
  }

  const leading = /^\s*/.exec(rawText)?.[0] ?? '';
  const withoutLeading = rawText.slice(leading.length);
  const trailing = /\s*$/.exec(withoutLeading)?.[0] ?? '';
  const core = withoutLeading.slice(0, withoutLeading.length - trailing.length);

  if (core === '') {
    // Nothing but whitespace: no meaningful content for the marks to wrap.
    return rawText;
  }

  let text = core;
  for (const mark of marks) {
    text = applyMark(text, mark);
  }

  return leading + text + trailing;
}

function convertNotecoveImage(node: JSONContent): string {
  const imageId = (node.attrs?.['imageId'] as string) ?? '';
  const alt = (node.attrs?.['alt'] as string) ?? '';
  const caption = (node.attrs?.['caption'] as string) ?? '';
  const attachmentId = extractAttachmentId(imageId);
  if (caption) {
    return `![${alt}](${attachmentId} "${caption}")`;
  }
  return `![${alt}](${attachmentId})`;
}

function convertNotecoveAttachment(node: JSONContent, _type: string): string {
  const attachmentId = (node.attrs?.['attachmentId'] as string) ?? '';
  const filename = (node.attrs?.['filename'] as string | null) ?? null;
  const label = filename || 'attachment';
  return `[${label}](${attachmentId})`;
}

function applyMark(text: string, mark: { type: string; attrs?: Record<string, unknown> }): string {
  switch (mark.type) {
    case 'bold':
      return `**${text}**`;

    case 'italic':
      return `*${text}*`;

    case 'underline':
      return `<u>${text}</u>`;

    case 'strike':
      return `~~${text}~~`;

    case 'code':
      return `\`${text}\``;

    case 'link': {
      const href = mark.attrs?.['href'] as string;
      if (!href) return text;
      return `[${text}](${href})`;
    }

    default:
      return text;
  }
}
