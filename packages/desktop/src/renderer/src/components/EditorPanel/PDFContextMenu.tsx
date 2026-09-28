/**
 * PDFContextMenu - Context menu for PDF attachments
 *
 * Provides actions:
 * - Export PDF (save to file system)
 * - Open in System Viewer (default PDF viewer)
 * - Edit Properties (filename)
 * - Delete PDF
 *
 * Opened via custom event when user right-clicks a PDF node.
 *
 * @see plans/task-attachments/PLAN.md Phase 2.5
 */

import React, { useState, useEffect, useCallback } from 'react';
import { Menu, MenuItem, ListItemIcon, ListItemText, Divider } from '@mui/material';
import SaveAltIcon from '@mui/icons-material/SaveAlt';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import RefreshIcon from '@mui/icons-material/Refresh';
import SettingsIcon from '@mui/icons-material/Settings';
import DeleteIcon from '@mui/icons-material/Delete';
import type { PDFNodeAttrs } from './extensions/PDF';
import { PDFPropertiesDialog } from './PDFPropertiesDialog';

/** Custom event name for opening the PDF context menu */
const PDF_CONTEXT_MENU_OPEN_EVENT = 'notecove:pdf-context-menu:open';

/** Data passed when opening the context menu */
interface PDFContextMenuOpenEvent {
  /** Mouse position for menu anchor */
  mouseX: number;
  mouseY: number;
  /** PDF node attributes */
  attrs: PDFNodeAttrs;
  /** Item type (note or task) */
  itemType: 'note' | 'task';
  /** Item ID (note ID or task ID) */
  itemId: string;
  /** Callback to update PDF attributes */
  onUpdateAttrs: (attrs: Partial<PDFNodeAttrs>) => void;
  /** Callback to delete PDF */
  onDelete: () => void;
}

/**
 * Helper to open the PDF context menu via custom event
 */
export function openPDFContextMenu(data: PDFContextMenuOpenEvent): void {
  const event = new CustomEvent(PDF_CONTEXT_MENU_OPEN_EVENT, { detail: data });
  window.dispatchEvent(event);
}

/**
 * PDFContextMenu component
 *
 * Listens for custom event to open context menu.
 */
