/**
 * Task Detail Panel
 *
 * Main panel for viewing and editing task details.
 * Displays task metadata, editor, relationships, and comments.
 */

import { useState, useCallback } from 'react';
import { Box, CircularProgress, Alert } from '@mui/material';
import type { Editor } from '@tiptap/react';
import {
  useTask,
  useProject,
  useProjectStates,
  useProjectTypes,
  useProjectFieldVisibility,
} from '../../hooks/useTasks';
import { TaskBreadcrumb } from './TaskBreadcrumb';
import { TaskDetailHeader } from './TaskDetailHeader';
import { TaskDetailMetadata } from './TaskDetailMetadata';
import { MoveToProjectDialog } from './MoveToProjectDialog';
import { TaskCommentsSection } from '../TaskCommentsSection';
import { TaskRelationshipsSection } from '../TaskRelationshipsSection';
import { TipTapEditor } from '../EditorPanel/TipTapEditor';
import { SearchPanel } from '../EditorPanel/SearchPanel';
import { HistoryView } from '../HistoryView/HistoryView';

interface TaskDetailPanelProps {
  /** ID of the task to display */
  taskId: string;
  /** Callback when a related task is clicked */
  onTaskClick?: (taskId: string) => void;
  /** Callback when the panel should close (e.g., after deletion) */
  onClose?: () => void;
  /** Callback when a note link is clicked (to navigate to the note) */
  onNavigateToNote?: (noteId: string, headingId?: string) => void;
  /** Whether to show the search panel (Cmd+F) */
  showSearchPanel?: boolean;
  /** Callback when the search panel should close */
  onSearchPanelClose?: () => void;
  /** Whether to show the full-window history overlay */
  showHistoryPanel?: boolean;
  /** Callback when the history overlay should close */
  onHistoryPanelClose?: () => void;
}

export function TaskDetailPanel({
  taskId,
  onTaskClick,
  onClose,
  onNavigateToNote,
  showSearchPanel = false,
  onSearchPanelClose,
  showHistoryPanel = false,
  onHistoryPanelClose,
}: TaskDetailPanelProps) {
  // Search term state managed locally (matching EditorPanel's pattern)
  const [searchTerm, setSearchTerm] = useState('');
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [commentCount, setCommentCount] = useState(0);
  // Editor instance from TipTapEditor — used to render SearchPanel outside the scroll container
  const [taskEditor, setTaskEditor] = useState<Editor | null>(null);
  const handleEditorReady = useCallback((editor: Editor | null) => {
    setTaskEditor(editor);
  }, []);
  const { task, loading: taskLoading, error: taskError } = useTask(taskId);
  const { project, loading: projectLoading } = useProject(task?.projectId ?? null);
  const { states, loading: statesLoading } = useProjectStates(task?.projectId ?? null);
  const { types, loading: typesLoading } = useProjectTypes(task?.projectId ?? null);
  const { fieldVisibility } = useProjectFieldVisibility(task?.projectId ?? null);

  const loading = taskLoading || projectLoading || statesLoading || typesLoading;

  if (loading) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: 200,
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (taskError) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error">Failed to load task: {taskError.message}</Alert>
      </Box>
    );
  }

  if (!task) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="warning">Task not found</Alert>
      </Box>
    );
  }

  const handleUpdate = async (updates: {
    title?: string;
    folderId?: string | null;
    stateId?: string;
    priority?: 1 | 2 | 3 | 4 | 5;
    typeId?: string | null;
    color?: string | null;
    projectId?: string;
    parentTaskId?: string | null;
  }) => {
    try {
      await window.electronAPI.task.update(taskId, updates);
    } catch (err) {
      console.error('[TaskDetailPanel] Failed to update task:', err);
    }
  };

  const handleTitleUpdate = (title: string) => {
    void handleUpdate({ title });
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        bgcolor: 'background.paper',
        position: 'relative',
      }}
    >
      <TaskBreadcrumb sdId={task.sdId} folderId={task.folderId} />

      <TaskDetailHeader
        task={task}
        project={project}
        commentCount={commentCount}
        onTitleUpdate={handleTitleUpdate}
        onMoveToProject={() => {
          setMoveDialogOpen(true);
        }}
        {...(onClose ? { onDelete: onClose, onDismiss: onClose } : {})}
      />

      {moveDialogOpen && (
        <MoveToProjectDialog
          open={moveDialogOpen}
          task={task}
          currentProject={project}
          onClose={() => {
            setMoveDialogOpen(false);
          }}
          onMoved={() => {
            // Task was moved to a different project, close the detail panel
            onClose?.();
          }}
        />
      )}

      <Box
        data-testid="task-detail-scroll-container"
        sx={{
          flex: 1,
          overflow: 'auto',
          p: 2,
        }}
      >
        <TaskDetailMetadata
          task={task}
          states={states}
          types={types}
          onUpdate={handleUpdate}
          fieldVisibility={fieldVisibility}
        />

        {/* Task description editor - uses the same TipTap editor as notes */}
        <Box
          sx={{
            mt: 3,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            minHeight: 200,
            overflow: 'hidden',
          }}
        >
          <TipTapEditor
            key={task.id}
            noteId={task.id}
            onTaskClick={onTaskClick}
            {...(onNavigateToNote && { onNavigateToNote })}
            onEditorReady={handleEditorReady}
            hideCommentButtons={true}
            skipWindowStateReport={true}
          />
        </Box>

        {/* Relationships section */}
        {fieldVisibility.relationships && (
          <TaskRelationshipsSection taskId={taskId} {...(onTaskClick && { onTaskClick })} />
        )}

        {/* Comments section */}
        {fieldVisibility.discussion && (
          <TaskCommentsSection taskId={taskId} onCommentCountChange={setCommentCount} />
        )}
      </Box>

      {/* SearchPanel rendered outside the scroll container so it stays fixed
          at the top-right of the panel while the description scrolls */}
      {showSearchPanel && onSearchPanelClose && taskEditor && (
        <SearchPanel
          editor={taskEditor}
          onClose={onSearchPanelClose}
          searchTerm={searchTerm}
          onSearchTermChange={setSearchTerm}
        />
      )}

      {/* History full-window overlay */}
      {showHistoryPanel && (
        <HistoryView
          noteId={taskId}
          noteTitle={task.title}
          onClose={onHistoryPanelClose ?? (() => {})}
          isTask={true}
        />
      )}
    </Box>
  );
}
