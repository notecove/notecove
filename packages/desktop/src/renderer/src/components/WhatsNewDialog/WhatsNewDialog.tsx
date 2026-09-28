/**
 * WhatsNewDialog
 *
 * Modal dialog displayed on the first run of a new version.
 * Shows all changelog entries since the user's last seen version,
 * rendered as markdown. Dismissed with a single "Got it" button.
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
  Divider,
  Box,
} from '@mui/material';
import type { ChangelogEntry } from '../../utils/version';
import { isVersionGreaterThan } from '../../utils/version';

interface WhatsNewDialogProps {
  open: boolean;
  entries: ChangelogEntry[];
  onClose: () => void;
}

export function WhatsNewDialog({
  open,
  entries,
  onClose,
}: WhatsNewDialogProps): React.ReactElement {
  const sorted = [...entries].sort((a, b) => (isVersionGreaterThan(a.version, b.version) ? -1 : 1));

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth aria-label="What's new">
      <DialogTitle>
        <Typography variant="h6" component="div">
          What&apos;s New
        </Typography>
      </DialogTitle>

      <DialogContent dividers sx={{ maxHeight: 480, overflowY: 'auto' }}>
        {sorted.map((entry, idx) => (
          <Box key={entry.version}>
            <Typography
              variant="subtitle1"
              gutterBottom
              sx={{
                fontWeight: 'bold',
              }}
            >
              {entry.title}
            </Typography>
            <Box
              sx={{
                '& p': { margin: 0, marginBottom: 0.5 },
                '& ul': { paddingLeft: 2, margin: 0, marginBottom: 1 },
                '& li': { marginBottom: 0.25 },
                '& h3': { marginTop: 1, marginBottom: 0.5, fontSize: '0.875rem', fontWeight: 600 },
                '& strong': { fontWeight: 600 },
              }}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{entry.content}</ReactMarkdown>
            </Box>
            {idx < sorted.length - 1 && <Divider sx={{ my: 2 }} />}
          </Box>
        ))}
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} variant="contained">
          Got it
        </Button>
      </DialogActions>
    </Dialog>
  );
}
