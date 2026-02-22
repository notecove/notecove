/**
 * NestedTaskLink Component
 *
 * A task link that can expand to show child tasks (grandchildren).
 * Used in the subtasks section to show nested hierarchy.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Box, IconButton, Collapse } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import type { TaskCache } from '../../types/electron';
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
  const [children, setChildren] = useState<TaskCache[]>([]);
  const [loaded, setLoaded] = useState(false);

  const hasChildren = task.childCount > 0;
  const canExpand = hasChildren && depth < maxDepth;

  // Filter out children that are already shown as siblings at the parent level
  const visibleChildren = siblingIds ? children.filter((c) => !siblingIds.has(c.id)) : children;
  const hasVisibleChildren = visibleChildren.length > 0;

  // Build sibling IDs for the next level so nested expansions also filter duplicates
  const childSiblingIds = useMemo(
    () => (visibleChildren.length > 0 ? new Set(visibleChildren.map((c) => c.id)) : undefined),
    [visibleChildren]
  );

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

  // Non-expandable tasks render as plain TaskLinks
  if (!canExpand) {
    return <TaskLink task={task} {...(onClick && { onClick })} />;
  }

  const showExpandButton = !loaded || hasVisibleChildren;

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
