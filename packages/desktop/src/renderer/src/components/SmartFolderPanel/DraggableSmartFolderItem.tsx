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
  index: number; // mutable: tracks current drag position to prevent re-triggering
}

interface DraggableSmartFolderItemProps {
  folder: {
    id: string;
    name: string;
    icon: string;
  };
  index: number;
  isSelected: boolean;
  iconComponent: React.ElementType;
  onClick: () => void;
  onMenuOpen: (event: React.MouseEvent<HTMLElement>) => void;
  onReorder: (dragId: string, hoverId: string) => void;
  onReorderEnd: () => void;
}

export const DraggableSmartFolderItem: React.FC<DraggableSmartFolderItemProps> = ({
  folder,
  index,
  isSelected,
  iconComponent: IconComponent = FilterAltIcon,
  onClick,
  onMenuOpen,
  onReorder,
  onReorderEnd,
}) => {
  const itemRef = useRef<HTMLDivElement>(null);
  const dragHandleRef = useRef<HTMLDivElement>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const onReorderEndRef = useRef(onReorderEnd);
  onReorderEndRef.current = onReorderEnd;

  const [{ isDragging }, drag, preview] = useDrag(
    () => ({
      type: SMART_FOLDER_DND_TYPE,
      item: (): DragItem => ({ id: folder.id, index }),
      end: () => {
        onReorderEndRef.current();
      },
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
    }),
    [folder.id, index]
  );

  const [, drop] = useDrop(
    () => ({
      accept: SMART_FOLDER_DND_TYPE,
      hover: (dragItem: DragItem, monitor) => {
        if (dragItem.id === folder.id) return;
        if (!itemRef.current) return;

        const hoverBoundingRect = itemRef.current.getBoundingClientRect();
        const hoverMiddleY = (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2;
        const clientOffset = monitor.getClientOffset();
        if (!clientOffset) return;
        const hoverClientY = clientOffset.y - hoverBoundingRect.top;

        // Only trigger when cursor crosses the midpoint of the hovered item.
        if (dragItem.index < index && hoverClientY < hoverMiddleY) return;
        if (dragItem.index > index && hoverClientY > hoverMiddleY) return;

        onReorderRef.current(dragItem.id, folder.id);

        // Mutate the drag item's index so the next hover sees the updated position.
        dragItem.index = index;
      },
    }),
    [folder.id, index]
  );

  // Drag handle only initiates the drag; full item is the drop target
  drag(dragHandleRef);
  drop(itemRef);

  // Suppress native drag ghost — visual feedback is the opacity change + drop indicator
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  return (
    // A <ul> may only directly contain <li> elements (axe "list" rule, WCAG 1.3.1),
    // and the options button is a sibling of the row button rather than nested inside
    // it: nested interactive controls are not accessible (WCAG 4.1.2).
    <Box
      component="li"
      ref={itemRef}
      sx={{
        display: 'flex',
        listStyle: 'none',
        alignItems: 'center',
        opacity: isDragging ? 0.4 : 1,
      }}
    >
      <ListItemButton
        data-testid="smart-folder-sidebar-item"
        selected={isSelected}
        onClick={onClick}
        sx={{
          pl: 2.5,
          py: 0.5,
          flex: 1,
          minWidth: 0,
        }}
      >
        <Box
          ref={dragHandleRef}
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
          slotProps={{
            primary: {
              variant: 'body2',
              sx: {
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              },
            },
          }}
        />
      </ListItemButton>
      <IconButton
        size="small"
        aria-label={`Options for ${folder.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onMenuOpen(e);
        }}
        title="More options"
        sx={{ p: 0.25, mr: 1, opacity: 0.6, '&:hover': { opacity: 1 } }}
      >
        <MoreVertIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </Box>
  );
};
