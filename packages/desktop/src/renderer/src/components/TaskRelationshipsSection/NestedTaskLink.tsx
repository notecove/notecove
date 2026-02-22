/**
 * NestedTaskLink Component
 *
 * A task link that can expand to show child tasks (grandchildren).
 * Used in the subtasks section to show nested hierarchy.
 */

import { useState, useEffect, useCallback } from 'react';
import { Box, IconButton, Collapse } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import type { TaskCache } from '../../types/electron';
import { TaskLink } from './TaskLink';

interface NestedTaskLinkProps {
  task: TaskCache;
  onClick?: () => void;
  onTaskClick?: (taskId: string) => void;
  depth?: number;
  maxDepth?: number;
}

export function NestedTaskLink({
  task,
  onClick,
  onTaskClick,
  depth = 0,
  maxDepth = 2,
}: NestedTaskLinkProps) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<TaskCache[]>([]);
  const [loaded, setLoaded] = useState(false);

  const hasChildren = task.childCount > 0;
  const canExpand = hasChildren && depth < maxDepth;

  // Load children on first expand
  useEffect(() => {
    if (!expanded || loaded || !hasChildren) return;

    let active = true;
    const loadChildren = async () => {
      try {
        const data = await window.electronAPI.task.getChildren(task.id);
        if (active) {
          setChildren(data);
          setLoaded(true);
        }
      } catch (err) {
        console.error(`[NestedTaskLink] Failed to load children for ${task.id}:`, err);
      }
    };

    void loadChildren();
    return () => {
      active = false;
    };
  }, [expanded, loaded, hasChildren, task.id]);

  const handleToggle = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setExpanded((prev) => !prev);
  }, []);

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center' }}>
        {canExpand ? (
          <IconButton size="small" onClick={handleToggle} sx={{ p: 0, mr: 0.25 }}>
            {expanded ? (
              <ExpandMoreIcon sx={{ fontSize: 16 }} />
            ) : (
              <ChevronRightIcon sx={{ fontSize: 16 }} />
            )}
          </IconButton>
        ) : (
          <Box sx={{ width: 20 }} /> // Spacer for alignment
        )}
        <Box sx={{ flex: 1 }}>
          <TaskLink task={task} {...(onClick && { onClick })} />
        </Box>
      </Box>

      {canExpand && (
        <Collapse in={expanded}>
          <Box sx={{ pl: 3 }}>
            {children.map((child) => (
              <NestedTaskLink
                key={child.id}
                task={child}
                {...(onTaskClick && { onClick: () => onTaskClick(child.id) })}
                {...(onTaskClick && { onTaskClick })}
                depth={depth + 1}
                maxDepth={maxDepth}
              />
            ))}
          </Box>
        </Collapse>
      )}
    </Box>
  );
}
