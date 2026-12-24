/**
 * Marks encrypted-storage entry points as beta.
 */

import React from 'react';
import { Chip } from '@mui/material';

export const BetaChip: React.FC = () => (
  <Chip label="Beta" size="small" color="warning" variant="outlined" sx={{ ml: 1 }} />
);
