/**
 * DateChip TipTap Extension
 *
 * Provides decoration for YYYY-MM-DD date patterns in the editor.
 * Dates are styled as chips and can be clicked to open a date picker.
 *
 * This uses a ProseMirror decoration plugin to identify and style dates
 * without modifying the document structure itself.
 */

import { Extension } from '@tiptap/react';
import { Plugin, PluginKey, TextSelection, type EditorState } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import {
  DATE_PATTERN,
  findDateMatches,
  findTimestampMatches,
} from '@notecove/shared/mention-utils';

// Re-export for use in tests and other extensions
export { DATE_PATTERN, findDateMatches, findTimestampMatches };

interface DateChipOptions {
  HTMLAttributes: Record<string, unknown>;
  onDateClick?: (date: string, from: number, to: number) => void;
}

const dateChipPluginKey = new PluginKey('dateChip');

export const DateChip = Extension.create<DateChipOptions>({
  name: 'dateChip',

  addKeyboardShortcuts() {
    return {
      ArrowLeft: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const range = findDateChipRangeAt(state, selection.from, 'left');
        if (range) {
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, range.from)));
          return true;
        }
        return false;
      },

      ArrowRight: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const range = findDateChipRangeAt(state, selection.from, 'right');
        if (range) {
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, range.to)));
          return true;
        }
        return false;
      },
    };
  },

  addOptions(): DateChipOptions {
    return {
      HTMLAttributes: {},
    };
  },

  addProseMirrorPlugins() {
    const options = this.options;

    return [
      new Plugin({
        key: dateChipPluginKey,
        state: {
          init(_, { doc }) {
            return findDates(doc);
          },
          apply(transaction, oldState) {
            // Recalculate decorations when document changes
            if (transaction.docChanged) {
              return findDates(transaction.doc);
            }
            // Map old decorations through the transaction
            return oldState.map(transaction.mapping, transaction.doc);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
          handleClick(_view, _pos, event) {
            // Check if click is on a date chip
            const target = event.target as HTMLElement;
            const dateEl = target.classList.contains('date-chip')
              ? target
              : target.closest('.date-chip');

            if (dateEl) {
              const date = dateEl.getAttribute('data-date');
              const from = parseInt(dateEl.getAttribute('data-from') ?? '0', 10);
              const to = parseInt(dateEl.getAttribute('data-to') ?? '0', 10);

              if (date && options.onDateClick) {
                options.onDateClick(date, from, to);
                return true;
              }
            }
            return false;
          },
        },
      }),
    ];
  },
});

/**
 * Find all dates and timestamps in the document and create decorations for them
 */
function findDates(doc: PMNode): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) {
      return;
    }

    // Skip text nodes that are inside links (dates/timestamps in URLs should not be chips)
    const hasLinkMark = node.marks.some((mark) => mark.type.name === 'link');
    if (hasLinkMark) {
      return;
    }

    const text = node.text;

    for (const match of findDateMatches(text)) {
      const from = pos + match.index;
      const to = from + match.date.length;

      decorations.push(
        Decoration.inline(from, to, {
          class: 'date-chip',
          'data-date': match.date,
          'data-from': String(from),
          'data-to': String(to),
          role: 'button',
          'aria-label': `Date: ${match.date}`,
          tabindex: '0',
        })
      );
    }

    for (const match of findTimestampMatches(text)) {
      const from = pos + match.index;
      const to = from + match.timestamp.length;

      decorations.push(
        Decoration.inline(from, to, {
          class: 'timestamp-chip',
          'data-timestamp': match.timestamp,
          'aria-label': `Timestamp: ${match.timestamp}`,
        })
      );
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Find a date or timestamp chip range at or containing the given document position.
 *
 * Walks the parent textblock's children by actual node size to compute correct
 * document positions in mixed-content paragraphs.
 *
 * direction='right': intercept if pos is at or inside chip (pos >= from && pos < to)
 * direction='left':  intercept if pos is at or inside chip (pos > from && pos <= to)
 */
function findDateChipRangeAt(
  state: EditorState,
  pos: number,
  direction: 'left' | 'right'
): { from: number; to: number } | null {
  const $pos = state.doc.resolve(pos);
  if (!$pos.parent.isTextblock) return null;

  const parentStart = $pos.start();
  let childOffset = 0;

  for (let i = 0; i < $pos.parent.childCount; i++) {
    const child = $pos.parent.child(i);
    if (child.isText && child.text) {
      const text = child.text;

      // Check date matches
      for (const match of findDateMatches(text)) {
        const from = parentStart + childOffset + match.index;
        const to = from + match.date.length;
        if (direction === 'right' && pos >= from && pos < to) return { from, to };
        if (direction === 'left' && pos > from && pos <= to) return { from, to };
      }

      // Check timestamp matches
      for (const match of findTimestampMatches(text)) {
        const from = parentStart + childOffset + match.index;
        const to = from + match.timestamp.length;
        if (direction === 'right' && pos >= from && pos < to) return { from, to };
        if (direction === 'left' && pos > from && pos <= to) return { from, to };
      }
    }
    childOffset += child.nodeSize;
  }
  return null;
}
