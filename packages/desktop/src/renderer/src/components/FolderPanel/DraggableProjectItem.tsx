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

const PROJECT_DND_TYPE = 'PROJECT_SIDEBAR_ITEM';

interface DragItem {
  id: string;
}

interface DraggableProjectItemProps {
  project: {
    id: string;
    name: string;
    deleted: boolean;
  };
  onClick: () => void;
  onMenuOpen: (event: React.MouseEvent<HTMLElement>) => void;
  onReorder: (dragId: string, hoverId: string) => void;
  onReorderEnd: () => void;
}

export const DraggableProjectItem: React.FC<DraggableProjectItemProps> = ({
  project,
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
      type: PROJECT_DND_TYPE,
      item: (): DragItem => ({ id: project.id }),
      end: () => {
        onReorderEndRef.current();
      },
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
      canDrag: () => !project.deleted,
    }),
    [project.id, project.deleted]
  );

  const [{ isOver }, drop] = useDrop(
    () => ({
      accept: PROJECT_DND_TYPE,
      hover: (dragItem: DragItem) => {
        if (dragItem.id === project.id) return;
        onReorderRef.current(dragItem.id, project.id);
      },
      collect: (monitor) => ({
        isOver: monitor.isOver(),
      }),
    }),
    [project.id]
  );

  drag(drop(ref));

  // Suppress native drag ghost — visual feedback is the opacity change + drop indicator
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  return (
    <ListItemButton
      ref={ref}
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
      <IconButton
        size="small"
        aria-label="Project options"
        onClick={(e) => {
          e.stopPropagation();
          onMenuOpen(e);
        }}
        sx={{ p: 0.25, opacity: 0.6, '&:hover': { opacity: 1 } }}
      >
        <MoreVertIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </ListItemButton>
  );
};
