/**
 * DialogHeader
 *
 * Title bar for dialogs that carry action buttons (close, refresh). MUI's DialogTitle makes the
 * whole bar the dialog's accessible name, so any button inside it leaks into the name
 * ("Settings close"). This keeps the heading on its own: point the Dialog's `aria-labelledby`
 * at `titleId`.
 */

import React from 'react';
import { Box, Typography, type SxProps, type Theme } from '@mui/material';

export interface DialogHeaderProps {
  /** Id for the heading; pass the same value as the Dialog's aria-labelledby */
  titleId: string;
  title: React.ReactNode;
  /** Decorative icon shown before the title */
  icon?: React.ReactNode;
  /** Buttons shown at the end of the bar (refresh, close, ...) */
  actions?: React.ReactNode;
  sx?: SxProps<Theme>;
}

export const DialogHeader: React.FC<DialogHeaderProps> = ({
  titleId,
  title,
  icon,
  actions,
  sx,
}) => (
  <Box
    sx={[
      { display: 'flex', alignItems: 'center', gap: 1, px: 3, py: 2, flexShrink: 0 },
      ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
    ]}
  >
    {icon}
    <Typography variant="h6" component="h2" id={titleId} sx={{ flex: 1 }}>
      {title}
    </Typography>
    {actions && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>{actions}</Box>}
  </Box>
);
