/**
 * NestedTaskLink Component
 *
 * A task link that can expand to show child tasks (grandchildren).
 * Used in the subtasks section to show nested hierarchy.
 */

import { useState, useCallback, useMemo } from 'react';
import { Box, IconButton, Collapse } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import type { TaskCache } from '../../types/electron';
import { useChildTasks } from '../../hooks/useTasks';
import { TaskLink } from './TaskLink';

interface NestedTaskLinkProps {
  task: TaskCache;
  onClick?: () => void;
  onTaskClick?: (taskId: string) => void;
  /** IDs of sibling tasks already shown at this level (to avoid duplicates) */
  siblingIds?: Set<string>;
  depth?: number;
  maxDepth?: number;
}

export function NestedTaskLink({
  task,
  onClick,
  onTaskClick,
  siblingIds,
  depth = 0,
  maxDepth = 2,
}: NestedTaskLinkProps) {
  const [expanded, setExpanded] = useState(false);

  const hasChildren = task.childCount > 0;
  const canExpand = hasChildren && depth < maxDepth;

  const { children, loading } = useChildTasks(expanded && canExpand ? task.id : null);

  // Filter out children that are already shown as siblings at the parent level
  const visibleChildren = siblingIds ? children.filter((c) => !siblingIds.has(c.id)) : children;
  const hasVisibleChildren = visibleChildren.length > 0;

  // Build sibling IDs for the next level so nested expansions also filter duplicates
  const childSiblingIds = useMemo(
    () => (visibleChildren.length > 0 ? new Set(visibleChildren.map((c) => c.id)) : undefined),
    [visibleChildren]
  );

  const handleToggle = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setExpanded((prev) => !prev);
  }, []);

  // Non-expandable tasks render as plain TaskLinks
  if (!canExpand) {
    return <TaskLink task={task} {...(onClick && { onClick })} />;
  }

  // Show expand button when: not yet expanded (we know task has children), loading, or has visible children
  const showExpandButton = !expanded || loading || hasVisibleChildren;

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center' }}>
        {showExpandButton ? (
          <IconButton size="small" onClick={handleToggle} sx={{ p: 0, mr: 0.25 }}>
            {expanded ? (
              <ExpandMoreIcon sx={{ fontSize: 16 }} />
            ) : (
              <ChevronRightIcon sx={{ fontSize: 16 }} />
            )}
          </IconButton>
        ) : (
          <Box sx={{ width: 20 }} />
        )}
        <Box sx={{ flex: 1 }}>
          <TaskLink task={task} {...(onClick && { onClick })} />
        </Box>
      </Box>

      <Collapse in={expanded}>
        <Box sx={{ pl: 3 }}>
          {visibleChildren.map((child) => (
            <NestedTaskLink
              key={child.id}
              task={child}
              {...(onTaskClick && { onClick: () => onTaskClick(child.id) })}
              {...(onTaskClick && { onTaskClick })}
              {...(childSiblingIds && { siblingIds: childSiblingIds })}
              depth={depth + 1}
              maxDepth={maxDepth}
            />
          ))}
        </Box>
      </Collapse>
    </Box>
  );
}
