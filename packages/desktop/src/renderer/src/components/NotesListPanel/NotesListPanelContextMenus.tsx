/**
 * NotesListPanel Context Menu Components
 *
 * Extracted from NotesListPanel.tsx for modularity.
 * Contains context menus for notes and tasks.
 */

import { type FC } from 'react';
import { Menu, MenuItem } from '@mui/material';
import { isElectron } from '../../utils/platform';

// ============================================================================
// Note Context Menu
// ============================================================================

export interface NoteContextMenuProps {
  open: boolean;
  mouseX: number;
  mouseY: number;
  isRecentlyDeletedFolder: boolean;
  selectedCount: number; // 0 for single note, >0 for multi-select
  isPinned: boolean;
  onClose: () => void;
  onRestore: () => void;
  onPermanentDelete: () => void;
  onNewNote: () => void;
  onTogglePin: () => void;
  onDuplicate: () => void;
  onDuplicateTo: () => void;
  onNoteInfo: () => void;
  onMoveTo: () => void;
  onDelete: () => void;
  onExport: () => void;
}

export const NoteContextMenu: FC<NoteContextMenuProps> = ({
  open,
  mouseX,
  mouseY,
  isRecentlyDeletedFolder,
  selectedCount,
  isPinned,
  onClose,
  onRestore,
  onPermanentDelete,
  onNewNote,
  onTogglePin,
  onDuplicate,
  onDuplicateTo,
  onNoteInfo,
  onMoveTo,
  onDelete,
  onExport,
}) => {
  if (!open) return null;

  return (
    <Menu
      open={true}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={{ top: mouseY, left: mouseX }}
    >
      {isRecentlyDeletedFolder ? (
        <>
          <MenuItem onClick={onRestore}>Restore</MenuItem>
          <MenuItem onClick={onPermanentDelete}>Delete Permanently</MenuItem>
        </>
      ) : (
        <>
          <MenuItem onClick={onNewNote} disabled={isRecentlyDeletedFolder}>
            New Note
          </MenuItem>
          {selectedCount === 0 && (
            <MenuItem onClick={onTogglePin}>{isPinned ? 'Unpin' : 'Pin'}</MenuItem>
          )}
          {selectedCount === 0 && <MenuItem onClick={onDuplicate}>Duplicate</MenuItem>}
          {selectedCount === 0 && <MenuItem onClick={onDuplicateTo}>Duplicate to...</MenuItem>}
          {/* Note Info is only available in Electron (requires window API) */}
          {selectedCount === 0 && isElectron() && (
            <MenuItem onClick={onNoteInfo}>Note Info</MenuItem>
          )}
          <MenuItem onClick={onMoveTo}>
            {selectedCount > 0 ? `Move ${selectedCount} notes to...` : 'Move to...'}
          </MenuItem>
          <MenuItem onClick={onDelete}>
            {selectedCount > 0 ? `Delete ${selectedCount} notes` : 'Delete'}
          </MenuItem>
          {/* Export is only available in Electron (requires file save dialog) */}
          {isElectron() && (
            <MenuItem onClick={onExport}>
              {selectedCount > 0
                ? `Export ${selectedCount} notes to Markdown`
                : 'Export to Markdown'}
            </MenuItem>
          )}
        </>
      )}
    </Menu>
  );
};

// ============================================================================
// Task Context Menu
// ============================================================================

export interface TaskContextMenuProps {
  open: boolean;
  mouseX: number;
  mouseY: number;
  onClose: () => void;
  onMoveTo: () => void;
  onDelete: () => void;
}

export const TaskContextMenu: FC<TaskContextMenuProps> = ({
  open,
  mouseX,
  mouseY,
  onClose,
  onMoveTo,
  onDelete,
}) => {
  if (!open) return null;

  return (
    <Menu
      open={true}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={{ top: mouseY, left: mouseX }}
    >
      <MenuItem onClick={onMoveTo}>Move to...</MenuItem>
      <MenuItem onClick={onDelete}>Delete</MenuItem>
    </Menu>
  );
};
