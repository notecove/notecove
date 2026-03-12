/**
 * DraggableSmartFolderItem Component
 *
 * Wraps a smart folder sidebar list item with react-dnd drag-and-drop
 * for reordering smart folders within the SmartFolderPanel.
 */

import React, { useEffect, useRef } from 'react';
import { useDrag, useDrop } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { ListItemButton, ListItemIcon, ListItemText, IconButton, Box } from '@mui/material';
import {
  MoreVert as MoreVertIcon,
  DragIndicator as DragIndicatorIcon,
  FilterAlt as FilterAltIcon,
} from '@mui/icons-material';

const SMART_FOLDER_DND_TYPE = 'SMART_FOLDER_SIDEBAR_ITEM';

interface DragItem {
  id: string;
}

interface DraggableSmartFolderItemProps {
  folder: {
    id: string;
    name: string;
    icon: string;
  };
  isSelected: boolean;
  iconComponent: React.ElementType;
  onClick: () => void;
  onMenuOpen: (event: React.MouseEvent<HTMLElement>) => void;
  onReorder: (dragId: string, hoverId: string) => void;
  onReorderEnd: () => void;
}

export const DraggableSmartFolderItem: React.FC<DraggableSmartFolderItemProps> = ({
  folder,
  isSelected,
  iconComponent: IconComponent = FilterAltIcon,
  onClick,
  onMenuOpen,
  onReorder,
  onReorderEnd,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const onReorderEndRef = useRef(onReorderEnd);
  onReorderEndRef.current = onReorderEnd;

  const [{ isDragging }, drag, preview] = useDrag(
    () => ({
      type: SMART_FOLDER_DND_TYPE,
      item: (): DragItem => ({ id: folder.id }),
      end: () => {
        onReorderEndRef.current();
      },
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
    }),
    [folder.id]
  );

  const [{ isOver }, drop] = useDrop(
    () => ({
      accept: SMART_FOLDER_DND_TYPE,
      hover: (dragItem: DragItem) => {
        if (dragItem.id === folder.id) return;
        onReorderRef.current(dragItem.id, folder.id);
      },
      collect: (monitor) => ({
        isOver: monitor.isOver(),
      }),
    }),
    [folder.id]
  );

  drag(drop(ref));

  // Suppress native drag ghost — visual feedback is the opacity change + drop indicator
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  return (
    <ListItemButton
      ref={ref}
      data-testid="smart-folder-sidebar-item"
      selected={isSelected}
      onClick={onClick}
      sx={{
        pl: 2.5,
        py: 0.5,
        opacity: isDragging ? 0.4 : 1,
        borderTop: isOver ? '2px solid' : undefined,
        borderTopColor: isOver ? 'primary.main' : undefined,
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          mr: 0.5,
          cursor: 'grab',
          color: 'text.disabled',
          '&:hover': { color: 'text.secondary' },
        }}
      >
        <DragIndicatorIcon sx={{ fontSize: 16 }} />
      </Box>
      <ListItemIcon sx={{ minWidth: 28 }}>
        <IconComponent sx={{ fontSize: 16, color: 'primary.main' }} />
      </ListItemIcon>
      <ListItemText
        primary={folder.name}
        primaryTypographyProps={{
          variant: 'body2',
          sx: {
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          },
        }}
      />
      <IconButton
        size="small"
        onClick={(e) => {
          e.stopPropagation();
          onMenuOpen(e);
        }}
        title="More options"
        sx={{ p: 0.25, opacity: 0.6, '&:hover': { opacity: 1 } }}
      >
        <MoreVertIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </ListItemButton>
  );
};
