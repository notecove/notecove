/**
 * taskUnfurlMenuItems
 *
 * Context menu items offering Unfurl/Collapse (for the right-clicked task
 * link occurrence) and Unfurl all/Collapse all (for every task link in the
 * note). Mirrors linkOpenMenuItems: a pure function of plain flags/callbacks,
 * so the editor can splice the items into its own menu and this stays
 * testable without a real editor instance. The caller computes isUnfurled/
 * anyUnfurled from the editor state and wires onToggle/onToggleAll to the
 * TaskLink plugin commands.
 */

import React from 'react';
import { MenuItem } from '@mui/material';

interface TaskUnfurlMenuItemsOptions {
  isUnfurled: boolean;
  anyUnfurled: boolean;
  onToggle: () => void;
  onToggleAll: () => void;
  onDone: () => void;
}

export function taskUnfurlMenuItems({
  isUnfurled,
  anyUnfurled,
  onToggle,
  onToggleAll,
  onDone,
}: TaskUnfurlMenuItemsOptions): React.ReactElement[] {
  return [
    <MenuItem
      key="toggle-unfurl"
      onClick={(e) => {
        e.stopPropagation();
        onDone();
        onToggle();
      }}
    >
      {isUnfurled ? 'Collapse unfurl' : 'Unfurl'}
    </MenuItem>,
    <MenuItem
      key="toggle-unfurl-all"
      onClick={(e) => {
        e.stopPropagation();
        onDone();
        onToggleAll();
      }}
    >
      {anyUnfurled ? 'Collapse all task links' : 'Unfurl all task links'}
    </MenuItem>,
  ];
}
