/**
 * Project Window Component
 *
 * Standalone window for viewing a project's tasks in Kanban or List view.
 * Features two-panel layout: main content (Kanban/List) + task detail pane.
 */

import React, { useState, useCallback } from 'react';
import { Box } from '@mui/material';
import { ProjectKanbanView } from '../ProjectKanbanView';
import { TaskListView } from '../TaskListView';
import { TaskDetailPanel } from '../TaskDetailPanel';
import { ProjectWindowHeader } from './ProjectWindowHeader';
import { ResizableSplitter } from '../common/ResizableSplitter';

interface ProjectWindowProps {
  /** Project ID to display */
  projectId: string;
}

export const ProjectWindow: React.FC<ProjectWindowProps> = ({ projectId }) => {
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const hasLoadedInitialViewMode = React.useRef(false);

  // Load view mode preference on mount
  React.useEffect(() => {
    const loadViewMode = async (): Promise<void> => {
      try {
        console.log(`[ProjectWindow] Loading view mode for project ${projectId}...`);
        const savedMode = await window.electronAPI.project.getViewMode(projectId);
        console.log(`[ProjectWindow] Got saved view mode for project ${projectId}: ${savedMode}`);
        setViewMode(savedMode);
        hasLoadedInitialViewMode.current = true;
      } catch (error) {
        console.error('[ProjectWindow] Failed to load view mode:', error);
        hasLoadedInitialViewMode.current = true;
      }
    };
    void loadViewMode();
  }, [projectId]);

  // Save view mode preference when it changes (but not on initial load)
  React.useEffect(() => {
    // Don't save on mount - wait until we've loaded the initial value
    if (!hasLoadedInitialViewMode.current) {
      return;
    }

    const saveViewMode = async (): Promise<void> => {
      try {
        console.log(`[ProjectWindow] Saving view mode for project ${projectId}: ${viewMode}`);
        await window.electronAPI.project.setViewMode(projectId, viewMode);
        console.log(
          `[ProjectWindow] Successfully saved view mode for project ${projectId}: ${viewMode}`
        );
      } catch (error) {
        console.error('[ProjectWindow] Failed to save view mode:', error);
      }
    };
    void saveViewMode();
  }, [projectId, viewMode]);

  const handleTaskSelect = useCallback((taskId: string | null) => {
    setSelectedTaskId(taskId);
  }, []);

  const handleViewModeToggle = useCallback(() => {
    setViewMode((prev) => (prev === 'kanban' ? 'list' : 'kanban'));
  }, []);

  // Listen for task deletion events - deselect if the selected task is deleted
  React.useEffect(() => {
    const handleTaskDeleted = (_event: unknown, data: { taskId: string; projectId: string }) => {
      if (data.projectId === projectId && data.taskId === selectedTaskId) {
        console.log(`[ProjectWindow] Task ${data.taskId} was deleted, deselecting`);
        setSelectedTaskId(null);
      }
    };

    window.electronAPI.on('task:deleted', handleTaskDeleted);

    return () => {
      window.electronAPI.off('task:deleted', handleTaskDeleted);
    };
  }, [projectId, selectedTaskId]);

  return (
    <Box
      sx={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Header with project name, view toggle, etc. */}
      <ProjectWindowHeader
        projectId={projectId}
        viewMode={viewMode}
        onViewModeToggle={handleViewModeToggle}
      />

      {/* Two-panel layout: main content + task detail */}
      <ResizableSplitter
        initialWidth={400}
        minWidth={200}
        maxWidth={800}
        leftPanel={
          viewMode === 'kanban' ? (
            <ProjectKanbanView
              projectId={projectId}
              selectedTaskId={selectedTaskId}
              onTaskSelect={handleTaskSelect}
              onTaskDoubleClick={handleTaskSelect}
            />
          ) : (
            <TaskListView
              projectId={projectId}
              selectedTaskId={selectedTaskId}
              onTaskSelect={handleTaskSelect}
              onTaskDoubleClick={handleTaskSelect}
            />
          )
        }
        rightPanel={
          selectedTaskId ? (
            <TaskDetailPanel
              taskId={selectedTaskId}
              onTaskClick={handleTaskSelect}
              onClose={() => handleTaskSelect(null)}
            />
          ) : (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'text.secondary',
                p: 3,
                textAlign: 'center',
                height: '100%',
              }}
            >
              Select a task to view details
            </Box>
          )
        }
      />
    </Box>
  );
};
