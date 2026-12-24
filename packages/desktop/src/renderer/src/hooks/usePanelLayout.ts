/**
 * Hook for panel layout persistence and management.
 *
 * Manages panel sizes, sidebar visibility states, tooltip seen states,
 * and persists them to per-window state or global appState.
 */

import { useState, useEffect, useCallback } from 'react';
import { AppStateKey } from '@notecove/shared';

interface PanelLayoutState {
  initialPanelSizes: number[] | undefined;
  leftSidebarSizes: number[] | undefined;
  panelSizesLoaded: boolean;
  showLeftSidebar: boolean;
  setShowLeftSidebar: React.Dispatch<React.SetStateAction<boolean>>;
  showNotesListPanel: boolean;
  setShowNotesListPanel: React.Dispatch<React.SetStateAction<boolean>>;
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
  const [showLeftSidebar, setShowLeftSidebar] = useState(true);
  const [showNotesListPanel, setShowNotesListPanel] = useState(true);
  const [hasSeenLeftPaneTooltip, setHasSeenLeftPaneTooltip] = useState(false);
  const [hasSeenMiddlePaneTooltip, setHasSeenMiddlePaneTooltip] = useState(false);

  // Load saved panel layout - per-window state if windowId available, otherwise global appState
  useEffect(() => {
    const loadPanelLayout = async (): Promise<void> => {
      try {
        if (windowId) {
          const savedState = await window.electronAPI.windowState.getSavedState(windowId);
          if (savedState?.panelLayout) {
            const {
              panelSizes,
              leftSidebarSizes: sidebarSizes,
              showFolderPanel: folder,
            } = savedState.panelLayout;
            if (panelSizes) {
              setInitialPanelSizes(panelSizes);
            }
            if (sidebarSizes) {
              setLeftSidebarSizes(sidebarSizes);
            }
            if (folder !== undefined) {
              setShowLeftSidebar(folder);
            }
            return;
          }
        }

        const [
          panelSizesResult,
          leftSidebarResult,
          showFolderResult,
          showNotesListResult,
          hasSeenLeftPaneTooltipResult,
          hasSeenMiddlePaneTooltipResult,
        ] = await Promise.all([
          window.electronAPI.appState.get(AppStateKey.PanelSizes),
          window.electronAPI.appState.get(AppStateKey.LeftSidebarPanelSizes),
          window.electronAPI.appState.get(AppStateKey.ShowFolderPanel),
          window.electronAPI.appState.get(AppStateKey.ShowNotesListPanel),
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
          setShowLeftSidebar(showFolderResult === 'true');
        }
        if (showNotesListResult !== null) {
          setShowNotesListPanel(showNotesListResult === 'true');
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
        setPanelSizesLoaded(true);
      }
    };

    void loadPanelLayout();
  }, [windowId]);

  // Save left sidebar visibility
  useEffect(() => {
    if (!panelSizesLoaded) return;

    if (windowId) {
      void window.electronAPI.windowState.reportPanelLayout(windowId, {
        showFolderPanel: showLeftSidebar,
      });
    } else {
      void window.electronAPI.appState.set(AppStateKey.ShowFolderPanel, String(showLeftSidebar));
    }
  }, [showLeftSidebar, panelSizesLoaded, windowId]);

  // Save notes list panel visibility
  useEffect(() => {
    if (!panelSizesLoaded) return;

    void window.electronAPI.appState.set(
      AppStateKey.ShowNotesListPanel,
      String(showNotesListPanel)
    );
  }, [showNotesListPanel, panelSizesLoaded]);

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
  const leftPaneCollapsed = !showLeftSidebar;
  const middlePaneCollapsed = !showNotesListPanel;

  // Layout change handlers
  const handleLayoutChange = useCallback(
    (sizes: number[]): void => {
      if (windowId) {
        void window.electronAPI.windowState.reportPanelLayout(windowId, { panelSizes: sizes });
      } else {
        void window.electronAPI.appState.set(AppStateKey.PanelSizes, JSON.stringify(sizes));
      }
    },
    [windowId]
  );

  const handleLeftSidebarLayoutChange = useCallback(
    (sizes: number[]): void => {
      if (windowId) {
        void window.electronAPI.windowState.reportPanelLayout(windowId, {
          leftSidebarSizes: sizes,
        });
      } else {
        void window.electronAPI.appState.set(
          AppStateKey.LeftSidebarPanelSizes,
          JSON.stringify(sizes)
        );
      }
    },
    [windowId]
  );

  return {
    initialPanelSizes,
    leftSidebarSizes,
    panelSizesLoaded,
    showLeftSidebar,
    setShowLeftSidebar,
    showNotesListPanel,
    setShowNotesListPanel,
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
