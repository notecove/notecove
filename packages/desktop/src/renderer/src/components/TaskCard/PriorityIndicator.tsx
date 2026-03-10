/**
 * Priority Indicator Component
 *
 * Displays task priority as 5 bars, filled based on priority level (1-5).
 */

import React from 'react';
import { Box, Tooltip } from '@mui/material';
import type { TaskPriority } from '@notecove/shared';

interface PriorityIndicatorProps {
  priority: TaskPriority;
  size?: 'small' | 'medium';
}

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  1: '#EF4444', // Red - highest
  2: '#F97316', // Orange - high
  3: '#FBBF24', // Yellow - medium
  4: '#60A5FA', // Blue - low
  5: '#9CA3AF', // Gray - lowest
};

export const PriorityIndicator: React.FC<PriorityIndicatorProps> = ({
  priority,
  size = 'small',
}) => {
  const barWidth = size === 'small' ? 3 : 4;
  const barHeight = size === 'small' ? 10 : 14;
  const gap = size === 'small' ? 1 : 2;

  return (
    <Tooltip title={`Priority ${priority}`}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: `${gap}px`,
          height: `${barHeight}px`,
        }}
        role="img"
        aria-label={`Priority ${priority} of 5`}
      >
        {[1, 2, 3, 4, 5].map((level) => (
          <Box
            key={level}
            sx={{
              width: `${barWidth}px`,
              height: `${Math.round((level / 5) * barHeight)}px`,
              backgroundColor:
                level <= 6 - priority ? PRIORITY_COLORS[priority] : 'action.disabled',
              borderRadius: '1px',
              transition: 'background-color 0.2s',
            }}
          />
        ))}
      </Box>
    </Tooltip>
  );
};
