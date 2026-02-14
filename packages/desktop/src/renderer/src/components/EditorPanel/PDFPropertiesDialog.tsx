/**
 * PDFPropertiesDialog - Dialog for editing PDF properties
 *
 * Allows editing:
 * - Filename (display name)
 *
 * Shows read-only:
 * - Page count
 *
 * @see plans/task-attachments/PLAN.md Phase 2.5
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
} from '@mui/material';
import type { PDFNodeAttrs } from './extensions/PDF';

/** Props for PDFPropertiesDialog */
export interface PDFPropertiesDialogProps {
  /** Whether the dialog is open */
  open: boolean;
  /** Callback when dialog is closed (cancel or backdrop click) */
  onClose: () => void;
  /** Callback when properties are saved */
  onSave: (attrs: Partial<PDFNodeAttrs>) => void;
  /** Current PDF attributes */
  attrs: PDFNodeAttrs;
}

/**
 * PDFPropertiesDialog component
 */
export function PDFPropertiesDialog({
  open,
  onClose,
  onSave,
  attrs,
}: PDFPropertiesDialogProps): React.JSX.Element | null {
  // Form state
  const [filename, setFilename] = useState(attrs.filename ?? '');

  // Reset form when dialog opens with new attrs
  useEffect(() => {
    if (open) {
      setFilename(attrs.filename ?? '');
    }
  }, [open, attrs]);

  // Handle save
  const handleSave = useCallback(() => {
    onSave({
      filename: filename.trim() || null,
    });
    onClose();
  }, [filename, onSave, onClose]);

  // Handle cancel
  const handleCancel = useCallback(() => {
    onClose();
  }, [onClose]);

  if (!open) return null;

  return (
    <Dialog
      open={open}
      onClose={handleCancel}
      maxWidth="sm"
      fullWidth
      aria-labelledby="pdf-properties-dialog-title"
    >
      <DialogTitle id="pdf-properties-dialog-title">PDF Properties</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {/* Filename */}
          <TextField
            id="pdf-filename"
            label="Filename"
            value={filename}
            onChange={(e) => {
              setFilename(e.target.value);
            }}
            fullWidth
            helperText="Display name for this PDF attachment"
            inputProps={{
              'aria-label': 'Filename',
            }}
          />

          {/* Page Count (read-only) */}
          {attrs.pageCount !== null && (
            <TextField
              id="pdf-page-count"
              label="Pages"
              value={`${attrs.pageCount} page${attrs.pageCount !== 1 ? 's' : ''}`}
              fullWidth
              disabled
              helperText="Number of pages in the PDF"
              inputProps={{
                'aria-label': 'Page count',
              }}
            />
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleCancel}>Cancel</Button>
        <Button onClick={handleSave} variant="contained" color="primary">
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default PDFPropertiesDialog;
