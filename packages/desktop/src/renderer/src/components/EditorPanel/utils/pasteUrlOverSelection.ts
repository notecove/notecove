/**
 * Utility for handling paste of a URL over selected text.
 *
 * When text is selected and a URL is pasted, the selected text should become
 * a link (text preserved as display text, URL as href) with displayMode: 'link'
 * so it renders as a plain link rather than a chip or unfurl.
 */

import type { Editor } from '@tiptap/core';
import type { EditorView } from '@tiptap/pm/view';
import { isAllowedAppSchemeUrl } from '@notecove/shared';

/**
 * Check if a string is a single linkable URL (http/https or allowed app scheme).
 * Trims whitespace before checking.
 */
export function isUrl(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return /^https?:\/\/\S+$/.test(trimmed) || isAllowedAppSchemeUrl(trimmed);
}

/**
 * Apply a link mark to the current selection using ProseMirror view directly.
 * Used by handlePaste (editorProps) which only has access to the PM view.
 *
 * Returns true if the link was applied, false otherwise.
 */
export function applyLinkToSelectionFromView(view: EditorView, rawUrl: string): boolean {
  const { state } = view;
  const { selection } = state;

  if (selection.empty) return false;
  if (!isUrl(rawUrl)) return false;

  const url = rawUrl.trim();
  const linkMarkType = state.schema.marks['link'];
  if (!linkMarkType) return false;

  const mark = linkMarkType.create({ href: url, displayMode: 'link' });
  const tr = state.tr.addMark(selection.from, selection.to, mark);
  view.dispatch(tr);

  return true;
}

/**
 * Apply a link mark to the current selection with displayMode: 'link'.
 * Used by context menu paste which has access to the TipTap Editor instance.
 *
 * Returns true if the link was applied (selection was non-empty and URL was valid),
 * false otherwise.
 */
export function applyLinkToSelection(editor: Editor, rawUrl: string): boolean {
  const { state } = editor;
  const { selection } = state;

  // Only apply when there's a non-empty selection
  if (selection.empty) return false;

  // Validate the URL
  if (!isUrl(rawUrl)) return false;

  const url = rawUrl.trim();

  // Apply link mark with explicit displayMode: 'link' to prevent chip/unfurl
  editor.chain().focus().setMark('link', { href: url, displayMode: 'link' }).run();

  return true;
}
