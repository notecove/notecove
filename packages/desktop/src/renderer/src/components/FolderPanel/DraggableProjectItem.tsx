/**
 * DraggableProjectItem Component
 *
 * Wraps a project sidebar list item with react-dnd drag-and-drop
 * for reordering projects within the ProjectsSection.
 */

import React, { useEffect, useRef } from 'react';
import { useDrag, useDrop } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import {
  ListItemButton,
  ListItemIcon,
  ListItemText,
  IconButton,
  Typography,
  Box,
  Chip,
} from '@mui/material';
import {
  ViewKanban as ProjectIcon,
  MoreVert as MoreVertIcon,
  DragIndicator as DragIndicatorIcon,
} from '@mui/icons-material';

export const PROJECT_DND_TYPE = 'PROJECT_SIDEBAR_ITEM';

interface DragItem {
  id: string;
  name: string;
  index: number; // mutable: tracks current drag position to prevent re-triggering
}

interface DraggableProjectItemProps {
  project: {
    id: string;
    name: string;
    deleted: boolean;
  };
  index: number;
  onClick: () => void;
  onMenuOpen: (event: React.MouseEvent<HTMLElement>) => void;
  onReorder: (dragId: string, hoverId: string) => void;
  onReorderEnd: () => void;
}

export const DraggableProjectItem: React.FC<DraggableProjectItemProps> = ({
  project,
  index,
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
      type: PROJECT_DND_TYPE,
      item: (): DragItem => ({ id: project.id, name: project.name, index }),
      end: () => {
        onReorderEndRef.current();
      },
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
      canDrag: () => !project.deleted,
    }),
    [project.id, project.name, project.deleted, index]
  );

  const [, drop] = useDrop(
    () => ({
      accept: PROJECT_DND_TYPE,
      hover: (dragItem: DragItem, monitor) => {
        if (dragItem.id === project.id) return;
        if (!itemRef.current) return;

        const hoverBoundingRect = itemRef.current.getBoundingClientRect();
        const hoverMiddleY = (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2;
        const clientOffset = monitor.getClientOffset();
        if (!clientOffset) return;
        const hoverClientY = clientOffset.y - hoverBoundingRect.top;

        // Only trigger when cursor crosses the midpoint of the hovered item.
        // Prevents the item from flickering back immediately after a swap.
        if (dragItem.index < index && hoverClientY < hoverMiddleY) return;
        if (dragItem.index > index && hoverClientY > hoverMiddleY) return;

        onReorderRef.current(dragItem.id, project.id);

        // Mutate the drag item's index so the next hover event sees the updated position.
        dragItem.index = index;
      },
    }),
    [project.id, index]
  );

  // Drag handle only initiates the drag; full item is the drop target
  drag(dragHandleRef);
  drop(itemRef);

  // Suppress native drag ghost — ProjectItemDragLayer renders a custom ghost
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  return (
    // The options button is a sibling of the row button: nested interactive controls are not
    // accessible (WCAG 4.1.2)
    <Box
      component="li"
      ref={itemRef}
      sx={{
        display: 'flex',
        listStyle: 'none',
        alignItems: 'center',
        opacity: isDragging ? 0.4 : 1,
        '&:hover': { backgroundColor: 'action.hover' },
      }}
    >
      <ListItemButton
        onClick={onClick}
        sx={{
          pl: 2.5,
          py: 0.5,
          flex: 1,
          minWidth: 0,
          '&:hover': { backgroundColor: 'transparent' },
        }}
      >
        <Box
          ref={dragHandleRef}
          sx={{
            display: 'flex',
            alignItems: 'center',
            mr: 0.5,
            cursor: project.deleted ? 'default' : 'grab',
            color: 'text.disabled',
            '&:hover': { color: project.deleted ? 'text.disabled' : 'text.secondary' },
          }}
        >
          <DragIndicatorIcon sx={{ fontSize: 16 }} />
        </Box>
        <ListItemIcon sx={{ minWidth: 28 }}>
          <ProjectIcon
            sx={{
              fontSize: 16,
              color: project.deleted ? 'text.disabled' : 'primary.main',
            }}
          />
        </ListItemIcon>
        <ListItemText
          primary={
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Typography
                variant="body2"
                sx={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  color: project.deleted ? 'text.disabled' : undefined,
                }}
              >
                {project.name}
              </Typography>
              {project.deleted && (
                <Chip
                  label="Deleted"
                  size="small"
                  color="error"
                  variant="outlined"
                  sx={{ height: 18, '& .MuiChip-label': { px: 0.5, fontSize: '0.65rem' } }}
                />
              )}
            </Box>
          }
        />
      </ListItemButton>
      <IconButton
        size="small"
        aria-label={`Options for ${project.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onMenuOpen(e);
        }}
        sx={{ p: 0.5, mr: 1, opacity: 0.6, '&:hover': { opacity: 1 } }}
      >
        <MoreVertIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </Box>
  );
};
