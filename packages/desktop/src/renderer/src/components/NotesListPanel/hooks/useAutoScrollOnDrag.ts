/**
 * useAutoScrollOnDrag
 *
 * Drives edge-based auto-scroll for the notes list while a react-dnd drag
 * is in progress.  When the cursor is within EDGE_ZONE px of the top or
 * bottom of the scroll container, the container scrolls continuously at a
 * speed proportional to how close the cursor is to the edge.
 *
 * The rAF loop starts once when dragging begins and stops when it ends.
 * The latest cursor position is read from a ref on each frame — we don't
 * restart the loop on every pointer-move event.
 */

import { useRef, useEffect, type RefObject } from 'react';
import { useDragLayer } from 'react-dnd';

const EDGE_ZONE = 60; // px from edge where scrolling activates
const MAX_SPEED = 14; // px per animation frame at full activation

export function useAutoScrollOnDrag(scrollRef: RefObject<HTMLElement | null>): void {
  const { isDragging, clientOffset } = useDragLayer((monitor) => ({
    isDragging: monitor.isDragging(),
    clientOffset: monitor.getClientOffset(),
  }));

  // Keep refs so the rAF loop always reads the latest values without restarting
  const isDraggingRef = useRef(isDragging);
  isDraggingRef.current = isDragging;
  const clientOffsetRef = useRef(clientOffset);
  clientOffsetRef.current = clientOffset;

  useEffect(() => {
    if (!isDragging) return;

    let frameId: number | null = null;

    function tick(): void {
      const el = scrollRef.current;
      const offset = clientOffsetRef.current;

      if (!el || !isDraggingRef.current || !offset) {
        frameId = null;
        return;
      }

      const rect = el.getBoundingClientRect();
      const y = offset.y;
      let delta = 0;

      if (y < rect.top + EDGE_ZONE) {
        // Near top edge — scroll up
        const ratio = 1 - (y - rect.top) / EDGE_ZONE;
        delta = -Math.round(MAX_SPEED * Math.max(0, Math.min(1, ratio)));
      } else if (y > rect.bottom - EDGE_ZONE) {
        // Near bottom edge — scroll down
        const ratio = (y - (rect.bottom - EDGE_ZONE)) / EDGE_ZONE;
        delta = Math.round(MAX_SPEED * Math.max(0, Math.min(1, ratio)));
      }

      if (delta !== 0) {
        el.scrollBy(0, delta);
      }

      frameId = requestAnimationFrame(tick);
    }

    frameId = requestAnimationFrame(tick);
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [isDragging, scrollRef]);
}
