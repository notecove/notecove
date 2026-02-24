/**
 * Custom Drag Layer for Smart Folder Items
 *
 * Renders a compact drag preview that follows the cursor during reorder
 * operations. Replaces the default browser drag preview which captures
 * the entire list item DOM, causing a huge/flickery ghost.
 */

import React from 'react';
import { useDragLayer } from 'react-dnd';
import { Paper, Typography, Chip } from '@mui/material';
import { DragIndicator as DragIndicatorIcon } from '@mui/icons-material';

const SMART_FOLDER_ITEM_TYPE = 'SMART_FOLDER_ITEM';

interface DragItem {
  index: number;
  id: string;
  itemType: string;
  title?: string;
}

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

export const SmartFolderItemDragLayer: React.FC = () => {
  const { itemType, isDragging, item, currentOffset } = useDragLayer((monitor) => ({
    item: monitor.getItem<DragItem | null>(),
    itemType: monitor.getItemType(),
    currentOffset: monitor.getClientOffset(),
    isDragging: monitor.isDragging(),
  }));

  if (!isDragging || itemType !== SMART_FOLDER_ITEM_TYPE || !item) {
    return null;
  }

  return (
    <div style={layerStyles}>
      <div style={getItemStyles(currentOffset)}>
        <Paper
          elevation={3}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            px: 2,
            py: 1,
            backgroundColor: 'background.paper',
            borderRadius: 1,
            maxWidth: 250,
            opacity: 0.9,
          }}
        >
          <DragIndicatorIcon color="action" fontSize="small" />
          <Typography variant="body2" noWrap sx={{ fontWeight: 500, flex: 1 }}>
            {item.title ?? 'Untitled'}
          </Typography>
          <Chip
            label={item.itemType === 'task' ? 'Task' : 'Note'}
            size="small"
            variant="outlined"
            sx={{ height: 18, fontSize: '0.65rem' }}
          />
        </Paper>
      </div>
    </div>
  );
};
