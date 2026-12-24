/**
 * NotesListPanel Context Menu Components
 *
 * Extracted from NotesListPanel.tsx for modularity.
 * Contains context menus for notes and tasks.
 */

import { type FC } from 'react';
import { Menu, MenuItem } from '@mui/material';
import { isElectron, IS_MAC } from '../../utils/platform';

const isMac = IS_MAC;

// ============================================================================
// Note Context Menu
// ============================================================================

interface NoteContextMenuProps {
  open: boolean;
  mouseX: number;
  mouseY: number;
  isRecentlyDeletedFolder: boolean;
  selectedCount: number; // 0 for single note, >0 for multi-select
  isPinned: boolean;
  onClose: () => void;
  onRestore: () => void;
  onPermanentDelete: () => void;
  onTogglePin: () => void;
  onDuplicate: () => void;
  onDuplicateTo: () => void;
  onMoveTo: () => void;
  onDelete: () => void;
  onExport: () => void;
  onOpenInNewWindow: () => void;
  onOpenInNewTab?: () => void;
  onCopyId: () => void;
  onCopyLink: () => void;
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
  onTogglePin,
  onDuplicate,
  onDuplicateTo,
  onMoveTo,
  onDelete,
  onExport,
  onOpenInNewWindow,
  onOpenInNewTab,
  onCopyId,
  onCopyLink,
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
          <MenuItem onClick={onOpenInNewWindow}>Open in new window</MenuItem>
        </>
      ) : (
        <>
          {selectedCount === 0 && (
            <MenuItem onClick={onTogglePin}>{isPinned ? 'Unpin' : 'Pin'}</MenuItem>
          )}
          {selectedCount === 0 && <MenuItem onClick={onDuplicate}>Duplicate</MenuItem>}
          {selectedCount === 0 && <MenuItem onClick={onDuplicateTo}>Duplicate to...</MenuItem>}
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
          {isMac && onOpenInNewTab && (
            <MenuItem onClick={onOpenInNewTab}>
              {selectedCount > 0 ? `Open ${selectedCount} notes in new tabs` : 'Open in new tab'}
            </MenuItem>
          )}
          <MenuItem onClick={onOpenInNewWindow}>
            {selectedCount > 0
              ? `Open ${selectedCount} notes in new windows`
              : 'Open in new window'}
          </MenuItem>
          {selectedCount === 0 && <MenuItem onClick={onCopyId}>Copy Note ID</MenuItem>}
          {selectedCount === 0 && <MenuItem onClick={onCopyLink}>Copy Note Link</MenuItem>}
        </>
      )}
    </Menu>
  );
};

// ============================================================================
// Task Context Menu
// ============================================================================

interface TaskContextMenuProps {
  open: boolean;
  mouseX: number;
  mouseY: number;
  isPinned: boolean;
  selectedCount: number; // 0 for single task, >0 for multi-select
  onClose: () => void;
  onTogglePin: () => void;
  onDuplicate?: () => void;
  onMoveTo: () => void;
  onMoveToProject: () => void;
  onDelete: () => void;
  onOpenInNewWindow: () => void;
  onOpenInNewTab?: () => void;
  onCopySlug: () => void;
  onCopyLink: () => void;
  /** When provided, renders a "Focus on subtree" item in the menu */
  onFocusSubtree?: () => void;
}

export const TaskContextMenu: FC<TaskContextMenuProps> = ({
  open,
  mouseX,
  mouseY,
  isPinned,
  selectedCount,
  onClose,
  onTogglePin,
  onDuplicate,
  onMoveTo,
  onMoveToProject,
  onDelete,
  onOpenInNewWindow,
  onOpenInNewTab,
  onCopySlug,
  onCopyLink,
  onFocusSubtree,
}) => {
  if (!open) return null;

  return (
    <Menu
      open={true}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={{ top: mouseY, left: mouseX }}
    >
      <MenuItem onClick={onTogglePin}>
        {selectedCount > 0
          ? `${isPinned ? 'Unpin' : 'Pin'} ${selectedCount} tasks`
          : isPinned
            ? 'Unpin'
            : 'Pin'}
      </MenuItem>
      {onDuplicate && (
        <MenuItem onClick={onDuplicate}>
          {selectedCount > 0 ? `Duplicate ${selectedCount} tasks` : 'Duplicate'}
        </MenuItem>
      )}
      <MenuItem onClick={onMoveTo}>
        {selectedCount > 0 ? `Move ${selectedCount} tasks to folder...` : 'Move to folder...'}
      </MenuItem>
      <MenuItem onClick={onMoveToProject}>
        {selectedCount > 0 ? `Move ${selectedCount} tasks to project...` : 'Move to project...'}
      </MenuItem>
      <MenuItem onClick={onDelete}>
        {selectedCount > 0 ? `Delete ${selectedCount} tasks` : 'Delete'}
      </MenuItem>
      {isMac && onOpenInNewTab && (
        <MenuItem onClick={onOpenInNewTab}>
          {selectedCount > 0 ? `Open ${selectedCount} tasks in new tabs` : 'Open in new tab'}
        </MenuItem>
      )}
      <MenuItem onClick={onOpenInNewWindow}>
        {selectedCount > 0 ? `Open ${selectedCount} tasks in new windows` : 'Open in new window'}
      </MenuItem>
      {selectedCount === 0 && <MenuItem onClick={onCopySlug}>Copy Task ID</MenuItem>}
      {selectedCount === 0 && <MenuItem onClick={onCopyLink}>Copy Task Link</MenuItem>}
      {onFocusSubtree && selectedCount === 0 && (
        <MenuItem onClick={onFocusSubtree}>Focus on subtree</MenuItem>
      )}
    </Menu>
  );
};
