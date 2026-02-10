/**
 * List Task Drag Layer Component
 *
 * Custom drag preview for list view task cards using react-dnd.
 * Phase 5: List View Implementation
 */

import React from 'react';
import { useDragLayer } from 'react-dnd';
import { Box, Card, CardContent, Typography } from '@mui/material';
import { formatTaskSlug, MIN_UNIQUE_PREFIX_LENGTH } from '@notecove/shared';
import type { ListTaskDragItem } from './DraggableTaskListCard';

interface DragLayerItem extends ListTaskDragItem {
  title?: string;
  projectSlugPrefix?: string;
}

export const ListTaskDragLayer: React.FC = () => {
  const { isDragging, item, currentOffset } = useDragLayer((monitor) => ({
    item: monitor.getItem<DragLayerItem>(),
    itemType: monitor.getItemType(),
    currentOffset: monitor.getSourceClientOffset(),
    isDragging: monitor.isDragging(),
  }));

  if (!isDragging || !currentOffset || !item) {
    return null;
  }

  const slug = item.projectSlugPrefix
    ? formatTaskSlug(item.projectSlugPrefix, item.taskId, MIN_UNIQUE_PREFIX_LENGTH)
    : null;
  const title = item.title || 'Untitled task';

  return (
    <Box
      sx={{
        position: 'fixed',
        pointerEvents: 'none',
        zIndex: 100,
        left: 0,
        top: 0,
        width: '100%',
        height: '100%',
      }}
    >
      <Box
        sx={{
          position: 'absolute',
          left: currentOffset.x,
          top: currentOffset.y,
          opacity: 0.8,
          transform: 'rotate(2deg)',
        }}
      >
        <Card
          sx={{
            width: 400,
            boxShadow: 4,
            cursor: 'grabbing',
          }}
        >
          <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              {slug && (
                <Typography
                  variant="caption"
                  sx={{
                    fontFamily: 'monospace',
                    color: 'text.secondary',
                    fontWeight: 500,
                  }}
                >
                  {slug.short}
                </Typography>
              )}
              <Typography variant="body1" fontWeight={500}>
                {title}
              </Typography>
            </Box>
          </CardContent>
        </Card>
      </Box>
    </Box>
  );
};
