/**
 * DidYouKnowDialog
 *
 * Shown once per app startup (after profile selection) to surface
 * features users might not be aware of. Tips cycle through a shuffled
 * deck so each tip is seen before any repeats.
 *
 * - "Next tip" advances to the next tip and keeps the dialog open.
 * - "Got it" advances to the next tip and closes the dialog.
 * - "Don't show tips" disables the dialog permanently.
 */

import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Typography,
  Box,
} from '@mui/material';
import type { Tip } from './tips';

interface DidYouKnowDialogProps {
  open: boolean;
  tip: Tip;
  onClose: () => void;
  onDisable: () => void;
  onNext?: () => void;
}

export function DidYouKnowDialog({
  open,
  tip,
  onClose,
  onDisable,
  onNext,
}: DidYouKnowDialogProps): React.ReactElement {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth aria-label="Did you know?">
      <DialogTitle>
        <Typography
          variant="overline"
          sx={{
            display: 'block',
            color: 'text.secondary',
            lineHeight: 1.2,
          }}
        >
          Did you know?
        </Typography>
        <Typography variant="h6" component="div">
          {tip.title}
        </Typography>
      </DialogTitle>

      <DialogContent dividers>
        <Box
          sx={{
            '& p': { margin: 0, marginBottom: 0.5 },
            '& ul': { paddingLeft: 2, margin: 0, marginBottom: 1 },
            '& li': { marginBottom: 0.25 },
            '& code': {
              fontFamily: 'monospace',
              fontSize: '0.875em',
              backgroundColor: 'action.hover',
              borderRadius: 0.5,
              px: 0.5,
            },
            '& pre': { margin: 0, marginBottom: 1 },
            '& strong': { fontWeight: 600 },
          }}
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{tip.content}</ReactMarkdown>
        </Box>

        {tip.imageSrc && (
          <Box
            component="img"
            src={tip.imageSrc}
            alt={tip.title}
            sx={{
              display: 'block',
              maxWidth: '100%',
              borderRadius: 1,
              mt: 2,
              border: '1px solid',
              borderColor: 'divider',
            }}
          />
        )}
      </DialogContent>

      <DialogActions sx={{ justifyContent: 'space-between' }}>
        <Button onClick={onDisable} color="inherit" size="small">
          Don&apos;t show tips
        </Button>
        <Box sx={{ display: 'flex', gap: 1 }}>
          {onNext && (
            <Button onClick={onNext} variant="outlined">
              Next tip
            </Button>
          )}
          <Button onClick={onClose} variant="contained">
            Got it
          </Button>
        </Box>
      </DialogActions>
    </Dialog>
  );
}
