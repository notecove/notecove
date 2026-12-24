/**
 * FileAttachmentContextMenu - Context menu for generic file attachments
 *
 * Actions:
 * - Export File (save to file system)
 * - Open with System App (default application)
 * - Delete File
 *
 * Opened via custom event when user right-clicks a file node.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { Menu, MenuItem, ListItemIcon, ListItemText, Divider } from '@mui/material';
import SaveAltIcon from '@mui/icons-material/SaveAlt';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import DeleteIcon from '@mui/icons-material/Delete';
import type { FileNodeAttrs } from './extensions/NotecoveFile';

/** Custom event name for opening the file context menu */
const FILE_CONTEXT_MENU_OPEN_EVENT = 'notecove:file-context-menu:open';

/** Data passed when opening the context menu */
interface FileContextMenuOpenEvent {
  mouseX: number;
  mouseY: number;
  attrs: FileNodeAttrs;
  itemType: 'note' | 'task';
  itemId: string;
  onUpdateAttrs: (attrs: Partial<FileNodeAttrs>) => void;
  onDelete: () => void;
}

/**
 * Helper to open the file context menu via custom event
 */
export function openFileContextMenu(data: FileContextMenuOpenEvent): void {
  const event = new CustomEvent(FILE_CONTEXT_MENU_OPEN_EVENT, { detail: data });
  window.dispatchEvent(event);
}

/**
 * FileAttachmentContextMenu component
 */
export function FileAttachmentContextMenu(): React.JSX.Element {
  const [anchorPosition, setAnchorPosition] = useState<{ top: number; left: number } | null>(null);
  const [currentData, setCurrentData] = useState<FileContextMenuOpenEvent | null>(null);

  useEffect(() => {
    const handleOpen = (e: Event): void => {
      const customEvent = e as CustomEvent<FileContextMenuOpenEvent>;
      const data = customEvent.detail;
      setAnchorPosition({ top: data.mouseY, left: data.mouseX });
      setCurrentData(data);
    };

    window.addEventListener(FILE_CONTEXT_MENU_OPEN_EVENT, handleOpen);
    return () => {
      window.removeEventListener(FILE_CONTEXT_MENU_OPEN_EVENT, handleOpen);
    };
  }, []);

  const handleClose = useCallback(() => {
    setAnchorPosition(null);
    setCurrentData(null);
  }, []);

  const handleExport = useCallback(async () => {
    if (!currentData) return;
    try {
      const { attrs, itemType, itemId } = currentData;
      if (!attrs.attachmentId || !attrs.sdId) return;
      const success = await window.electronAPI.attachment.exportFile(
        itemType,
        itemId,
        attrs.sdId,
        attrs.attachmentId
      );
      if (!success) {
        window.alert('Could not export file: file not found on disk.');
      }
    } catch (error) {
      console.error('[FileAttachmentContextMenu] Export error:', error);
    }
    handleClose();
  }, [currentData, handleClose]);

  const handleOpenWith = useCallback(async () => {
    if (!currentData) return;
    try {
      const { attrs, itemType, itemId } = currentData;
      if (!attrs.attachmentId || !attrs.sdId) return;
      const filePath = await window.electronAPI.attachment.getFilePath(
        itemType,
        itemId,
        attrs.sdId,
        attrs.attachmentId
      );
      if (!filePath) {
        window.alert('Could not open file: file not found on disk.');
      } else {
        const err = await window.electronAPI.shell.openPath(filePath);
        if (err) {
          window.alert(`Could not open file: ${err}`);
        }
      }
    } catch (error) {
      console.error('[FileAttachmentContextMenu] Open error:', error);
    }
    handleClose();
  }, [currentData, handleClose]);

  const handleDelete = useCallback(() => {
    if (!currentData) return;
    currentData.onDelete();
    handleClose();
  }, [currentData, handleClose]);

  const isMenuOpen = Boolean(anchorPosition);

  return (
    <Menu
      open={isMenuOpen}
      onClose={handleClose}
      anchorReference="anchorPosition"
      anchorPosition={anchorPosition ?? { top: 0, left: 0 }}
      slotProps={{ list: { 'aria-label': 'File attachment context menu' } }}
    >
      <MenuItem onClick={() => void handleExport()}>
        <ListItemIcon>
          <SaveAltIcon fontSize="small" />
        </ListItemIcon>
        <ListItemText>Export File...</ListItemText>
      </MenuItem>

      <MenuItem onClick={() => void handleOpenWith()}>
        <ListItemIcon>
          <OpenInNewIcon fontSize="small" />
        </ListItemIcon>
        <ListItemText>Open with System App</ListItemText>
      </MenuItem>

      <Divider />

      <MenuItem onClick={handleDelete}>
        <ListItemIcon>
          <DeleteIcon fontSize="small" color="error" />
        </ListItemIcon>
        <ListItemText slotProps={{ primary: { color: 'error' } }}>Delete File</ListItemText>
      </MenuItem>
    </Menu>
  );
}
