/**
 * CollapsedHeadingClipboard Extension
 *
 * When copying (Cmd+C), a collapsed heading keeps its content hidden in the
 * document, so the default copy of just the heading line omits it. This
 * extension's `transformCopied` prop expands the copied slice to include the
 * hidden content of any collapsed heading whose end is selected, and clears the
 * `collapsed` attribute so the pasted content is visible.
 *
 * Keyboard cut (Cmd+X) deletion is handled separately in the CutLine extension
 * (a keydown keymap), which is reliable in Electron where `handleDOMEvents.cut`
 * is not (see WebLink.ts). Cut still routes through this `transformCopied` for
 * its clipboard payload; the expansion is idempotent once CutLine has widened
 * the selection.
 *
 * @see collapsedHeadingRange.ts
 * @see CutLine.ts
 */

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import {
  expandRangeForCollapsedHeadings,
  uncollapseHeadingsInSlice,
} from './collapsedHeadingRange';

const COLLAPSED_HEADING_CLIPBOARD_KEY = new PluginKey('collapsedHeadingClipboard');

export const CollapsedHeadingClipboard = Extension.create({
  name: 'collapsedHeadingClipboard',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: COLLAPSED_HEADING_CLIPBOARD_KEY,
        props: {
          transformCopied(slice, view) {
            const { from, to } = view.state.selection;
            const expanded = expandRangeForCollapsedHeadings(view.state.doc, from, to);
            const expandedSlice =
              expanded.to !== to ? view.state.doc.slice(from, expanded.to) : slice;
            return uncollapseHeadingsInSlice(expandedSlice);
          },
        },
      }),
    ];
  },
});
