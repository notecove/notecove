/**
 * FolderTree Context Menu Components
 *
 * Extracted from FolderTree.tsx for modularity.
 * Contains all context menu components used in the folder tree.
 */

import { type FC } from 'react';
import { Menu, MenuItem } from '@mui/material';

// ============================================================================
// Folder Context Menu
// ============================================================================

interface FolderContextMenuProps {
  anchorEl: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  onRename: () => void;
  onMoveToTopLevel: () => void;
  onMoveTo: () => void;
  onDelete: () => void;
  onCopyId: () => void;
  onCopyLink: () => void;
}

export const FolderContextMenu: FC<FolderContextMenuProps> = ({
  anchorEl,
  open,
  onClose,
  onRename,
  onMoveToTopLevel,
  onMoveTo,
  onDelete,
  onCopyId,
  onCopyLink,
}) => {
  return (
    <Menu open={open} onClose={onClose} anchorEl={anchorEl}>
      <MenuItem onClick={onRename}>Rename</MenuItem>
      <MenuItem onClick={onMoveTo}>Move to...</MenuItem>
      <MenuItem onClick={onMoveToTopLevel}>Move to Top Level</MenuItem>
      <MenuItem onClick={onDelete}>Delete</MenuItem>
      <MenuItem onClick={onCopyId}>Copy Folder ID</MenuItem>
      <MenuItem onClick={onCopyLink}>Copy Folder Link</MenuItem>
    </Menu>
  );
};

// ============================================================================
// Trash Context Menu
// ============================================================================

interface TrashContextMenuProps {
  anchorEl: HTMLElement | null;
  open: boolean;
  itemCount: number;
  onClose: () => void;
  onEmptyTrash: () => void;
}

export const TrashContextMenu: FC<TrashContextMenuProps> = ({
  anchorEl,
  open,
  itemCount,
  onClose,
  onEmptyTrash,
}) => {
  return (
    <Menu open={open} onClose={onClose} anchorEl={anchorEl}>
      <MenuItem onClick={onEmptyTrash} disabled={itemCount === 0}>
        Empty Trash{itemCount === 0 ? '' : ` (${itemCount})`}
      </MenuItem>
    </Menu>
  );
};

// ============================================================================
// SD (Storage Directory) Context Menu
// ============================================================================

interface SDContextMenuProps {
  anchorEl: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  onRename: () => void;
  /** True for an unlocked, encrypted, password-mode storage space */
  lockable: boolean;
  onLock: () => void;
}

export const SDContextMenu: FC<SDContextMenuProps> = ({
  anchorEl,
  open,
  onClose,
  onRename,
  lockable,
  onLock,
}) => {
  return (
    <Menu open={open} onClose={onClose} anchorEl={anchorEl}>
      <MenuItem onClick={onRename}>Rename</MenuItem>
      {lockable && <MenuItem onClick={onLock}>Lock</MenuItem>}
    </Menu>
  );
};
