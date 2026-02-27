/**
 * Hook for panel layout persistence and management.
 *
 * Manages panel sizes, sidebar visibility states, tooltip seen states,
 * and persists them to per-window state or global appState.
 */

import { useState, useEffect } from 'react';
import { AppStateKey } from '@notecove/shared';

export interface PanelLayoutState {
  initialPanelSizes: number[] | undefined;
  leftSidebarSizes: number[] | undefined;
  panelSizesLoaded: boolean;
  showFolderPanel: boolean;
  setShowFolderPanel: React.Dispatch<React.SetStateAction<boolean>>;
  showTagPanel: boolean;
  setShowTagPanel: React.Dispatch<React.SetStateAction<boolean>>;
  showNotesListPanel: boolean;
  setShowNotesListPanel: React.Dispatch<React.SetStateAction<boolean>>;
  lastVisibleLeftPanels: { folder: boolean; tags: boolean };
  setLastVisibleLeftPanels: React.Dispatch<
    React.SetStateAction<{ folder: boolean; tags: boolean }>
  >;
  hasSeenLeftPaneTooltip: boolean;
  setHasSeenLeftPaneTooltip: React.Dispatch<React.SetStateAction<boolean>>;
  hasSeenMiddlePaneTooltip: boolean;
  setHasSeenMiddlePaneTooltip: React.Dispatch<React.SetStateAction<boolean>>;
  leftPaneCollapsed: boolean;
  middlePaneCollapsed: boolean;
  handleLayoutChange: (sizes: number[]) => void;
  handleLeftSidebarLayoutChange: (sizes: number[]) => void;
}

