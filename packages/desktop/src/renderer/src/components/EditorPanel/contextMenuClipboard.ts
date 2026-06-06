/**
 * Builds the clipboard payload for context-menu copy/cut.
 *
 * Expands the selection to include the hidden content of any collapsed heading
 * whose end is selected, clears the `collapsed` attribute so pasted content is
 * visible, and serializes to both HTML and (block-separated) plain text.
 *
 * @see extensions/collapsedHeadingRange.ts
 */

import { Editor } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';
import {
  expandRangeForCollapsedHeadings,
  uncollapseHeadingsInSlice,
} from './extensions/collapsedHeadingRange';

export interface ClipboardSerialization {
  html: string;
  plainText: string;
  /** Start of the (unchanged) range. */
  from: number;
  /** End of the range after expanding for collapsed headings. */
  to: number;
}

/**
 * Serialize `[from, to]` for the clipboard, expanding to include collapsed
 * content and clearing the `collapsed` attribute on copied headings.
 */
export function serializeRangeForClipboard(
  editor: Editor,
  from: number,
  to: number
): ClipboardSerialization {
  const { to: expandedTo } = expandRangeForCollapsedHeadings(editor.state.doc, from, to);
  const slice = uncollapseHeadingsInSlice(editor.state.doc.slice(from, expandedTo));
  const fragment = DOMSerializer.fromSchema(editor.schema).serializeFragment(slice.content);
  const div = document.createElement('div');
  div.appendChild(fragment);
  const html = div.innerHTML;
  // Blank line between blocks keeps multi-block (expanded) copies readable.
  const plainText = editor.state.doc.textBetween(from, expandedTo, '\n\n');
  return { html, plainText, from, to: expandedTo };
}
