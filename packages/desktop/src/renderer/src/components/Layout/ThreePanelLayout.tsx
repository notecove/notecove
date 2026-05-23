/**
 * Three-Panel Layout Component
 *
 * Implements the main application layout with three resizable panels:
 * - Left: Folder/Tags navigation (25% default)
 * - Middle: Notes list (25% default)
 * - Right: Note editor (50% default)
 *
 * Panels can be collapsed via keyboard shortcuts. Collapsed panels
 * can be expanded by dragging the resize handle.
 */

import React, { useRef, useEffect } from 'react';
import {
  Panel,
  Group,
  Separator,
  type PanelImperativeHandle,
  type Layout,
} from 'react-resizable-panels';
import { Box, useTheme } from '@mui/material';

interface ThreePanelLayoutProps {
  leftPanel: React.ReactNode;
  middlePanel: React.ReactNode;
  rightPanel: React.ReactNode;
  onLayoutChange?: (sizes: number[]) => void;
  initialSizes?: number[] | undefined;
  /** Whether the left pane should be collapsed */
  leftPaneCollapsed?: boolean;
  /** Whether the middle pane should be collapsed */
  middlePaneCollapsed?: boolean;
}

export const ThreePanelLayout: React.FC<ThreePanelLayoutProps> = ({
  leftPanel,
  middlePanel,
  rightPanel,
  onLayoutChange,
  initialSizes,
  leftPaneCollapsed = false,
  middlePaneCollapsed = false,
}) => {
  const theme = useTheme();
  const leftPanelRef = useRef<PanelImperativeHandle | null>(null);
  const middlePanelRef = useRef<PanelImperativeHandle | null>(null);

  // Default sizes: [25, 25, 50]
  const leftSize = initialSizes?.[0] ?? 25;
  const middleSize = initialSizes?.[1] ?? 25;
  const rightSize = initialSizes?.[2] ?? 50;

  // v4 delivers layout as {[panelId]: percentage}; convert to number[] for
  // backward compatibility with usePanelLayout (which stores/restores number[]).
  const handleLayoutChanged = (layout: Layout): void => {
    if (onLayoutChange) {
      onLayoutChange([
        layout['left-panel'] ?? leftSize,
        layout['middle-panel'] ?? middleSize,
        layout['right-panel'] ?? rightSize,
      ]);
    }
  };

  // Handle left pane collapse/expand
  useEffect(() => {
    const panel = leftPanelRef.current;
    if (!panel) return;

    if (leftPaneCollapsed) {
      panel.collapse();
    } else {
      panel.expand();
    }
  }, [leftPaneCollapsed]);

  // Handle middle pane collapse/expand
  useEffect(() => {
    const panel = middlePanelRef.current;
    if (!panel) return;

    if (middlePaneCollapsed) {
      panel.collapse();
    } else {
      panel.expand();
    }
  }, [middlePaneCollapsed]);

  return (
    <Box
      sx={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <Group
        orientation="horizontal"
        defaultLayout={
          initialSizes
            ? {
                'left-panel': leftSize,
                'middle-panel': middleSize,
                'right-panel': rightSize,
              }
            : undefined
        }
        onLayoutChanged={handleLayoutChanged}
      >
        {/* Left Panel - Folder/Tags Navigation */}
        <Panel
          panelRef={leftPanelRef}
          id="left-panel"
          defaultSize="25"
          minSize="0"
          maxSize="40"
          collapsible={true}
          collapsedSize="0"
        >
          <Box
            component="nav"
            aria-label="Primary navigation"
            sx={{
              height: '100%',
              overflow: 'auto',
              borderRight: `1px solid ${theme.palette.divider}`,
              backgroundColor: theme.palette.background.default,
            }}
          >
            {leftPanel}
          </Box>
        </Panel>

        {/* Resize Handle */}
        <Separator>
          <Box
            sx={{
              width: '4px',
              height: '100%',
              backgroundColor: theme.palette.divider,
              cursor: 'col-resize',
              '&:hover': {
                backgroundColor: theme.palette.primary.main,
              },
              '&:active': {
                backgroundColor: theme.palette.primary.dark,
              },
            }}
          />
        </Separator>

        {/* Middle Panel - Notes List */}
        <Panel
          panelRef={middlePanelRef}
          id="middle-panel"
          defaultSize="25"
          minSize="0"
          maxSize="50"
          collapsible={true}
          collapsedSize="0"
        >
          <Box
            sx={{
              height: '100%',
              overflow: 'auto',
              borderRight: `1px solid ${theme.palette.divider}`,
              backgroundColor: theme.palette.background.paper,
            }}
          >
            {middlePanel}
          </Box>
        </Panel>

        {/* Resize Handle */}
        <Separator>
          <Box
            sx={{
              width: '4px',
              height: '100%',
              backgroundColor: theme.palette.divider,
              cursor: 'col-resize',
              '&:hover': {
                backgroundColor: theme.palette.primary.main,
              },
              '&:active': {
                backgroundColor: theme.palette.primary.dark,
              },
            }}
          />
        </Separator>

        {/* Right Panel - Editor */}
        <Panel id="right-panel" defaultSize="50" minSize="30">
          <Box
            component="main"
            id="main-editor"
            aria-label="Main editor"
            sx={{
              height: '100%',
              overflow: 'auto',
              backgroundColor: theme.palette.background.paper,
            }}
          >
            {rightPanel}
          </Box>
        </Panel>
      </Group>
    </Box>
  );
};
