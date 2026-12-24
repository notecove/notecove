/**
 * Plain-text bridge operations for iOS App Intents integration.
 *
 * These methods treat the input as raw text (no markdown syntax).
 * Paragraph breaks are created at blank lines (double newline); all other
 * text is wrapped in plain paragraph nodes without any inline formatting.
 *
 * Use these when the caller is Siri or a shortcut passing free-form text
 * that should not be interpreted as markdown.
 */

import * as Y from 'yjs';
import { openNotes } from './state.js';
import { uint8ArrayToBase64 } from './utils.js';
import {
  prosemirrorJsonToYXmlFragment,
  appendProsemirrorJsonToYXmlFragment,
  type ProseMirrorNode,
} from '../markdown/prosemirror-to-yjs.js';

// ─────────────────────────────────────────────────────────────────────────────
// Plain-text → ProseMirror JSON
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Convert raw text to a ProseMirror doc with one paragraph per blank-line-
 * separated block. Characters are not interpreted as markdown.
 */
function textToProsemirrorJson(text: string): ProseMirrorNode {
  const paragraphs = text
    .split(/\n\n+/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  const content: ProseMirrorNode[] =
    paragraphs.length > 0
      ? paragraphs.map((block) => ({
          type: 'paragraph',
          content: [{ type: 'text', text: block }],
        }))
      : [{ type: 'paragraph' }];

  return { type: 'doc', content };
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Replace the full content of an open note with the given plain text.
 *
 * Input is NOT interpreted as markdown. All text is wrapped in paragraph
 * nodes (blank lines separate paragraphs). Asterisks, `#`, etc. appear
 * literally in the output.
 *
 * @param noteId The open note ID.
 * @param text The plain text to set as note content.
 * @returns { updateBase64 } for writing to the CRDT log file.
 */
export function replaceNoteContentWithText(noteId: string, text: string): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const pmJson = textToProsemirrorJson(text);
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    prosemirrorJsonToYXmlFragment(pmJson, noteDoc.content);
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return { updateBase64: uint8ArrayToBase64(update) };
}

/**
 * Append plain text to the end of an open note's content fragment.
 *
 * Input is NOT interpreted as markdown. Blank lines separate paragraphs.
 *
 * @param noteId The open note ID.
 * @param text The plain text to append.
 * @returns { updateBase64 } for writing to the CRDT log file.
 */
export function appendTextToNote(noteId: string, text: string): { updateBase64: string } {
  const noteDoc = openNotes.get(noteId);
  if (!noteDoc) {
    throw new Error(`Note ${noteId} is not open`);
  }

  const pmJson = textToProsemirrorJson(text);
  const sv = Y.encodeStateVector(noteDoc.doc);

  noteDoc.doc.transact(() => {
    appendProsemirrorJsonToYXmlFragment(pmJson, noteDoc.content);
  });

  const update = Y.encodeStateAsUpdate(noteDoc.doc, sv);
  return { updateBase64: uint8ArrayToBase64(update) };
}
