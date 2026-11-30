/**
 * Project Window Component
 *
 * Standalone window for viewing a project's tasks in Kanban or List view.
 * Features two-panel layout: main content (Kanban/List) + task detail pane.
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Box } from '@mui/material';
import { MENU_CHANNELS, type KanbanColumnFilter } from '@notecove/shared';
import { openTaskCard } from '../../utils/open-card';
import { focusGuardedMenuHandler } from '../../utils/menu-command-guard';
import { ProjectKanbanView } from '../ProjectKanbanView';
import { TaskListView } from '../TaskListView';
import { TaskDetailPanel } from '../TaskDetailPanel';
import { ProjectWindowHeader } from './ProjectWindowHeader';
import { useNavigationHistory } from '../../hooks/useNavigationHistory';
import { useProjectAdhocFilter } from '../../hooks/useProjectAdhocFilter';

interface ProjectWindowProps {
  /** Project ID to display */
  projectId: string;
  /**
   * Task to select as soon as the window mounts, e.g. when the window was
   * created specifically to show a task (go-to-ticket from an unfurl card).
   * Selecting it here avoids the race where the main process fires
   * `project:selectTask` before this component has mounted and subscribed
   * its listener (see `onSelectTask` effect below).
   */
  initialTaskId?: string | null;
}

