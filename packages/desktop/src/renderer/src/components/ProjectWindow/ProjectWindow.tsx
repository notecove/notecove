/**
 * Project Window Component
 *
 * Standalone window for viewing a project's tasks in Kanban or List view.
 * Features two-panel layout: main content (Kanban/List) + task detail pane.
 */

import React, { useState, useCallback, useEffect } from 'react';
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
  const [searchQuery, setSearchQuery] = useState('');
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const hasLoadedInitialViewMode = React.useRef(false);

  // Open a note in a new minimal window (project windows don't have a note editor pane)
  const handleNavigateToNote = useCallback((noteId: string, headingId?: string) => {
    void window.electronAPI.testing.createWindow({
      noteId,
      ...(headingId && { headingId }),
      minimal: true,
    });
  }, []);

  // Separate split widths for Kanban and List views
  const [kanbanSplitWidth, setKanbanSplitWidth] = useState(400);
  const [listSplitWidth, setListSplitWidth] = useState(700); // 50/50 default for list view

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

  const handleSplitWidthChange = useCallback(
    (width: number) => {
      if (viewMode === 'kanban') {
        setKanbanSplitWidth(width);
      } else {
        setListSplitWidth(width);
      }
    },
    [viewMode]
  );

  const handleSearchChange = useCallback((query: string) => {
    setSearchQuery(query);
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
  }, []);

  // Listen for task deletion events - deselect if the selected task is deleted
  React.useEffect(() => {
    const unsubscribe = window.electronAPI.task.onDeleted((data) => {
      if (data.projectId === projectId && data.taskId === selectedTaskId) {
        console.log(`[ProjectWindow] Task ${data.taskId} was deleted, deselecting`);
        setSelectedTaskId(null);
      }
    });

    return unsubscribe;
  }, [projectId, selectedTaskId]);

  // Listen for task selection events (from task link clicks in other windows)
  React.useEffect(() => {
    const unsubscribe = window.electronAPI.project.onSelectTask((data) => {
      if (data.projectId === projectId) {
        console.log(`[ProjectWindow] Received selectTask event for task ${data.taskId}`);
        setSelectedTaskId(data.taskId);
      }
    });

    return unsubscribe;
  }, [projectId]);

  // Close search panel when selected task changes
  useEffect(() => {
    setSearchPanelOpen(false);
  }, [selectedTaskId]);

  // Cmd+F keyboard handler for in-editor search (for E2E test compatibility)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key.toLowerCase() === 'f' && !event.shiftKey && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        if (selectedTaskId) {
          setSearchPanelOpen(true);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [selectedTaskId]);

  // Listen for menu "Find in Editor" command
  useEffect(() => {
    const cleanup = window.electronAPI.menu.onFindInNote(() => {
      if (selectedTaskId) {
        setSearchPanelOpen(true);
      }
    });

    return cleanup;
  }, [selectedTaskId]);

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
        onTaskCreated={handleTaskSelect}
        searchQuery={searchQuery}
        onSearchChange={handleSearchChange}
        onClearSearch={handleClearSearch}
      />

      {/* Two-panel layout: main content + task detail (or full-width when no task selected) */}
      {selectedTaskId ? (
        <ResizableSplitter
          key={viewMode} // Re-initialize splitter when view mode changes
          initialWidth={viewMode === 'kanban' ? kanbanSplitWidth : listSplitWidth}
          minWidth={200}
          maxWidth={1000}
          onWidthChange={handleSplitWidthChange}
          leftPanel={
            viewMode === 'kanban' ? (
              <ProjectKanbanView
                projectId={projectId}
                selectedTaskId={selectedTaskId}
                onTaskSelect={handleTaskSelect}
                onTaskDoubleClick={handleTaskSelect}
                hideProjectName={true}
                searchQuery={searchQuery}
              />
            ) : (
              <TaskListView
                projectId={projectId}
                selectedTaskId={selectedTaskId}
                onTaskSelect={handleTaskSelect}
                onTaskDoubleClick={handleTaskSelect}
                searchQuery={searchQuery}
              />
            )
          }
          rightPanel={
            <TaskDetailPanel
              taskId={selectedTaskId}
              onTaskClick={handleTaskSelect}
              onNavigateToNote={handleNavigateToNote}
              onClose={() => handleTaskSelect(null)}
              showSearchPanel={searchPanelOpen}
              onSearchPanelClose={() => setSearchPanelOpen(false)}
            />
          }
        />
      ) : (
        <Box sx={{ flex: 1, overflow: 'hidden' }}>
          {viewMode === 'kanban' ? (
            <ProjectKanbanView
              projectId={projectId}
              selectedTaskId={selectedTaskId}
              onTaskSelect={handleTaskSelect}
              onTaskDoubleClick={handleTaskSelect}
              hideProjectName={true}
              searchQuery={searchQuery}
            />
          ) : (
            <TaskListView
              projectId={projectId}
              selectedTaskId={selectedTaskId}
              onTaskSelect={handleTaskSelect}
              onTaskDoubleClick={handleTaskSelect}
              searchQuery={searchQuery}
            />
          )}
        </Box>
      )}
    </Box>
  );
};
