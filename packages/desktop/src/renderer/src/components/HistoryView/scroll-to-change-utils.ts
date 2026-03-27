/**
 * Utilities for scroll-to-change feature in the history preview pane.
 *
 * Compares two JSONContent document trees at the paragraph level to find
 * where the first change occurred, enabling scroll-to-change behavior.
 */

import type { JSONContent } from './HistoryDocRenderer';

/**
 * Find the index of the first top-level content node that differs between
 * two document states. Returns -1 if the documents are identical.
 *
 * @param prev - Previous document state (null if this is the first load)
 * @param curr - Current document state
 * @returns Index of the first changed paragraph, or -1 if identical
 */
export function findFirstChangedParagraph(
  prev: JSONContent | null | undefined,
  curr: JSONContent | null | undefined
): number {
  const prevContent = prev?.content ?? [];
  const currContent = curr?.content ?? [];

  // If previous is null/empty and current has content, change is at index 0
  if (prevContent.length === 0 && currContent.length > 0) return 0;
  if (prevContent.length === 0 && currContent.length === 0) return -1;

  const maxLen = Math.max(prevContent.length, currContent.length);

  for (let i = 0; i < maxLen; i++) {
    const a = prevContent[i];
    const b = currContent[i];

    // One side ran out of paragraphs
    if (!a || !b) return i;

    // Compare by JSON serialization (handles nested content)
    if (JSON.stringify(a) !== JSON.stringify(b)) return i;
  }

  return -1;
}