export function PDFContextMenu(): React.JSX.Element {
  // Menu state
  const [anchorPosition, setAnchorPosition] = useState<{ top: number; left: number } | null>(null);
  const [currentData, setCurrentData] = useState<PDFContextMenuOpenEvent | null>(null);

  // Properties dialog state
  const [propertiesDialogOpen, setPropertiesDialogOpen] = useState(false);
  const [propertiesDialogData, setPropertiesDialogData] = useState<PDFContextMenuOpenEvent | null>(
    null
  );

  // Listen for custom event to open menu
  useEffect(() => {
    const handleOpen = (e: Event): void => {
      const customEvent = e as CustomEvent<PDFContextMenuOpenEvent>;
      const data = customEvent.detail;

      setAnchorPosition({ top: data.mouseY, left: data.mouseX });
      setCurrentData(data);
    };

    window.addEventListener(PDF_CONTEXT_MENU_OPEN_EVENT, handleOpen);
    return () => {
      window.removeEventListener(PDF_CONTEXT_MENU_OPEN_EVENT, handleOpen);
    };
  }, []);

  // Close menu
  const handleClose = useCallback(() => {
    setAnchorPosition(null);
    setCurrentData(null);
  }, []);

  // Export PDF (save to file system)
  const handleExport = useCallback(async () => {
    if (!currentData) return;

    try {
      const { attrs, itemType, itemId } = currentData;
      if (!attrs.attachmentId || !attrs.sdId) return;

      const success = await window.electronAPI.attachment.exportPdf(
        itemType,
        itemId,
        attrs.sdId,
        attrs.attachmentId
      );

      if (!success) {
        console.error('[PDFContextMenu] Failed to export PDF');
      }
    } catch (error) {
      console.error('[PDFContextMenu] Export error:', error);
    }

    handleClose();
  }, [currentData, handleClose]);

  // Open in system PDF viewer
  const handleOpenInViewer = useCallback(async () => {
    if (!currentData) return;

    try {
      const { attrs, itemType, itemId } = currentData;
      if (!attrs.attachmentId || !attrs.sdId) return;

      const pdfPath = await window.electronAPI.attachment.getPdfPath(
        itemType,
        itemId,
        attrs.sdId,
        attrs.attachmentId
      );

      if (!pdfPath) {
        window.alert('Could not open PDF: file not found on disk.');
      } else {
        const err = await window.electronAPI.shell.openPath(pdfPath);
        if (err) {
          window.alert(`Could not open PDF: ${err}`);
        }
      }
    } catch (error) {
      console.error('[PDFContextMenu] Open error:', error);
    }

    handleClose();
  }, [currentData, handleClose]);

  // Edit properties
  const handleEditProperties = useCallback(() => {
    if (!currentData) return;
    setPropertiesDialogData(currentData);
    setPropertiesDialogOpen(true);
    handleClose();
  }, [currentData, handleClose]);

  // Force re-run OCR on PDF
  const handleReRunOcr = useCallback(async () => {
    if (!currentData) return;
    try {
      const { attrs, itemType, itemId } = currentData;
      if (!attrs.attachmentId || !attrs.sdId) return;
      await window.electronAPI.attachment.forceReOcr(
        itemType,
        itemId,
        attrs.sdId,
        attrs.attachmentId
      );
    } catch (error) {
      console.error('[PDFContextMenu] Re-run OCR error:', error);
    }
    handleClose();
  }, [currentData, handleClose]);

  // Delete PDF
  const handleDelete = useCallback(() => {
    if (!currentData) return;
    currentData.onDelete();
    handleClose();
  }, [currentData, handleClose]);

  // Properties dialog handlers
  const handlePropertiesClose = useCallback(() => {
    setPropertiesDialogOpen(false);
    setPropertiesDialogData(null);
  }, []);

  const handlePropertiesSave = useCallback(
    (attrs: Partial<PDFNodeAttrs>) => {
      if (!propertiesDialogData) return;
      propertiesDialogData.onUpdateAttrs(attrs);
      handlePropertiesClose();
    },
    [propertiesDialogData, handlePropertiesClose]
  );

  const isMenuOpen = Boolean(anchorPosition);

  return (
    <>
      <Menu
        open={isMenuOpen}
        onClose={handleClose}
        anchorReference="anchorPosition"
        anchorPosition={anchorPosition ?? { top: 0, left: 0 }}
        slotProps={{
          list: {
            'aria-label': 'PDF context menu',
          },
        }}
      >
        <MenuItem onClick={() => void handleExport()}>
          <ListItemIcon>
            <SaveAltIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Export PDF...</ListItemText>
        </MenuItem>

        <MenuItem onClick={() => void handleOpenInViewer()}>
          <ListItemIcon>
            <OpenInNewIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Open in System Viewer</ListItemText>
        </MenuItem>

        <MenuItem onClick={handleEditProperties}>
          <ListItemIcon>
            <SettingsIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Edit Properties...</ListItemText>
        </MenuItem>

        <MenuItem onClick={() => void handleReRunOcr()}>
          <ListItemIcon>
            <RefreshIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Re-run OCR</ListItemText>
        </MenuItem>

        <Divider />

        <MenuItem onClick={handleDelete}>
          <ListItemIcon>
            <DeleteIcon fontSize="small" color="error" />
          </ListItemIcon>
          <ListItemText slotProps={{ primary: { color: 'error' } }}>Delete PDF</ListItemText>
        </MenuItem>
      </Menu>

      {/* Properties Dialog */}
      {propertiesDialogData && (
        <PDFPropertiesDialog
          open={propertiesDialogOpen}
          onClose={handlePropertiesClose}
          onSave={handlePropertiesSave}
          attrs={propertiesDialogData.attrs}
        />
      )}
    </>
  );
}
