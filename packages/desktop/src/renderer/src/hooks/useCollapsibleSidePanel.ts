/**
 * Shared behavior for the resizable side panel slot used by both
 * `EditorPanel` (comments/backlinks/attachments on a note) and
 * `TaskDetailPanel` (backlinks/attachments on a task): expand/collapse the
 * panel as its visibility changes, and persist its dragged size across
 * sessions under a single shared localStorage key.
 */

import { useEffect, useState } from 'react';
import { usePanelRef, type Layout, type PanelImperativeHandle } from 'react-resizable-panels';

const SIDE_PANEL_STORAGE_KEY = 'notecove-comment-panel-size';
const DEFAULT_SIDE_PANEL_SIZE = 40;

export interface CollapsibleSidePanel {
  panelRef: React.RefObject<PanelImperativeHandle | null>;
  savedSize: number;
  /** Pass to the surrounding `Group`'s `onLayoutChanged` to persist drags. */
  handleLayoutChanged: (layout: Layout) => void;
}

/**
 * @param isOpen Whether any content should currently occupy the side panel.
 * @param panelId The `Panel` id whose size to read out of `onLayoutChanged`'s layout map.
 * @param ready When false, skips the expand/collapse effect (e.g. while the
 *   surrounding `Group`/`Panel` hasn't mounted yet during a loading state).
 */
export function useCollapsibleSidePanel(
  isOpen: boolean,
  panelId: string,
  ready = true
): CollapsibleSidePanel {
  const panelRef = usePanelRef();
  const [savedSize, setSavedSize] = useState<number>(() => {
    const saved = localStorage.getItem(SIDE_PANEL_STORAGE_KEY);
    return saved ? parseFloat(saved) : DEFAULT_SIDE_PANEL_SIZE;
  });

  useEffect(() => {
    if (!ready) return;
    const panel = panelRef.current;
    if (!panel) return;
    if (isOpen) {
      panel.expand();
      panel.resize(`${savedSize}%`);
    } else {
      panel.collapse();
    }
  }, [isOpen, savedSize, ready, panelRef]);

  const handleLayoutChanged = (layout: Layout): void => {
    const sideSize = layout[panelId];
    if (sideSize && sideSize > 0) {
      setSavedSize(sideSize);
      localStorage.setItem(SIDE_PANEL_STORAGE_KEY, sideSize.toString());
    }
  };

  return { panelRef, savedSize, handleLayoutChanged };
}
