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
import type { VideoNodeAttrs } from './extensions/Video';

interface VideoPropertiesDialogProps {
  open: boolean;
  onClose: () => void;
  onSave: (attrs: Partial<VideoNodeAttrs>) => void;
  attrs: VideoNodeAttrs;
}

export function VideoPropertiesDialog({
  open,
  onClose,
  onSave,
  attrs,
}: VideoPropertiesDialogProps): React.JSX.Element | null {
  const [filename, setFilename] = useState(attrs.filename ?? '');

  useEffect(() => {
    if (open) {
      setFilename(attrs.filename ?? '');
    }
  }, [open, attrs]);

  const handleSave = useCallback(() => {
    onSave({ filename: filename.trim() || null });
    onClose();
  }, [filename, onSave, onClose]);

  if (!open) return null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      aria-labelledby="video-properties-dialog-title"
    >
      <DialogTitle id="video-properties-dialog-title">Video Properties</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          <TextField
            id="video-filename"
            label="Filename"
            value={filename}
            onChange={(e) => {
              setFilename(e.target.value);
            }}
            fullWidth
            helperText="Display name for this video attachment"
            slotProps={{ htmlInput: { 'aria-label': 'Filename' } }}
          />
          {attrs.duration !== null && (
            <TextField
              id="video-duration"
              label="Duration"
              value={`${Math.round(attrs.duration)}s`}
              fullWidth
              disabled
              slotProps={{ htmlInput: { 'aria-label': 'Duration' } }}
            />
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button onClick={handleSave} variant="contained" color="primary">
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
