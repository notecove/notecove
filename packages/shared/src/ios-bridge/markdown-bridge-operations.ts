/**
 * Markdown bridge operations for iOS App Intents integration.
 *
 * Provides:
 * - replaceNoteContentWithMarkdown: replace full note content from a markdown string
 * - appendMarkdownToNote: append markdown content to an open note
 * - getNoteContentAsMarkdown: extract note content as a markdown string
 */

import * as Y from 'yjs';
import { openNotes } from './state.js';
import { uint8ArrayToBase64 } from './utils.js';
import {
  prosemirrorJsonToYXmlFragment,
  appendProsemirrorJsonToYXmlFragment,
  type ProseMirrorNode,
} from '../markdown/prosemirror-to-yjs.js';
import { simpleMarkdownToProsemirror } from './simple-markdown-to-prosemirror.js';
import { prosemirrorToMarkdown, type JSONContent } from '../utils/prosemirror-to-markdown.js';

// ─────────────────────────────────────────────────────────────────────────────
// Yjs fragment → ProseMirror JSON (for markdown extraction)
// ─────────────────────────────────────────────────────────────────────────────

function yjsFragmentToProsemirrorJson(fragment: Y.XmlFragment): JSONContent {
  const children: JSONContent[] = [];

  fragment.forEach((child) => {
    if (child instanceof Y.XmlElement) {
      const node = xmlElementToJsonContent(child);
      if (node !== null) children.push(node);
    }
  });

  return { type: 'doc', content: children };
}

function xmlElementToJsonContent(elem: Y.XmlElement): JSONContent | null {
  const tagName = elem.nodeName;
  const attrs = elem.getAttributes() as Record<string, unknown>;
  const children: JSONContent[] = [];

  elem.forEach((child) => {
    if (child instanceof Y.XmlText) {
      const node = xmlTextToJsonContent(child);
      if (node !== null) children.push(node);
    } else if (child instanceof Y.XmlElement) {
      const node = xmlElementToJsonContent(child);
      if (node !== null) children.push(node);
    }
  });

  switch (tagName) {
    case 'paragraph':
      return { type: 'paragraph', content: children.length > 0 ? children : undefined };
    case 'heading':
      return { type: 'heading', attrs: { level: attrs['level'] ?? 1 }, content: children };
    case 'bulletList':
      return { type: 'bulletList', content: children };
    case 'orderedList':
      return { type: 'orderedList', attrs: { start: attrs['start'] ?? 1 }, content: children };
    case 'taskList':
      return { type: 'taskList', content: children };
    case 'listItem':
      return { type: 'listItem', content: children };
    case 'taskItem':
      return { type: 'taskItem', attrs: { checked: attrs['checked'] ?? false }, content: children };
    case 'codeBlock':
      return {
        type: 'codeBlock',
        attrs: { language: attrs['language'] ?? null },
        content: children,
      };
    case 'blockquote':
      return { type: 'blockquote', content: children };
    case 'horizontalRule':
      return { type: 'horizontalRule' };
    case 'hardBreak':
      return { type: 'hardBreak' };
    default:
      // Unknown element (e.g. notecoveImage, embed) — skip in markdown representation
      return null;
  }
}

function xmlTextToJsonContent(xmlText: Y.XmlText): JSONContent | null {
  const text = xmlText.toString();
  if (text === null || text === undefined) return null;

  const rawAttrs = xmlText.getAttributes() as Record<string, unknown>;
  const marks: { type: string; attrs?: Record<string, unknown> }[] = [];

  if (rawAttrs['bold']) marks.push({ type: 'bold' });
  if (rawAttrs['italic']) marks.push({ type: 'italic' });
  if (rawAttrs['underline']) marks.push({ type: 'underline' });
  if (rawAttrs['strike']) marks.push({ type: 'strike' });
  if (rawAttrs['code']) marks.push({ type: 'code' });
  if (rawAttrs['link'] && rawAttrs['href']) {
    marks.push({ type: 'link', attrs: { href: rawAttrs['href'] } });
  }

  return {
    type: 'text',
    text,
    marks: marks.length > 0 ? marks : undefined,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Replace the full content of an open note with the given markdown string.
 *
 * Converts markdown → ProseMirror JSON → Y.XmlFragment, then returns the
 * Yjs update bytes as base64 for persisting to the log file.
 *
 * @param noteId The open note ID.
 * @param markdownText The markdown string to set as note content.
 * @returns { updateBase64 } for writing to the CRDT log file.
 */
export function replaceNoteContentWithMarkdown(
  noteId: string,
  markdownText: string
): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const pmJson = simpleMarkdownToProsemirror(markdownText);
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    prosemirrorJsonToYXmlFragment(pmJson, noteDoc.content);
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return { updateBase64: uint8ArrayToBase64(update) };
}

/**
 * Append markdown content to the end of an open note's content fragment.
 *
 * Converts markdown → ProseMirror JSON → Y.XmlFragment (append only, does
 * not clear existing content), then returns the Yjs update as base64.
 *
 * @param noteId The open note ID.
 * @param markdownText The markdown string to append.
 * @returns { updateBase64 } for writing to the CRDT log file.
 */
export function appendMarkdownToNote(
  noteId: string,
  markdownText: string
): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const pmJson = simpleMarkdownToProsemirror(markdownText);
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    appendProsemirrorJsonToYXmlFragment(pmJson, noteDoc.content);
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return { updateBase64: uint8ArrayToBase64(update) };
}

/**
 * Extract the content of an open note as a markdown string.
 *
 * Walks the Y.XmlFragment → ProseMirror JSON → markdown.
 * Embedded images and attachments are silently omitted.
 *
 * @param noteId The open note ID.
 * @returns Markdown string representation of the note content.
 */
export function getNoteContentAsMarkdown(noteId: string): string {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const pmJson = yjsFragmentToProsemirrorJson(noteDoc.content);
  return prosemirrorToMarkdown(pmJson);
}
