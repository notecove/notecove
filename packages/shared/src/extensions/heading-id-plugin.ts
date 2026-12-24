/**
 * Shared ProseMirror plugin that auto-assigns stable heading ids (h_XXXXXXXX
 * format) to any heading node that doesn't already carry a valid one.
 *
 * Used by both the desktop and iOS CollapsibleHeading extensions so the
 * assignment logic lives in one place instead of being duplicated per
 * platform.
 */

import { Plugin, PluginKey } from '@tiptap/pm/state';
import { generateHeadingId, isValidHeadingId } from '../utils/heading-extractor.js';

export function createHeadingIdPlugin(): Plugin {
  return new Plugin({
    key: new PluginKey('headingIdPlugin'),
    appendTransaction: (transactions, _oldState, newState) => {
      // Only process if there were actual document changes
      const hasDocChanges = transactions.some((tr) => tr.docChanged);
      if (!hasDocChanges) {
        return null;
      }

      let tr = newState.tr;
      let modified = false;

      // Find all headings without valid IDs
      newState.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
          const currentId = node.attrs['id'] as string | null;
          if (!currentId || !isValidHeadingId(currentId)) {
            // Generate and assign a new ID
            const newId = generateHeadingId();
            tr = tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              id: newId,
            });
            modified = true;
          }
        }
        return true; // Continue traversal
      });

      return modified ? tr : null;
    },
  });
}
