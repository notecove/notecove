/**
 * Simple markdown → ProseMirror JSON parser for the iOS bridge.
 *
 * Zero external dependencies — bundleable into JavaScriptCore.
 * Handles the core markdown features that App Intents users will produce:
 * headings, paragraphs, bullet/ordered lists, code blocks, blockquotes,
 * bold, italic, strikethrough, inline code.
 *
 * Intentionally limited: no tables, no footnotes, no math. Images and
 * attachments are not representable in markdown and are silently omitted
 * when reading back (see getNoteContentAsMarkdown).
 */

import type { ProseMirrorNode, ProseMirrorMark } from '../markdown/prosemirror-to-yjs.js';

// ─────────────────────────────────────────────────────────────────────────────
// Inline parser
// ─────────────────────────────────────────────────────────────────────────────

/** Token produced by the inline lexer. */
type InlineToken =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'strike'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

function tokenizeInline(src: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let i = 0;

  while (i < src.length) {
    // Inline code: `text`
    if (src[i] === '`') {
      const end = src.indexOf('`', i + 1);
      if (end !== -1) {
        tokens.push({ kind: 'code', text: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Bold: **text**
    if (src.startsWith('**', i)) {
      const end = src.indexOf('**', i + 2);
      if (end !== -1) {
        tokens.push({ kind: 'bold', text: src.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }

    // Italic: *text* (but not ** which we handled above)
    if (src[i] === '*' && src[i + 1] !== '*') {
      const end = src.indexOf('*', i + 1);
      if (end !== -1 && src[end + 1] !== '*') {
        tokens.push({ kind: 'italic', text: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Strikethrough: ~~text~~
    if (src.startsWith('~~', i)) {
      const end = src.indexOf('~~', i + 2);
      if (end !== -1) {
        tokens.push({ kind: 'strike', text: src.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }

    // Link: [text](href)
    if (src[i] === '[') {
      const closeBracket = src.indexOf(']', i + 1);
      if (closeBracket !== -1 && src[closeBracket + 1] === '(') {
        const closeParen = src.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          tokens.push({
            kind: 'link',
            text: src.slice(i + 1, closeBracket),
            href: src.slice(closeBracket + 2, closeParen),
          });
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Plain text: accumulate until the next special character
    let j = i + 1;
    while (j < src.length) {
      if (src[j] === '`' || src[j] === '*' || src[j] === '~' || src[j] === '[') break;
      if (src.startsWith('**', j) || src.startsWith('~~', j)) break;
      j++;
    }
    tokens.push({ kind: 'text', text: src.slice(i, j) });
    i = j;
  }

  return tokens;
}

function inlineTokensToPmNodes(tokens: InlineToken[]): ProseMirrorNode[] {
  return tokens
    .filter((t) => t.text !== '')
    .map((t) => {
      const marks: ProseMirrorMark[] = [];
      if (t.kind === 'bold') marks.push({ type: 'bold' });
      if (t.kind === 'italic') marks.push({ type: 'italic' });
      if (t.kind === 'strike') marks.push({ type: 'strike' });
      if (t.kind === 'code') marks.push({ type: 'code' });
      if (t.kind === 'link') marks.push({ type: 'link', attrs: { href: t.href } });
      return {
        type: 'text',
        text: t.text,
        marks: marks.length > 0 ? marks : undefined,
      } satisfies ProseMirrorNode;
    });
}

function parseInline(text: string): ProseMirrorNode[] {
  if (!text) return [];
  const tokens = tokenizeInline(text);
  return inlineTokensToPmNodes(tokens);
}

// ─────────────────────────────────────────────────────────────────────────────
// Block parser
// ─────────────────────────────────────────────────────────────────────────────

function isBlockStart(line: string): boolean {
  return (
    /^#{1,6}\s/.test(line) ||
    line.startsWith('```') ||
    line.startsWith('> ') ||
    /^[-*+]\s/.test(line) ||
    /^\d+\.\s/.test(line) ||
    line.startsWith('---') ||
    line.trim() === ''
  );
}

/**
 * Convert a markdown string to a ProseMirror document JSON.
 * Zero external dependencies — safe to bundle in JavaScriptCore.
 */
export function simpleMarkdownToProsemirror(markdown: string): ProseMirrorNode {
  const lines = markdown.split('\n');
  const content: ProseMirrorNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines between blocks
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line.trim())) {
      content.push({ type: 'horizontalRule' });
      i++;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.*)/);
    if (headingMatch) {
      content.push({
        type: 'heading',
        attrs: { level: headingMatch[1].length },
        content: parseInline(headingMatch[2].trim()),
      });
      i++;
      continue;
    }

    // Fenced code block
    if (line.startsWith('```')) {
      const language = line.slice(3).trim() || null;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // consume closing ```
      content.push({
        type: 'codeBlock',
        attrs: { language },
        content: codeLines.length > 0 ? [{ type: 'text', text: codeLines.join('\n') }] : [],
      });
      continue;
    }

    // Blockquote
    if (line.startsWith('> ')) {
      const quoteText = line.slice(2);
      content.push({
        type: 'blockquote',
        content: [{ type: 'paragraph', content: parseInline(quoteText) }],
      });
      i++;
      continue;
    }

    // Bullet list
    if (/^[-*+]\s/.test(line)) {
      const items: ProseMirrorNode[] = [];
      while (i < lines.length && /^[-*+]\s/.test(lines[i])) {
        const text = lines[i].replace(/^[-*+]\s/, '');
        items.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: parseInline(text) }],
        });
        i++;
      }
      content.push({ type: 'bulletList', content: items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s/.test(line)) {
      const items: ProseMirrorNode[] = [];
      const startNum = parseInt(line.match(/^(\d+)\./)![1], 10);
      while (i < lines.length && /^\d+\.\s/.test(lines[i])) {
        const text = lines[i].replace(/^\d+\.\s/, '');
        items.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: parseInline(text) }],
        });
        i++;
      }
      content.push({ type: 'orderedList', attrs: { start: startNum }, content: items });
      continue;
    }

    // Paragraph: collect consecutive non-block lines
    const paraLines: string[] = [];
    while (i < lines.length && lines[i].trim() !== '' && !isBlockStart(lines[i])) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length > 0) {
      const text = paraLines.join(' ');
      const inline = parseInline(text);
      content.push({ type: 'paragraph', content: inline.length > 0 ? inline : undefined });
    }
  }

  // Ensure doc has at least one paragraph
  if (content.length === 0) {
    content.push({ type: 'paragraph' });
  }

  return { type: 'doc', content };
}
