/**
 * DraggableSmartFolderItem Component
 *
 * Renders an item in a smart folder's result list with optional drag-reorder
 * support when the sort mode is "manual".
 *
 * Drag items are IMMUTABLE — reorder position is calculated from DOM bounding
 * rects + mouse position (following the KanbanBoard pattern), never by mutating
 * the drag item's index field.
 */

import React, { useRef, useEffect } from 'react';
import { useDrag, useDrop } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { ListItem, ListItemButton, ListItemText, Typography, Box, Chip } from '@mui/material';
import {
  DragIndicator as DragIndicatorIcon,
  PushPin as PushPinIcon,
  Folder as FolderIcon,
} from '@mui/icons-material';
import { EmojiText } from '../EmojiText/EmojiText';

const SMART_FOLDER_ITEM_TYPE = 'SMART_FOLDER_ITEM';

export interface SmartFolderItemData {
  id: string;
  itemType: 'note' | 'task';
  title: string;
  sdId: string;
  folderId: string | null;
  contentPreview: string;
  created: number;
  modified: number;
  pinned: boolean;
  deleted: boolean;
  listPosition: string | null;
  // Task-specific fields (only populated when itemType === 'task')
  projectId?: string;
  stateId?: string;
  stateName?: string;
  stateColor?: string;
  isTerminal?: boolean;
  priority?: 1 | 2 | 3 | 4 | 5;
  typeNames?: string[];
  color?: string | null;
  childCount?: number;
  hasUncompletedBlockers?: boolean;
  projectSlugPrefix?: string;
  folderListPosition?: string | null;
  taskListPosition?: string | null;
  taskPosition?: string | null;
  parentTaskId?: string | null;
  typeId?: string | null;
}

interface DragItem {
  id: string;
  itemType: string;
  title?: string;
}

interface DraggableSmartFolderItemProps {
  item: SmartFolderItemData;
  isManualSort: boolean;
  isSelected: boolean;
  onClick: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  /** Called on hover to update visual order (optimistic, no persist) */
  onReorder: (dragId: string, hoverId: string) => void;
  /** Called on drop to persist the final position */
  onReorderEnd?: (itemId: string) => void;
  /** Folder path string (e.g. "Projects / Work") for display as a chip */
  folderPath?: string | null;
}

export const DraggableSmartFolderItem: React.FC<DraggableSmartFolderItemProps> = ({
  item,
  isManualSort,
  isSelected,
  onClick,
  onContextMenu,
  onReorder,
  onReorderEnd,
  folderPath,
}) => {
  const ref = useRef<HTMLLIElement>(null);

  // Refs for values that change during drag — prevents hook recreation
  const onReorderEndRef = useRef(onReorderEnd);
  onReorderEndRef.current = onReorderEnd;
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const isManualSortRef = useRef(isManualSort);
  isManualSortRef.current = isManualSort;

  // Item is IMMUTABLE after creation — no index/originalIndex fields.
  const [{ isDragging }, drag, preview] = useDrag(
    () => ({
      type: SMART_FOLDER_ITEM_TYPE,
      item: (): DragItem => ({
        id: item.id,
        itemType: item.itemType,
        title: item.title,
      }),
      end: (dragItem: DragItem | null) => {
        if (dragItem) {
          onReorderEndRef.current?.(dragItem.id);
        }
      },
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
      canDrag: () => isManualSortRef.current,
    }),
    [item.id, item.itemType, item.title]
  );

  // Reorder drop zone — moves drag item to this item's position
  const [{ isOver }, drop] = useDrop(
    () => ({
      accept: SMART_FOLDER_ITEM_TYPE,
      hover: (dragItem: DragItem) => {
        if (dragItem.id === item.id) return;
        onReorderRef.current(dragItem.id, item.id);
      },
      collect: (monitor) => ({
        isOver: monitor.isOver(),
      }),
    }),
    [item.id]
  );

  // Attach both drag and drop connectors to the ListItem for stability.
  drag(drop(ref));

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
        onContextMenu={onContextMenu}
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
                  sx={{
                    color: 'text.secondary',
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
                sx={{
                  color: 'text.secondary',
                  display: 'block',
                  marginTop: 0.5,
                }}
              >
                {formatDate(item.modified)}
              </Typography>
              {folderPath && (
                <Box
                  component="span"
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.5,
                    marginTop: 0.25,
                  }}
                >
                  <FolderIcon
                    sx={{
                      fontSize: '0.875rem',
                      color: 'text.secondary',
                    }}
                  />
                  <Typography
                    component="span"
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {folderPath}
                  </Typography>
                </Box>
              )}
            </>
          }
        />
      </ListItemButton>
    </ListItem>
  );
};
