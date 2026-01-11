/**
 * Task Drag Layer Component
 *
 * Custom drag preview for tasks on the Kanban board.
 * Follows the cursor with a visual representation of the dragged task.
 * Phase 4: Kanban (Desktop)
 */

import React from 'react';
import { useDragLayer } from 'react-dnd';
import { Paper, Typography, Box } from '@mui/material';
import { CheckBox as TaskIcon } from '@mui/icons-material';
import { ItemTypes, type TaskDragItem } from './DraggableTaskCard';

const layerStyles: React.CSSProperties = {
  position: 'fixed',
  pointerEvents: 'none',
  zIndex: 9999,
  left: 0,
  top: 0,
  width: '100%',
  height: '100%',
};

function getItemStyles(currentOffset: { x: number; y: number } | null): React.CSSProperties {
  if (!currentOffset) {
    return { display: 'none' };
  }

  const { x, y } = currentOffset;
  const transform = `translate(${x}px, ${y}px)`;

  return {
    transform,
    WebkitTransform: transform,
  };
}

export const TaskDragLayer: React.FC = () => {
  const { itemType, isDragging, item, currentOffset } = useDragLayer((monitor) => ({
    item: monitor.getItem() as TaskDragItem | null,
    itemType: monitor.getItemType(),
    isDragging: monitor.isDragging(),
    currentOffset: monitor.getSourceClientOffset(),
  }));

  if (!isDragging || itemType !== ItemTypes.TASK || !item) {
    return null;
  }

  return (
    <div style={layerStyles}>
      <div style={getItemStyles(currentOffset)}>
        <Paper
          elevation={4}
          sx={{
            padding: 1.5,
            borderRadius: 1,
            backgroundColor: 'background.paper',
            border: '1px solid',
            borderColor: 'primary.main',
            maxWidth: 280,
            opacity: 0.9,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <TaskIcon sx={{ fontSize: 18, color: 'primary.main' }} />
            <Typography
              variant="body2"
              sx={{
                fontWeight: 500,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {item.title}
            </Typography>
          </Box>
        </Paper>
      </div>
    </div>
  );
};
