/**
 * iOS DateChip Extension
 *
 * Decorates YYYY-MM-DD date patterns with date-chip styling.
 * Click handler integrates with native date picker.
 */

import { Extension } from '@tiptap/core';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findDateMatches, findTimestampMatches } from '../../mention-utils.js';
import { postToSwift } from '../swift-bridge.js';

// Date picker request tracking (shared with mention extension)
let datePickerRequestCounter = 0;
const datePickerCallbacks = new Map<string, { editor: any; position: number }>();

/**
 * Register a date picker callback
 */
export function registerDatePickerCallback(
  requestId: string,
  callback: { editor: any; position: number }
): void {
  datePickerCallbacks.set(requestId, callback);
}

/**
 * Get the next date picker request ID
 */
export function getNextDatePickerRequestId(): string {
  return `datepicker_${++datePickerRequestCounter}`;
}

/**
 * Handle date picker result from Swift
 */
export function handleDatePickerResult(requestId: string, selectedDate: string): void {
  console.log(`[iOSDateChip] handleDatePickerResult: requestId=${requestId}, date=${selectedDate}`);

  const callback = datePickerCallbacks.get(requestId);
  if (!callback) {
    console.warn(`[iOSDateChip] No callback found for requestId: ${requestId}`);
    return;
  }

  const { editor: view, position } = callback;

  // This is a ProseMirror view (from date chip click)
  // Find and replace the existing date
  const { state, dispatch } = view;
  const tr = state.tr;

  // Find the date chip at the stored position
  const $pos = state.doc.resolve(position);
  const textNode = $pos.parent.maybeChild($pos.index());

  if (textNode && textNode.isText) {
    const text = textNode.text || '';
    const nodeStart = position - $pos.parentOffset;
    const matches = findDateMatches(text);

    // Find the date at our position
    for (const match of matches) {
      const from = nodeStart + match.index;
      const to = from + match.date.length;

      if (position >= from && position <= to) {
        // Replace the old date with the new one
        tr.replaceWith(from, to, state.schema.text(selectedDate));
        dispatch(tr);
        console.log(
          `[iOSDateChip] Replaced date at ${from}-${to}: ${match.date} -> ${selectedDate}`
        );
        break;
      }
    }
  }

  // Clean up
  datePickerCallbacks.delete(requestId);
}

/**
 * Find and decorate date and timestamp patterns in the document
 */
function findAndDecorateDates(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) {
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
        })
      );
    }
  });

  return DecorationSet.create(doc, decorations);
}

/**
 * Handle clicks on date chips
 */
function handleDateChipClick(view: any, pos: number, event: MouseEvent) {
  const target = event.target as HTMLElement;
  if (!target.classList.contains('date-chip')) {
    return false;
  }

  const date = target.getAttribute('data-date');
  if (!date) {
    return false;
  }

  console.log(`[iOSDateChip] Clicked on date: ${date} at position ${pos}`);

  // Find the exact range of the date text in the document
  const { state } = view;
  const $pos = state.doc.resolve(pos);
  const textNode = $pos.parent.maybeChild($pos.index());

  if (!textNode || !textNode.isText) {
    console.warn('[iOSDateChip] Could not find text node at position');
    return false;
  }

  // Find the date pattern in the text node
  const text = textNode.text || '';
  const nodeStart = pos - $pos.parentOffset;
  const matches = findDateMatches(text);

  // Find which match we clicked on
  for (const match of matches) {
    const from = nodeStart + match.index;
    const to = from + match.date.length;

    if (pos >= from && pos <= to && match.date === date) {
      // Create a unique request ID
      const requestId = getNextDatePickerRequestId();

      // Store the callback with the range to replace
      datePickerCallbacks.set(requestId, {
        editor: view,
        position: from, // Store the start position for replacement
      });

      // Call Swift bridge to show date picker with current date
      postToSwift('showDatePicker', {
        date,
        requestId,
      });

      console.log(`[iOSDateChip] Showing date picker for: ${date} (requestId: ${requestId})`);
      break;
    }
  }

  event.preventDefault();
  return true;
}

/**
 * iOS DateChip Extension using ProseMirror decorations
 */
export const iOSDateChip = Extension.create({
  name: 'iOSDateChip',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('dateChip'),

        state: {
          init(_, { doc }) {
            return findAndDecorateDates(doc);
          },
          apply(tr, oldState) {
            // If document didn't change, keep decorations
            if (!tr.docChanged) {
              return oldState.map(tr.mapping, tr.doc);
            }
            // Document changed, rebuild decorations
            return findAndDecorateDates(tr.doc);
          },
        },

        props: {
          decorations(state) {
            return this.getState(state);
          },

          handleClick(view, pos, event) {
            return handleDateChipClick(view, pos, event);
          },
        },
      }),
    ];
  },
});
