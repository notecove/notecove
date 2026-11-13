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

import React, { useEffect, useState } from 'react';
import { Panel, Group, Separator, usePanelRef, type Layout } from 'react-resizable-panels';
import { Box, Tab, Tabs, useMediaQuery, useTheme } from '@mui/material';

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
  /** At narrow widths, a change in this value brings the editor back to the front */
  editorSignal?: unknown;
}

/** Below this CSS width (400% zoom on a 1280px window is 320px) panes stack instead of tiling */
const NARROW_QUERY = '(max-width:799.95px)';

type NarrowPane = 'left' | 'middle' | 'right';

export const ThreePanelLayout: React.FC<ThreePanelLayoutProps> = ({
  leftPanel,
  middlePanel,
  rightPanel,
  onLayoutChange,
  initialSizes,
  leftPaneCollapsed = false,
  middlePaneCollapsed = false,
  editorSignal,
}) => {
  const theme = useTheme();
  const narrow = useMediaQuery(NARROW_QUERY);
  const [narrowPane, setNarrowPane] = useState<NarrowPane>('right');

  useEffect(() => {
    setNarrowPane('right');
  }, [editorSignal]);
  const leftPanelRef = usePanelRef();
  const middlePanelRef = usePanelRef();

  // Default sizes: [25, 25, 50]
  const leftSize = initialSizes?.[0] ?? 25;
  const middleSize = initialSizes?.[1] ?? 25;
  const rightSize = initialSizes?.[2] ?? 50;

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
  }, [leftPaneCollapsed, leftPanelRef]);

  // Handle middle pane collapse/expand
  useEffect(() => {
    const panel = middlePanelRef.current;
    if (!panel) return;

    if (middlePaneCollapsed) {
      panel.collapse();
    } else {
      panel.expand();
    }
  }, [middlePaneCollapsed, middlePanelRef]);

  if (narrow) {
    const paneSx = (pane: NarrowPane, background: string) => ({
      flex: 1,
      minHeight: 0,
      overflow: 'auto',
      display: narrowPane === pane ? 'block' : 'none',
      backgroundColor: background,
    });
    return (
      <Box sx={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
        <Tabs
          value={narrowPane}
          onChange={(_e, value: NarrowPane) => {
            setNarrowPane(value);
          }}
          aria-label="Panes"
          variant="fullWidth"
          sx={{
            flex: '0 0 auto',
            minHeight: 40,
            borderBottom: `1px solid ${theme.palette.divider}`,
          }}
        >
          <Tab value="left" label="Folders" sx={{ minHeight: 40, minWidth: 0 }} />
          <Tab value="middle" label="Notes" sx={{ minHeight: 40, minWidth: 0 }} />
          <Tab value="right" label="Editor" sx={{ minHeight: 40, minWidth: 0 }} />
        </Tabs>
        <Box
          component="nav"
          aria-label="Primary navigation"
          sx={paneSx('left', theme.palette.background.default)}
        >
          {leftPanel}
        </Box>
        <Box sx={paneSx('middle', theme.palette.background.paper)}>{middlePanel}</Box>
        <Box
          component="main"
          id="main-editor"
          aria-label="Main editor"
          sx={paneSx('right', theme.palette.background.paper)}
        >
          {rightPanel}
        </Box>
      </Box>
    );
  }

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
          defaultSize={String(leftSize)}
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
          defaultSize={String(middleSize)}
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
        <Panel id="right-panel" defaultSize={String(rightSize)} minSize="30">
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
