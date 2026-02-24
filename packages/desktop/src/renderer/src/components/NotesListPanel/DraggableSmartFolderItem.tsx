/**
 * DraggableSmartFolderItem Component
 *
 * Renders an item in a smart folder's result list with optional drag-reorder
 * support when the sort mode is "manual".
 */

import React, { useRef, useEffect } from 'react';
import { useDrag, useDrop } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { ListItem, ListItemButton, ListItemText, Typography, Box, Chip } from '@mui/material';
import { DragIndicator as DragIndicatorIcon, PushPin as PushPinIcon } from '@mui/icons-material';
import { EmojiText } from '../EmojiText/EmojiText';

const SMART_FOLDER_ITEM_TYPE = 'SMART_FOLDER_ITEM';

export interface SmartFolderItemData {
  id: string;
  itemType: 'note' | 'task';
  title: string;
  sdId: string;
  contentPreview: string;
  modified: number;
  pinned: boolean;
  listPosition: string | null;
}

interface DragItem {
  index: number;
  id: string;
  itemType: string;
  title?: string;
}

interface DraggableSmartFolderItemProps {
  item: SmartFolderItemData;
  index: number;
  isManualSort: boolean;
  isSelected: boolean;
  onClick: () => void;
  onReorder: (dragIndex: number, hoverIndex: number) => void;
}

export const DraggableSmartFolderItem: React.FC<DraggableSmartFolderItemProps> = ({
  item,
  index,
  isManualSort,
  isSelected,
  onClick,
  onReorder,
}) => {
  const ref = useRef<HTMLLIElement>(null);

  const [{ isDragging }, drag, preview] = useDrag(
    () => ({
      type: SMART_FOLDER_ITEM_TYPE,
      item: (): DragItem => ({ index, id: item.id, itemType: item.itemType, title: item.title }),
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
      canDrag: isManualSort,
    }),
    [index, item.id, item.itemType, isManualSort]
  );

  const [{ isOver }, drop] = useDrop(
    () => ({
      accept: SMART_FOLDER_ITEM_TYPE,
      hover: (dragItem: DragItem) => {
        if (dragItem.index === index) return;
        onReorder(dragItem.index, index);
        dragItem.index = index;
      },
      collect: (monitor) => ({
        isOver: monitor.isOver(),
      }),
    }),
    [index, onReorder]
  );

  // Attach drop connector to the list item ref
  drop(ref);

  // Use empty image as drag preview — our custom SmartFolderItemDragLayer
  // renders the preview instead, avoiding huge/flickery browser default ghosts.
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  const formatDate = (timestamp: number): string => {
    return new Date(timestamp).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  const truncateText = (text: string, maxLength: number = 100): string => {
    if (text.length <= maxLength) return text;
    return text.substring(0, maxLength) + '...';
  };

  return (
    <ListItem
      ref={ref}
      disablePadding
      sx={{
        opacity: isDragging ? 0.4 : 1,
        borderTop: isOver && isManualSort ? '2px solid' : undefined,
        borderTopColor: isOver && isManualSort ? 'primary.main' : undefined,
      }}
    >
      <ListItemButton
        selected={isSelected}
        onClick={onClick}
        data-testid="smart-folder-item"
        sx={{
          paddingY: 1.5,
          paddingX: 2,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        {isManualSort && (
          <Box
            ref={drag}
            data-testid="drag-handle"
            sx={{
              display: 'flex',
              alignItems: 'center',
              mr: 1,
              cursor: 'grab',
              color: 'text.secondary',
              '&:hover': { color: 'text.primary' },
            }}
          >
            <DragIndicatorIcon fontSize="small" />
          </Box>
        )}
        <ListItemText
          primary={
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              {item.pinned && <PushPinIcon sx={{ fontSize: '1rem', color: 'primary.main' }} />}
              <Typography variant="subtitle1" noWrap sx={{ flex: 1 }} component="div">
                <EmojiText text={item.title || 'Untitled'} />
              </Typography>
              <Chip
                label={item.itemType === 'task' ? 'Task' : 'Note'}
                size="small"
                variant="outlined"
                sx={{ ml: 0.5, height: 20, fontSize: '0.7rem' }}
              />
            </Box>
          }
          secondary={
            <>
              {item.contentPreview && (
                <Typography
                  component="span"
                  variant="body2"
                  color="text.secondary"
                  sx={{
                    display: 'block',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <EmojiText text={truncateText(item.contentPreview)} />
                </Typography>
              )}
              <Typography
                component="span"
                variant="caption"
                color="text.secondary"
                sx={{ display: 'block', marginTop: 0.5 }}
              >
                {formatDate(item.modified)}
              </Typography>
            </>
          }
        />
      </ListItemButton>
    </ListItem>
  );
};
