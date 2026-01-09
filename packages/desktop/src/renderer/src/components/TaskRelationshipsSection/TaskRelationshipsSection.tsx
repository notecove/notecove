/**
 * TaskRelationshipsSection Component
 *
 * Displays and manages task relationships:
 * - Parent task
 * - Child tasks (subtasks)
 * - Blocking tasks (blockers)
 * - Discovered-from tasks
 */

import { useState, useMemo, useCallback } from 'react';
import { Box, Typography, Alert, Divider } from '@mui/material';
import {
  useTask,
  useParentTask,
  useChildTasks,
  useBlockingTasks,
  useDiscoveredFromTasks,
} from '../../hooks/useTasks';
import { RelationshipGroup } from './RelationshipGroup';
import { TaskLink } from './TaskLink';
import { TaskPickerDialog } from './TaskPickerDialog';

interface TaskRelationshipsSectionProps {
  /** ID of the task to display relationships for */
  taskId: string;
  /** Callback when a related task is clicked */
  onTaskClick?: (taskId: string) => void;
}

type PickerMode = 'blocker' | 'discovered' | null;

export function TaskRelationshipsSection({ taskId, onTaskClick }: TaskRelationshipsSectionProps) {
  const { task } = useTask(taskId);
  const { parent } = useParentTask(taskId);
  const { children } = useChildTasks(taskId);
  const { blockers, addBlocker, removeBlocker } = useBlockingTasks(taskId);
  const { discoveredFrom, addDiscoveredFrom, removeDiscoveredFrom } =
    useDiscoveredFromTasks(taskId);

  const [pickerMode, setPickerMode] = useState<PickerMode>(null);

  // Check for circular blocking
  // A simple check - if any of our blockers have us as a blocker
  // More complex cycles would need backend support
  const hasCircularWarning = useMemo(() => {
    // For now, just return false - circular detection needs to be done on backend
    // This is a placeholder for when we add the circular check API
    return false;
  }, []);

  // Get all task IDs that should be excluded from picker
  const excludeFromBlockerPicker = useMemo(() => {
    const excluded = new Set<string>([taskId]);
    // Also exclude existing blockers
    blockers.forEach((b) => excluded.add(b.id));
    return Array.from(excluded);
  }, [taskId, blockers]);

  const excludeFromDiscoveredPicker = useMemo(() => {
    const excluded = new Set<string>([taskId]);
    // Also exclude existing discovered-from tasks
    discoveredFrom.forEach((d) => excluded.add(d.id));
    return Array.from(excluded);
  }, [taskId, discoveredFrom]);

  const handleAddBlocker = useCallback(
    async (blockerTaskId: string) => {
      try {
        await addBlocker(blockerTaskId);
      } catch (err) {
        console.error('[TaskRelationshipsSection] Failed to add blocker:', err);
      }
    },
    [addBlocker]
  );

  const handleRemoveBlocker = useCallback(
    async (blockerTaskId: string) => {
      try {
        await removeBlocker(blockerTaskId);
      } catch (err) {
        console.error('[TaskRelationshipsSection] Failed to remove blocker:', err);
      }
    },
    [removeBlocker]
  );

  const handleAddDiscoveredFrom = useCallback(
    async (sourceTaskId: string) => {
      try {
        await addDiscoveredFrom(sourceTaskId);
      } catch (err) {
        console.error('[TaskRelationshipsSection] Failed to add discovered-from:', err);
      }
    },
    [addDiscoveredFrom]
  );

  const handleRemoveDiscoveredFrom = useCallback(
    async (sourceTaskId: string) => {
      try {
        await removeDiscoveredFrom(sourceTaskId);
      } catch (err) {
        console.error('[TaskRelationshipsSection] Failed to remove discovered-from:', err);
      }
    },
    [removeDiscoveredFrom]
  );

  if (!task) {
    return null;
  }

  return (
    <Box sx={{ mt: 3 }}>
      <Typography variant="subtitle2" color="text.secondary" gutterBottom>
        Relationships
      </Typography>

      <Divider sx={{ mb: 2 }} />

      {/* Circular blocking warning */}
      {hasCircularWarning && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          Circular blocking detected. This task is part of a blocking cycle.
        </Alert>
      )}

      {/* Parent Task */}
      {parent && (
        <RelationshipGroup label="Parent Task" count={1} emptyMessage="No parent task">
          <TaskLink
            task={parent}
            {...(onTaskClick && {
              onClick: () => {
                onTaskClick(parent.id);
              },
            })}
          />
        </RelationshipGroup>
      )}

      {/* Subtasks */}
      <RelationshipGroup
        label="Subtasks"
        count={children.length}
        collapsible={children.length > 3}
        defaultExpanded={children.length <= 5}
        showEmpty={false}
      >
        {children.map((child) => (
          <TaskLink
            key={child.id}
            task={child}
            {...(onTaskClick && {
              onClick: () => {
                onTaskClick(child.id);
              },
            })}
          />
        ))}
      </RelationshipGroup>

      {/* Blocked By */}
      <RelationshipGroup
        label="Blocked By"
        count={blockers.length}
        onAdd={() => {
          setPickerMode('blocker');
        }}
        addTooltip="Add blocker"
        emptyMessage="Not blocked by any tasks"
      >
        {blockers.map((blocker) => (
          <TaskLink
            key={blocker.id}
            task={blocker}
            {...(onTaskClick && {
              onClick: () => {
                onTaskClick(blocker.id);
              },
            })}
            onRemove={() => void handleRemoveBlocker(blocker.id)}
          />
        ))}
      </RelationshipGroup>

      {/* Discovered From */}
      <RelationshipGroup
        label="Discovered From"
        count={discoveredFrom.length}
        onAdd={() => {
          setPickerMode('discovered');
        }}
        addTooltip="Add source task"
        showEmpty={false}
      >
        {discoveredFrom.map((source) => (
          <TaskLink
            key={source.id}
            task={source}
            {...(onTaskClick && {
              onClick: () => {
                onTaskClick(source.id);
              },
            })}
            onRemove={() => void handleRemoveDiscoveredFrom(source.id)}
          />
        ))}
      </RelationshipGroup>

      {/* Task Picker Dialog */}
      <TaskPickerDialog
        open={pickerMode !== null}
        projectId={task.projectId}
        excludeTaskIds={
          pickerMode === 'blocker' ? excludeFromBlockerPicker : excludeFromDiscoveredPicker
        }
        title={pickerMode === 'blocker' ? 'Add Blocking Task' : 'Add Discovered From'}
        onSelect={(selectedTaskId) => {
          if (pickerMode === 'blocker') {
            void handleAddBlocker(selectedTaskId);
          } else {
            void handleAddDiscoveredFrom(selectedTaskId);
          }
        }}
        onClose={() => {
          setPickerMode(null);
        }}
      />
    </Box>
  );
}
