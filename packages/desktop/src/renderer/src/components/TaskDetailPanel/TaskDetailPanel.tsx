/**
 * Task Detail Panel
 *
 * Main panel for viewing and editing task details.
 * Displays task metadata, editor, relationships, and comments.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { Box, CircularProgress, Alert, useTheme, IconButton, Tooltip } from '@mui/material';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import { Panel, Group, Separator } from 'react-resizable-panels';
import type { Editor } from '@tiptap/react';
import {
  useTask,
  useProject,
  useProjectStates,
  useProjectTypes,
  useProjectFieldVisibility,
} from '../../hooks/useTasks';
import { useCollapsibleSidePanel } from '../../hooks/useCollapsibleSidePanel';
import { TaskBreadcrumb } from './TaskBreadcrumb';
import { TaskDetailHeader } from './TaskDetailHeader';
import { TaskDetailMetadata } from './TaskDetailMetadata';
import { MoveToProjectDialog } from './MoveToProjectDialog';
import { TaskCommentsSection, type TaskCommentsSectionHandle } from '../TaskCommentsSection';
import { TaskRelationshipsSection } from '../TaskRelationshipsSection';
import { UnsavedCommentStateChangeDialog } from '../UnsavedCommentStateChangeDialog';
import { TipTapEditor } from '../EditorPanel/TipTapEditor';
import { SearchPanel } from '../EditorPanel/SearchPanel';
import { HistoryView } from '../HistoryView/HistoryView';
import { BacklinksPanel } from '../BacklinksPanel';
import { AttachmentsPanel } from '../AttachmentsPanel';
import { shouldWarnOnStateChangeWithUnsavedComment } from '../../utils/warn-on-state-change';

interface TaskUpdatePayload {
  title?: string;
  folderId?: string | null;
  stateId?: string;
  priority?: 1 | 2 | 3 | 4 | 5;
  typeId?: string | null;
  typeIds?: string[];
  color?: string | null;
  projectId?: string;
  parentTaskId?: string | null;
  assigneeId?: string | null;
}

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
  /** Whether to show the backlinks side panel */
  showBacklinksPanel?: boolean;
  /** Callback when the backlinks panel should close */
  onBacklinksPanelClose?: () => void;
  /** Whether the back button should be enabled */
  canGoBack?: boolean | undefined;
  /** Whether the forward button should be enabled */
  canGoForward?: boolean | undefined;
  /** Called when the user clicks the back button */
  onGoBack?: (() => void) | undefined;
  /** Called when the user clicks the forward button */
  onGoForward?: (() => void) | undefined;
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
  showBacklinksPanel = false,
  onBacklinksPanelClose,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
}: TaskDetailPanelProps) {
  const theme = useTheme();
  // Search term state managed locally (matching EditorPanel's pattern)
  const [searchTerm, setSearchTerm] = useState('');
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [commentCount, setCommentCount] = useState(0);
  // Attachments side panel — local to this component (unlike notes, where
  // EditorPanel's equivalent state is lifted to App.tsx), since nothing else
  // needs to read or synchronize it across panes.
  const [showAttachmentsPanel, setShowAttachmentsPanel] = useState(false);
  // Backlinks and attachments share one side-panel slot (gh#9c) — opening one
  // must close the other, since both rendering at once would stack in the
  // same slot.
  useEffect(() => {
    if (showBacklinksPanel) {
      setShowAttachmentsPanel(false);
    }
  }, [showBacklinksPanel]);
  // Imperative handle onto the comments section, used to check for an
  // unsaved draft before letting a stateId-only update through (GH #79).
  const commentsSectionRef = useRef<TaskCommentsSectionHandle>(null);
  // Scroll anchor for jumping to the top of the comments section (GH #98) — a
  // plain DOM ref on the wrapping Box, since the imperative handle above
  // exposes component behavior (hasUnsavedDraft), not a DOM node to scroll to.
  const commentsAnchorRef = useRef<HTMLDivElement>(null);
  const handleJumpToComments = useCallback(() => {
    commentsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  // Scroll-to-top floating button (GH #98) — shown once the header area has
  // scrolled off, not as soon as any scrolling happens. Threshold is the
  // description editor's TOP edge (gh#125), not the metadata block's bottom:
  // State/Type/Priority now live in the header (out of the scrollable
  // region), so the metadata block above the editor can be very short or
  // render nothing at all (e.g. when Assignee is hidden), making its own
  // bottom edge an unreliable threshold.
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const descriptionBoxRef = useRef<HTMLDivElement>(null);
  const [showScrollToTop, setShowScrollToTop] = useState(false);
  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    const descriptionBox = descriptionBoxRef.current;
    if (!container || !descriptionBox) return;
    const threshold = descriptionBox.offsetTop;
    setShowScrollToTop(container.scrollTop > threshold);
  }, []);
  const handleScrollToTop = useCallback(() => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);
  // Reset on task switch (GH #98) — the panel isn't remounted when taskId
  // changes, so without this the button can stay stuck visible from the
  // previously viewed task until a new scroll event recomputes it.
  useEffect(() => {
    setShowScrollToTop(false);
  }, [taskId]);
  const [pendingStateId, setPendingStateId] = useState<string | null>(null);
  // Editor instance from TipTapEditor — used to render SearchPanel outside the scroll container
  const [taskEditor, setTaskEditor] = useState<Editor | null>(null);
  const handleEditorReady = useCallback((editor: Editor | null) => {
    setTaskEditor(editor);
  }, []);

  // Data hooks — must be above the expand/collapse effect so `loading` is in scope
  const { task, loading: taskLoading, error: taskError } = useTask(taskId);
  const { project, loading: projectLoading } = useProject(task?.projectId ?? null);
  const { states, loading: statesLoading } = useProjectStates(task?.projectId ?? null);
  const { types, loading: typesLoading } = useProjectTypes(task?.projectId ?? null);
  const { fieldVisibility } = useProjectFieldVisibility(task?.projectId ?? null);

  const loading = taskLoading || projectLoading || statesLoading || typesLoading;

  // Expand/collapse side panel based on showBacklinksPanel/showAttachmentsPanel.
  //
  // `ready` (!loading) is passed through so the effect re-runs when the loading
  // spinner is replaced by the Group: during loading sidePanelRef is
  // null (Panel not in the tree), so the effect returns early; once loading
  // completes the Panel mounts and the ref becomes valid.
  const sidePanelOpen = showBacklinksPanel || showAttachmentsPanel;
  const {
    panelRef: sidePanelRef,
    savedSize: savedPanelSize,
    handleLayoutChanged: handleSidePanelLayoutChanged,
  } = useCollapsibleSidePanel(sidePanelOpen, 'task-side-panel', !loading);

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

  const applyUpdate = async (updates: TaskUpdatePayload) => {
    try {
      await window.electronAPI.task.update(taskId, updates);
    } catch (err) {
      console.error('[TaskDetailPanel] Failed to update task:', err);
    }
  };

  const handleUpdate = async (updates: TaskUpdatePayload) => {
    const stateId = updates.stateId;
    const isStateIdOnlyUpdate = stateId !== undefined && Object.keys(updates).length === 1;
    if (isStateIdOnlyUpdate) {
      const hasUnsavedDraft = commentsSectionRef.current?.hasUnsavedDraft() ?? false;
      if (hasUnsavedDraft && (await shouldWarnOnStateChangeWithUnsavedComment())) {
        setPendingStateId(stateId);
        return;
      }
    }
    await applyUpdate(updates);
  };

  const handleTitleUpdate = (title: string) => {
    void handleUpdate({ title });
  };

  return (
    <Box
      data-testid="task-detail-panel"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        bgcolor: 'background.paper',
        position: 'relative',
      }}
    >
      <TaskBreadcrumb
        sdId={task.sdId}
        folderId={task.folderId}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        onGoBack={onGoBack}
        onGoForward={onGoForward}
      />

      <TaskDetailHeader
        task={task}
        project={project}
        states={states}
        types={types}
        onUpdate={handleUpdate}
        fieldVisibility={fieldVisibility}
        commentCount={commentCount}
        onTitleUpdate={handleTitleUpdate}
        onJumpToComments={handleJumpToComments}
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

      {pendingStateId !== null && (
        <UnsavedCommentStateChangeDialog
          open
          onCancel={() => {
            setPendingStateId(null);
          }}
          onChangeAnyway={() => {
            const stateId = pendingStateId;
            setPendingStateId(null);
            void applyUpdate({ stateId });
          }}
        />
      )}

      {/* Main content + optional backlinks side panel */}
      <Group
        orientation="horizontal"
        style={{ flex: 1, minHeight: 0 }}
        onLayoutChanged={handleSidePanelLayoutChanged}
      >
        <Panel
          id="task-main"
          style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
        >
          <Box sx={{ position: 'relative', flex: 1, display: 'flex', minHeight: 0 }}>
            <Box
              ref={scrollContainerRef}
              onScroll={handleScroll}
              data-testid="task-detail-scroll-container"
              sx={{
                flex: 1,
                overflow: 'auto',
                // No padding-top: sticky toolbar must align with the scroll
                // container's border-box top. Padding-top would create a gap
                // between the container edge and the stuck toolbar where content
                // bleeds through. Top spacing is applied to the metadata wrapper.
                pt: 0,
                // Keep keyboard-focused fields out from under the sticky toolbar (WCAG 2.4.11)
                scrollPaddingTop: '56px',
                px: 2,
                pb: 2,
              }}
            >
              <Box data-testid="task-metadata-box" sx={{ pt: 2 }}>
                <TaskDetailMetadata
                  task={task}
                  onUpdate={handleUpdate}
                  fieldVisibility={fieldVisibility}
                />
              </Box>

              {/* Task description editor — overflow:clip allows the sticky toolbar to
                  escape the wrapper and stick to the scroll container, while still
                  visually clipping content to the border-radius corners. */}
              <Box
                ref={descriptionBoxRef}
                data-testid="task-description-box"
                sx={{
                  mt: 3,
                  border: 1,
                  borderColor: 'divider',
                  borderRadius: 1,
                  minHeight: 200,
                  overflow: 'clip',
                }}
              >
                <TipTapEditor
                  key={task.id}
                  noteId={task.id}
                  itemType="task"
                  onTaskClick={onTaskClick}
                  {...(onNavigateToNote && { onNavigateToNote })}
                  onEditorReady={handleEditorReady}
                  onAttachmentsPanelClick={() => {
                    setShowAttachmentsPanel((prev) => {
                      const next = !prev;
                      if (next && showBacklinksPanel) {
                        onBacklinksPanelClose?.();
                      }
                      return next;
                    });
                  }}
                  hideCommentButtons={true}
                  skipWindowStateReport={true}
                  stickyToolbar={true}
                />
              </Box>

              {/* Relationships section */}
              {fieldVisibility.relationships && (
                <TaskRelationshipsSection taskId={taskId} {...(onTaskClick && { onTaskClick })} />
              )}

              {/* Comments section */}
              {fieldVisibility.discussion && (
                <Box ref={commentsAnchorRef} data-testid="task-comments-section-anchor">
                  <TaskCommentsSection
                    ref={commentsSectionRef}
                    taskId={taskId}
                    onCommentCountChange={setCommentCount}
                    {...(onNavigateToNote && { onOpenNote: onNavigateToNote })}
                    {...(onTaskClick && { onOpenTask: onTaskClick })}
                  />
                </Box>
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

            {/* Floating scroll-to-top button — only shown once scrolled past the
                metadata block's state/type pulldowns (GH #98, GH #105) */}
            {showScrollToTop && (
              <Tooltip title="Scroll to top">
                <IconButton
                  onClick={handleScrollToTop}
                  aria-label="Scroll to top"
                  sx={{
                    position: 'absolute',
                    bottom: 16,
                    right: 16,
                    bgcolor: 'background.paper',
                    boxShadow: 3,
                    '&:hover': { bgcolor: 'action.hover' },
                  }}
                >
                  <KeyboardArrowUpIcon />
                </IconButton>
              </Tooltip>
            )}
          </Box>
        </Panel>

        {/* Resize handle - only visible when side panel is open */}
        <Separator>
          <Box
            sx={{
              width: '4px',
              height: '100%',
              backgroundColor: sidePanelOpen ? theme.palette.divider : 'transparent',
              cursor: sidePanelOpen ? 'col-resize' : 'default',
              '&:hover': {
                backgroundColor: sidePanelOpen ? theme.palette.primary.main : 'transparent',
              },
              '&:active': {
                backgroundColor: sidePanelOpen ? theme.palette.primary.dark : 'transparent',
              },
            }}
          />
        </Separator>

        {/* Side panel (Backlinks or Attachments) */}
        <Panel
          id="task-side-panel"
          panelRef={sidePanelRef}
          defaultSize={sidePanelOpen ? `${savedPanelSize}%` : '0'}
          minSize="0"
          maxSize="50"
          collapsible
        >
          <Box
            sx={{
              height: '100%',
              overflow: 'hidden',
              borderLeft: sidePanelOpen ? `1px solid ${theme.palette.divider}` : 'none',
              backgroundColor: theme.palette.background.paper,
            }}
          >
            {showBacklinksPanel && (
              <BacklinksPanel
                noteId={taskId}
                onClose={() => {
                  onBacklinksPanelClose?.();
                }}
                onNavigateToNote={(noteId) => {
                  onNavigateToNote?.(noteId);
                }}
                onTaskClick={(id) => {
                  onTaskClick?.(id);
                }}
              />
            )}
            {showAttachmentsPanel && (
              <AttachmentsPanel
                itemType="task"
                itemId={taskId}
                sdId={task.sdId}
                onClose={() => {
                  setShowAttachmentsPanel(false);
                }}
              />
            )}
          </Box>
        </Panel>
      </Group>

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
