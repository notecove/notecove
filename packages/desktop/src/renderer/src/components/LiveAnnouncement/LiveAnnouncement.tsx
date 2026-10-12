/**
 * LiveAnnouncement
 *
 * A visually hidden live region for status messages that have no visible text of their own
 * (WCAG 4.1.3). Screen readers only announce changes to a live region that is already in
 * the DOM, so render this unconditionally and change only its `message`.
 *
 * Use severity "error" (role=alert, assertive) only for errors; everything else is a polite
 * status.
 */

import React from 'react';
import { Box } from '@mui/material';

export interface LiveAnnouncementProps {
  message: string;
  severity?: 'status' | 'error';
  'data-testid'?: string;
}

export const LiveAnnouncement: React.FC<LiveAnnouncementProps> = ({
  message,
  severity = 'status',
  'data-testid': testId,
}) => (
  <Box
    role={severity === 'error' ? 'alert' : 'status'}
    aria-live={severity === 'error' ? 'assertive' : 'polite'}
    aria-atomic="true"
    data-testid={testId}
    sx={{
      position: 'absolute',
      width: '1px',
      height: '1px',
      p: 0,
      m: '-1px',
      overflow: 'hidden',
      clip: 'rect(0, 0, 0, 0)',
      whiteSpace: 'nowrap',
      border: 0,
    }}
  >
    {message}
  </Box>
);
