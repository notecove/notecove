/**
 * Hook to scroll the editor to a comment mark and highlight it.
 *
 * When a comment thread is selected in the CommentPanel, this hook:
 * 1. Finds the matching commentMark element(s) by data-thread-id
 * 2. Scrolls the first one into view
 * 3. Adds .comment-active class for visual highlighting
 * 4. Cleans up highlighting when selection changes or clears
 */

import { useEffect } from 'react';
import type React from 'react';

export function useScrollToCommentMark(
  selectedThreadId: string | null | undefined,
  containerRef: React.RefObject<HTMLDivElement | null>
): void {
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !selectedThreadId) {
      // Clear any previous highlights when deselecting
      if (container) {
        container.querySelectorAll('.comment-active').forEach((el) => {
          el.classList.remove('comment-active');
        });
      }
      return;
    }

    // Small delay to ensure DOM has updated (matches CommentPanel's scroll pattern)
    const timer = setTimeout(() => {
      // Remove previous highlights
      container.querySelectorAll('.comment-active').forEach((el) => {
        el.classList.remove('comment-active');
      });

      // Find all spans for this thread (a mark may span multiple elements)
      const elements = container.querySelectorAll(
        `[data-thread-id="${selectedThreadId}"]`
      );

      if (elements.length === 0) return;

      // Scroll the first element into view
      elements[0]!.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

      // Highlight all matching elements
      elements.forEach((el) => {
        el.classList.add('comment-active');
      });
    }, 50);

    return () => {
      clearTimeout(timer);
    };
  }, [selectedThreadId, containerRef]);
}