export function usePanelLayout(windowId: string | null | undefined): PanelLayoutState {
  const [initialPanelSizes, setInitialPanelSizes] = useState<number[] | undefined>(undefined);
  const [leftSidebarSizes, setLeftSidebarSizes] = useState<number[] | undefined>(undefined);
  const [panelSizesLoaded, setPanelSizesLoaded] = useState(false);
  const [showFolderPanel, setShowFolderPanel] = useState(true);
  const [showTagPanel, setShowTagPanel] = useState(true);
  const [lastVisibleLeftPanels, setLastVisibleLeftPanels] = useState<{
    folder: boolean;
    tags: boolean;
  }>({ folder: true, tags: true });
  const [showNotesListPanel, setShowNotesListPanel] = useState(true);
  const [hasSeenLeftPaneTooltip, setHasSeenLeftPaneTooltip] = useState(false);
  const [hasSeenMiddlePaneTooltip, setHasSeenMiddlePaneTooltip] = useState(false);

  // Load saved panel layout - per-window state if windowId available, otherwise global appState
  useEffect(() => {
    const loadPanelLayout = async (): Promise<void> => {
      try {
        // Try per-window state first if we have a windowId (restored window)
        if (windowId) {
          const savedState = await window.electronAPI.windowState.getSavedState(windowId);
          if (savedState?.panelLayout) {
            const {
              panelSizes,
              leftSidebarSizes: sidebarSizes,
              showFolderPanel: folder,
              showTagPanel: tag,
            } = savedState.panelLayout;
            if (panelSizes) {
              setInitialPanelSizes(panelSizes);
            }
            if (sidebarSizes) {
              setLeftSidebarSizes(sidebarSizes);
            }
            if (folder !== undefined) {
              setShowFolderPanel(folder);
            }
            if (tag !== undefined) {
              setShowTagPanel(tag);
            }
            return; // Loaded from per-window state, done
          }
        }

        // Fall back to global appState for windows without windowId or no per-window state
        const [
          panelSizesResult,
          leftSidebarResult,
          showFolderResult,
          showTagResult,
          showNotesListResult,
          lastVisibleLeftPanelsResult,
          hasSeenLeftPaneTooltipResult,
          hasSeenMiddlePaneTooltipResult,
        ] = await Promise.all([
          window.electronAPI.appState.get(AppStateKey.PanelSizes),
          window.electronAPI.appState.get(AppStateKey.LeftSidebarPanelSizes),
          window.electronAPI.appState.get(AppStateKey.ShowFolderPanel),
          window.electronAPI.appState.get(AppStateKey.ShowTagPanel),
          window.electronAPI.appState.get(AppStateKey.ShowNotesListPanel),
          window.electronAPI.appState.get(AppStateKey.LastVisibleLeftPanels),
          window.electronAPI.appState.get(AppStateKey.HasSeenLeftPaneTooltip),
          window.electronAPI.appState.get(AppStateKey.HasSeenMiddlePaneTooltip),
        ]);

        if (panelSizesResult) {
          const sizes = JSON.parse(panelSizesResult) as number[];
          setInitialPanelSizes(sizes);
        }
        if (leftSidebarResult) {
          const sizes = JSON.parse(leftSidebarResult) as number[];
          setLeftSidebarSizes(sizes);
        }
        if (showFolderResult !== null) {
          setShowFolderPanel(showFolderResult === 'true');
        }
        if (showTagResult !== null) {
          setShowTagPanel(showTagResult === 'true');
        }
        if (showNotesListResult !== null) {
          setShowNotesListPanel(showNotesListResult === 'true');
        }
        if (lastVisibleLeftPanelsResult) {
          try {
            const parsed = JSON.parse(lastVisibleLeftPanelsResult) as {
              folder: boolean;
              tags: boolean;
            };
            setLastVisibleLeftPanels(parsed);
          } catch {
            // Ignore invalid JSON
          }
        }
        if (hasSeenLeftPaneTooltipResult !== null) {
          setHasSeenLeftPaneTooltip(hasSeenLeftPaneTooltipResult === 'true');
        }
        if (hasSeenMiddlePaneTooltipResult !== null) {
          setHasSeenMiddlePaneTooltip(hasSeenMiddlePaneTooltipResult === 'true');
        }
      } catch (error: unknown) {
        console.error(
          'Failed to load panel layout:',
          error instanceof Error ? error.message : String(error)
        );
      } finally {
        // Always mark as loaded so UI can render (with defaults if load failed)
        setPanelSizesLoaded(true);
      }
    };

    void loadPanelLayout();
  }, [windowId]);

  // Save panel visibility changes - per-window if windowId available, otherwise global appState
  useEffect(() => {
    if (!panelSizesLoaded) return;

    if (windowId) {
      void window.electronAPI.windowState.reportPanelLayout(windowId, { showFolderPanel });
    } else {
      void window.electronAPI.appState.set(AppStateKey.ShowFolderPanel, String(showFolderPanel));
    }
  }, [showFolderPanel, panelSizesLoaded, windowId]);

  useEffect(() => {
    if (!panelSizesLoaded) return;

    if (windowId) {
      void window.electronAPI.windowState.reportPanelLayout(windowId, { showTagPanel });
    } else {
      void window.electronAPI.appState.set(AppStateKey.ShowTagPanel, String(showTagPanel));
    }
  }, [showTagPanel, panelSizesLoaded, windowId]);

  // Save notes list panel visibility
  useEffect(() => {
    if (!panelSizesLoaded) return;

    void window.electronAPI.appState.set(
      AppStateKey.ShowNotesListPanel,
      String(showNotesListPanel)
    );
  }, [showNotesListPanel, panelSizesLoaded]);

  // Save last visible left panels state
  useEffect(() => {
    if (!panelSizesLoaded) return;

    void window.electronAPI.appState.set(
      AppStateKey.LastVisibleLeftPanels,
      JSON.stringify(lastVisibleLeftPanels)
    );
  }, [lastVisibleLeftPanels, panelSizesLoaded]);

  // Save tooltip seen states
  useEffect(() => {
    if (!panelSizesLoaded) return;

    void window.electronAPI.appState.set(
      AppStateKey.HasSeenLeftPaneTooltip,
      String(hasSeenLeftPaneTooltip)
    );
  }, [hasSeenLeftPaneTooltip, panelSizesLoaded]);

  useEffect(() => {
    if (!panelSizesLoaded) return;

    void window.electronAPI.appState.set(
      AppStateKey.HasSeenMiddlePaneTooltip,
      String(hasSeenMiddlePaneTooltip)
    );
  }, [hasSeenMiddlePaneTooltip, panelSizesLoaded]);

  // Derived state
  const leftPaneCollapsed = !showFolderPanel && !showTagPanel;
  const middlePaneCollapsed = !showNotesListPanel;

  // Layout change handlers
  const handleLayoutChange = (sizes: number[]): void => {
    if (windowId) {
      void window.electronAPI.windowState.reportPanelLayout(windowId, { panelSizes: sizes });
    } else {
      void window.electronAPI.appState.set(AppStateKey.PanelSizes, JSON.stringify(sizes));
    }
  };

  const handleLeftSidebarLayoutChange = (sizes: number[]): void => {
    if (windowId) {
      void window.electronAPI.windowState.reportPanelLayout(windowId, { leftSidebarSizes: sizes });
    } else {
      void window.electronAPI.appState.set(
        AppStateKey.LeftSidebarPanelSizes,
        JSON.stringify(sizes)
      );
    }
  };

  return {
    initialPanelSizes,
    leftSidebarSizes,
    panelSizesLoaded,
    showFolderPanel,
    setShowFolderPanel,
    showTagPanel,
    setShowTagPanel,
    showNotesListPanel,
    setShowNotesListPanel,
    lastVisibleLeftPanels,
    setLastVisibleLeftPanels,
    hasSeenLeftPaneTooltip,
    setHasSeenLeftPaneTooltip,
    hasSeenMiddlePaneTooltip,
    setHasSeenMiddlePaneTooltip,
    leftPaneCollapsed,
    middlePaneCollapsed,
    handleLayoutChange,
    handleLeftSidebarLayoutChange,
  };
}
