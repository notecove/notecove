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
  useBlockedByTasks,
  useDiscoveredFromTasks,
  useExposedTasks,
} from '../../hooks/useTasks';
import AddTaskIcon from '@mui/icons-material/AddTask';
import { RelationshipGroup } from './RelationshipGroup';
import { TaskLink } from './TaskLink';
import { NestedTaskLink } from './NestedTaskLink';
import { TaskPickerDialog } from './TaskPickerDialog';
import { CreateTaskDialog } from '../CreateTaskDialog';

interface TaskRelationshipsSectionProps {
  /** ID of the task to display relationships for */
  taskId: string;
  /** Callback when a related task is clicked */
  onTaskClick?: (taskId: string) => void;
}

type PickerMode =
  | 'blocker'
  | 'blocks'
  | 'discovered'
  | 'discovered-tasks'
  | 'parent'
  | 'subtask-link'
  | null;

export function TaskRelationshipsSection({ taskId, onTaskClick }: TaskRelationshipsSectionProps) {
  const { task } = useTask(taskId);
  const { parent } = useParentTask(taskId);
  const { children } = useChildTasks(taskId);
  const { blockers, addBlocker, removeBlocker } = useBlockingTasks(taskId);
  const { blockedTasks, addBlockedBy, removeBlockedBy } = useBlockedByTasks(taskId);
  const { discoveredFrom, addDiscoveredFrom, removeDiscoveredFrom } =
    useDiscoveredFromTasks(taskId);
  const { exposedTasks, addExposed, removeExposed } = useExposedTasks(taskId);

  const [pickerMode, setPickerMode] = useState<PickerMode>(null);
  const [showCreateSubtask, setShowCreateSubtask] = useState(false);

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

  const excludeFromBlocksPicker = useMemo(() => {
    const excluded = new Set<string>([taskId]);
    blockedTasks.forEach((b) => excluded.add(b.id));
    return Array.from(excluded);
  }, [taskId, blockedTasks]);

  const excludeFromDiscoveredTasksPicker = useMemo(() => {
    const excluded = new Set<string>([taskId]);
    exposedTasks.forEach((e) => excluded.add(e.id));
    return Array.from(excluded);
  }, [taskId, exposedTasks]);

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

  const handleAddBlockedBy = useCallback(
    async (blockedTaskId: string) => {
      try {
        await addBlockedBy(blockedTaskId);
      } catch (err) {
        console.error('[TaskRelationshipsSection] Failed to add blocked task:', err);
      }
    },
    [addBlockedBy]
  );

  const handleRemoveBlockedBy = useCallback(
    async (blockedTaskId: string) => {
      try {
        await removeBlockedBy(blockedTaskId);
      } catch (err) {
        console.error('[TaskRelationshipsSection] Failed to remove blocked task:', err);
      }
    },
    [removeBlockedBy]
  );

  const handleAddExposed = useCallback(
    async (exposedTaskId: string) => {
      try {
        await addExposed(exposedTaskId);
      } catch (err) {
        console.error('[TaskRelationshipsSection] Failed to add discovered task:', err);
      }
    },
    [addExposed]
  );

  const handleRemoveExposed = useCallback(
    async (exposedTaskId: string) => {
      try {
        await removeExposed(exposedTaskId);
      } catch (err) {
        console.error('[TaskRelationshipsSection] Failed to remove discovered task:', err);
      }
    },
    [removeExposed]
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

  const handleSetParent = useCallback(
    async (parentTaskId: string) => {
      try {
        await window.electronAPI.task.update(taskId, { parentTaskId });
      } catch (err) {
        console.error('[TaskRelationshipsSection] Failed to set parent:', err);
      }
    },
    [taskId]
  );

  const handleRemoveParent = useCallback(async () => {
    try {
      await window.electronAPI.task.update(taskId, { parentTaskId: null });
    } catch (err) {
      console.error('[TaskRelationshipsSection] Failed to remove parent:', err);
    }
  }, [taskId]);

  // Set of all direct child IDs so NestedTaskLink can avoid showing duplicates
  const childIds = useMemo(() => new Set(children.map((c) => c.id)), [children]);

  // Exclude self and current parent from parent picker
  const excludeFromParentPicker = useMemo(() => {
    const excluded = new Set<string>([taskId]);
    if (parent) excluded.add(parent.id);
    // Also exclude children to prevent circular parent-child relationships
    children.forEach((c) => excluded.add(c.id));
    return Array.from(excluded);
  }, [taskId, parent, children]);

  // Exclude self and existing children from subtask link picker
  const excludeFromSubtaskLinkPicker = useMemo(() => {
    const excluded = new Set<string>([taskId]);
    children.forEach((c) => excluded.add(c.id));
    return Array.from(excluded);
  }, [taskId, children]);

  const handleLinkExistingSubtask = useCallback(
    async (childTaskId: string) => {
      try {
        await window.electronAPI.task.update(childTaskId, { parentTaskId: taskId });
      } catch (err) {
        console.error('[TaskRelationshipsSection] Failed to link existing subtask:', err);
      }
    },
    [taskId]
  );

  if (!task) {
    return null;
  }

  return (
    <Box sx={{ mt: 3 }}>
      <Typography
        variant="subtitle2"
        gutterBottom
        sx={{
          color: 'text.secondary',
        }}
      >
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
      <RelationshipGroup
        label="Parent Task"
        count={parent ? 1 : 0}
        {...(!parent && {
          onAdd: () => {
            setPickerMode('parent');
          },
        })}
        addTooltip="Set parent task"
        emptyMessage="No parent task"
      >
        {parent && (
          <TaskLink
            task={parent}
            {...(onTaskClick && {
              onClick: () => {
                onTaskClick(parent.id);
              },
            })}
            onRemove={() => void handleRemoveParent()}
          />
        )}
      </RelationshipGroup>

      {/* Subtasks */}
      <RelationshipGroup
        label="Subtasks"
        count={children.length}
        collapsible={children.length > 3}
        defaultExpanded={children.length <= 5}
        showEmpty={true}
        emptyMessage="No subtasks"
        onAdd2={() => {
          setShowCreateSubtask(true);
        }}
        add2Tooltip="Create subtask"
        add2Icon={<AddTaskIcon fontSize="small" />}
        onAdd={() => {
          setPickerMode('subtask-link');
        }}
        addTooltip="Link existing subtask"
      >
        {children.map((child) => (
          <NestedTaskLink
            key={child.id}
            task={child}
            {...(onTaskClick && { onClick: () => onTaskClick(child.id) })}
            {...(onTaskClick && { onTaskClick })}
            siblingIds={childIds}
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
        emptyMessage="Not discovered from any tasks"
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

      {/* Blocks (inverse of Blocked By) */}
      <RelationshipGroup
        label="Blocks"
        count={blockedTasks.length}
        onAdd={() => {
          setPickerMode('blocks');
        }}
        addTooltip="Add task this one blocks"
        emptyMessage="Not blocking any tasks"
      >
        {blockedTasks.map((blocked) => (
          <TaskLink
            key={blocked.id}
            task={blocked}
            {...(onTaskClick && {
              onClick: () => {
                onTaskClick(blocked.id);
              },
            })}
            onRemove={() => void handleRemoveBlockedBy(blocked.id)}
          />
        ))}
      </RelationshipGroup>

      {/* Discovered Tasks (inverse of Discovered From) */}
      <RelationshipGroup
        label="Discovered Tasks"
        count={exposedTasks.length}
        onAdd={() => {
          setPickerMode('discovered-tasks');
        }}
        addTooltip="Add discovered task"
        emptyMessage="No tasks discovered from this one"
      >
        {exposedTasks.map((exposed) => (
          <TaskLink
            key={exposed.id}
            task={exposed}
            {...(onTaskClick && {
              onClick: () => {
                onTaskClick(exposed.id);
              },
            })}
            onRemove={() => void handleRemoveExposed(exposed.id)}
          />
        ))}
      </RelationshipGroup>

      {/* Create Subtask Dialog */}
      <CreateTaskDialog
        open={showCreateSubtask}
        onClose={() => {
          setShowCreateSubtask(false);
        }}
        defaultParentTaskId={taskId}
        defaultProjectId={task.projectId}
      />

      {/* Task Picker Dialog */}
      <TaskPickerDialog
        open={pickerMode !== null}
        projectId={task.projectId}
        excludeTaskIds={
          pickerMode === 'blocker'
            ? excludeFromBlockerPicker
            : pickerMode === 'blocks'
              ? excludeFromBlocksPicker
              : pickerMode === 'parent'
                ? excludeFromParentPicker
                : pickerMode === 'subtask-link'
                  ? excludeFromSubtaskLinkPicker
                  : pickerMode === 'discovered-tasks'
                    ? excludeFromDiscoveredTasksPicker
                    : excludeFromDiscoveredPicker
        }
        title={
          pickerMode === 'blocker'
            ? 'Add Blocking Task'
            : pickerMode === 'blocks'
              ? 'Add Blocked Task'
              : pickerMode === 'parent'
                ? 'Set Parent Task'
                : pickerMode === 'subtask-link'
                  ? 'Link Existing Subtask'
                  : pickerMode === 'discovered-tasks'
                    ? 'Add Discovered Task'
                    : 'Add Discovered From'
        }
        onSelect={(selectedTaskId) => {
          if (pickerMode === 'blocker') {
            void handleAddBlocker(selectedTaskId);
          } else if (pickerMode === 'blocks') {
            void handleAddBlockedBy(selectedTaskId);
          } else if (pickerMode === 'parent') {
            void handleSetParent(selectedTaskId);
          } else if (pickerMode === 'subtask-link') {
            void handleLinkExistingSubtask(selectedTaskId);
          } else if (pickerMode === 'discovered-tasks') {
            void handleAddExposed(selectedTaskId);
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
