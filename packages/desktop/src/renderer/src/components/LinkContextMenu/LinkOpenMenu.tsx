/**
 * LinkOpenMenu
 *
 * Context menu offering Open / Open in new tab / Open in new window for a
 * note or task link. `linkOpenMenuItems` returns the bare items so the editor
 * can splice them into its own menu.
 */

import React from 'react';
import { Menu, MenuItem } from '@mui/material';
import { getLinkOpenEntries, performLinkOpenAction, type LinkTarget } from './linkOpenActions';

interface ItemsOptions {
  target: LinkTarget;
  /** Navigate in place; when omitted, "Open" is not offered */
  onOpen?: ((target: LinkTarget) => void) | undefined;
  /** Called after an item is chosen (to close the menu) */
  onDone: () => void;
}

/** MUI Menu does not accept fragments, so this returns an array of keyed items. */
export function linkOpenMenuItems({ target, onOpen, onDone }: ItemsOptions): React.ReactElement[] {
  return getLinkOpenEntries({ canOpen: onOpen !== undefined }).map((entry) => (
    <MenuItem
      key={entry.action}
      onClick={(e) => {
        // Menus render in a portal but React events still bubble to the link's parents
        e.stopPropagation();
        onDone();
        void performLinkOpenAction(target, entry.action, onOpen);
      }}
    >
      {entry.label}
    </MenuItem>
  ));
}

interface LinkOpenMenuProps extends ItemsOptions {
  position: { top: number; left: number };
}

export function LinkOpenMenu({
  target,
  onOpen,
  onDone,
  position,
}: LinkOpenMenuProps): React.ReactElement {
  return (
    <Menu
      open
      onClose={onDone}
      anchorReference="anchorPosition"
      anchorPosition={position}
      onClick={(e) => {
        e.stopPropagation();
      }}
    >
      {linkOpenMenuItems({ target, onOpen, onDone })}
    </Menu>
  );
}