export const ProjectWindow: React.FC<ProjectWindowProps> = ({ projectId, initialTaskId }) => {
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(initialTaskId ?? null);
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [searchQuery, setSearchQuery] = useState('');
  // Structured ad hoc filter from the filter popover (session-only, per window)
  const [adhocFilter, setAdhocFilter] = useState<KanbanColumnFilter>({});
  const searchInputRef = useRef<HTMLInputElement>(null);
  // Computed once here and shared by the header and both views
  const adhoc = useProjectAdhocFilter(projectId, searchQuery, adhocFilter);
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [backlinksOpen, setBacklinksOpen] = useState(false);
  const [historyPanelOpen, setHistoryPanelOpen] = useState(false);
  const hasLoadedInitialViewMode = React.useRef(false);

  // Navigation history (browser-style back/forward) for tasks viewed in this window's
  // own detail pane. This window is its own BrowserWindow/renderer process, so it
  // cannot share the main app window's useSelectionState() instance and needs its own.
  const {
    canGoBack,
    canGoForward,
    isEmpty: historyIsEmpty,
    push: pushHistory,
    goBack: historyGoBack,
    goForward: historyGoForward,
  } = useNavigationHistory();

  // Flag set synchronously before a goBack/goForward setState call so that
  // handleTaskSelect doesn't double-push the entry being restored.
  const navigatingHistoryRef = useRef(false);

  // Seed the history with the initial selection (mirrors useSelectionState.ts)
  useEffect(() => {
    if (!historyIsEmpty) return;
    if (selectedTaskId) {
      pushHistory({ type: 'task', id: selectedTaskId });
    }
  }, [historyIsEmpty, selectedTaskId, pushHistory]);

  const goBack = useCallback(() => {
    const entry = historyGoBack();
    if (!entry) return;
    navigatingHistoryRef.current = true;
    setSelectedTaskId(entry.id);
    navigatingHistoryRef.current = false;
  }, [historyGoBack]);

  const goForward = useCallback(() => {
    const entry = historyGoForward();
    if (!entry) return;
    navigatingHistoryRef.current = true;
    setSelectedTaskId(entry.id);
    navigatingHistoryRef.current = false;
  }, [historyGoForward]);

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

  const handleTaskSelect = useCallback(
    (taskId: string | null) => {
      if (taskId && !navigatingHistoryRef.current) {
        pushHistory({ type: 'task', id: taskId });
      }
      setSelectedTaskId(taskId);
    },
    [pushHistory]
  );

  const handleTaskDoubleClick = useCallback(
    (taskId: string) => {
      if (!navigatingHistoryRef.current) {
        pushHistory({ type: 'task', id: taskId });
      }
      setSelectedTaskId(taskId);
      void openTaskCard(taskId);
    },
    [pushHistory]
  );

  const handleViewModeToggle = useCallback(() => {
    setViewMode((prev) => (prev === 'kanban' ? 'list' : 'kanban'));
  }, []);

  const splitWidth = viewMode === 'kanban' ? kanbanSplitWidth : listSplitWidth;
  const setSplitWidth = viewMode === 'kanban' ? setKanbanSplitWidth : setListSplitWidth;

  // Divider drag state
  const [isDraggingDivider, setIsDraggingDivider] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleDividerMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsDraggingDivider(true);
  }, []);

  useEffect(() => {
    if (!isDraggingDivider) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!containerRef.current) return;
      const containerRect = containerRef.current.getBoundingClientRect();
      const newWidth = Math.max(200, Math.min(1000, containerRect.right - e.clientX));
      setSplitWidth(newWidth);
    };

    const handleMouseUp = () => setIsDraggingDivider(false);

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isDraggingDivider, setSplitWidth]);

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

  // Cmd+Shift+F / menu "Find Note": focus the task search box
  useEffect(() => {
    const focusSearch = (): void => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key.toLowerCase() === 'f' && event.shiftKey && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        focusSearch();
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    const cleanup = window.electronAPI.menu.onFind(focusSearch);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      cleanup();
    };
  }, []);

  // Listen for menu "Find in Editor" command
  useEffect(() => {
    const cleanup = window.electronAPI.menu.onFindInNote(() => {
      if (selectedTaskId) {
        setSearchPanelOpen(true);
      }
    });

    return cleanup;
  }, [selectedTaskId]);

  // Listen for menu "View Backlinks" command
  useEffect(() => {
    const cleanup = window.electronAPI.menu.onViewBacklinks(
      focusGuardedMenuHandler(() => {
        if (selectedTaskId) {
          setBacklinksOpen((prev) => !prev);
        }
      }, MENU_CHANNELS.viewBacklinks)
    );

    return cleanup;
  }, [selectedTaskId]);

  // Close backlinks panel when selected task changes
  useEffect(() => {
    setBacklinksOpen(false);
  }, [selectedTaskId]);

  // Listen for menu "View History" command
  useEffect(() => {
    const cleanup = window.electronAPI.menu.onViewHistory(
      focusGuardedMenuHandler(() => {
        if (selectedTaskId) {
          setHistoryPanelOpen(true);
        }
      }, MENU_CHANNELS.viewHistory)
    );

    return cleanup;
  }, [selectedTaskId]);

  // Close history panel when selected task changes
  useEffect(() => {
    setHistoryPanelOpen(false);
  }, [selectedTaskId]);

  // Listen for menu "Print" command (gh#104 — ProjectWindow had no Print handler at all).
  // Focus-guarded (GH #72 pattern) because safeBroadcast sends menu:print to every open
  // window, including background Project Windows; without the guard this handler would
  // fire here even when a different window is focused. This window's print handling is
  // intentionally separate from useMenuHandlers' (App.tsx) onPrint listener — the latter
  // is skipped in projectWindowMode specifically to avoid both firing for the same
  // broadcast in this window.
  useEffect(() => {
    const cleanup = window.electronAPI.menu.onPrint(
      focusGuardedMenuHandler(() => {
        if (selectedTaskId) {
          void window.electronAPI.window
            .openPrintPreviewForTask(selectedTaskId)
            .then((result) => {
              if (!result.success) {
                console.error(
                  '[ProjectWindow] Failed to open print preview for task:',
                  result.error
                );
              }
            })
            .catch((error: unknown) => {
              console.error('[ProjectWindow] Error opening print preview for task:', error);
            });
        }
      }, MENU_CHANNELS.print)
    );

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
        adhocFilter={adhocFilter}
        onAdhocFilterChange={setAdhocFilter}
        searchInputRef={searchInputRef}
        adhoc={adhoc}
      />

      {/* Two-panel layout: view always in stable position, detail panel alongside */}
      <Box ref={containerRef} sx={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        {/* Left panel - always stable (never remounts on selection change) */}
        <Box sx={{ flex: 1, overflow: 'hidden' }}>
          {viewMode === 'kanban' ? (
            <ProjectKanbanView
              projectId={projectId}
              selectedTaskId={selectedTaskId}
              onTaskSelect={handleTaskSelect}
              onTaskDoubleClick={handleTaskDoubleClick}
              hideProjectName={true}
              searchQuery={searchQuery}
              adhocFilter={adhocFilter}
              onAdhocFilterChange={setAdhocFilter}
              adhoc={adhoc}
            />
          ) : (
            <TaskListView
              projectId={projectId}
              selectedTaskId={selectedTaskId}
              onTaskSelect={handleTaskSelect}
              onTaskDoubleClick={handleTaskDoubleClick}
              searchQuery={searchQuery}
              adhocFilter={adhocFilter}
              adhoc={adhoc}
            />
          )}
        </Box>

        {/* Draggable divider + detail panel (only when a task is selected) */}
        {selectedTaskId && (
          <>
            <Box
              onMouseDown={handleDividerMouseDown}
              sx={{
                width: 8,
                cursor: 'col-resize',
                backgroundColor: isDraggingDivider ? 'primary.main' : 'divider',
                transition: isDraggingDivider ? 'none' : 'background-color 0.2s',
                '&:hover': { backgroundColor: 'primary.light' },
                flexShrink: 0,
              }}
            />
            <Box sx={{ width: splitWidth, overflow: 'hidden', flexShrink: 0 }}>
              <TaskDetailPanel
                taskId={selectedTaskId}
                onTaskClick={handleTaskSelect}
                onNavigateToNote={handleNavigateToNote}
                onClose={() => handleTaskSelect(null)}
                showSearchPanel={searchPanelOpen}
                onSearchPanelClose={() => setSearchPanelOpen(false)}
                showBacklinksPanel={backlinksOpen}
                onBacklinksPanelClose={() => setBacklinksOpen(false)}
                showHistoryPanel={historyPanelOpen}
                onHistoryPanelClose={() => setHistoryPanelOpen(false)}
                canGoBack={canGoBack}
                canGoForward={canGoForward}
                onGoBack={goBack}
                onGoForward={goForward}
              />
            </Box>
          </>
        )}
      </Box>
    </Box>
  );
};
