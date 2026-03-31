/**
 * Editor Panel Component
 *
 * Displays the TipTap note editor with formatting toolbar.
 * Includes a resizable comment panel on the right.
 */

import React, { useCallback, useEffect, useState, useRef } from 'react';
import { Alert, Box, useTheme } from '@mui/material';
import {
  Panel,
  PanelGroup,
  PanelResizeHandle,
  ImperativePanelHandle,
} from 'react-resizable-panels';
import { TipTapEditor } from './TipTapEditor';
import { HistoryView } from '../HistoryView';
import { CommentPanel } from '../CommentPanel';
import { BacklinksPanel } from '../BacklinksPanel';
import { NoteBreadcrumb } from './NoteBreadcrumb';

const SIDE_PANEL_STORAGE_KEY = 'notecove-comment-panel-size';
const DEFAULT_SIDE_PANEL_SIZE = 40; // 40% of editor width

interface EditorPanelProps {
  selectedNoteId: string | null;
  isNewlyCreated?: boolean;
  onNoteLoaded?: () => void;
  showHistoryPanel?: boolean;
  onHistoryPanelClose?: () => void;
  showSearchPanel?: boolean;
  onSearchPanelClose?: () => void;
  onNavigateToNote?: (noteId: string, headingId?: string) => void;
  /** Heading ID to scroll to after note loads */
  pendingHeadingId?: string;
  showCommentPanel?: boolean;
  onCommentPanelClose?: () => void;
  showBacklinksPanel?: boolean;
  onBacklinksPanelClose?: () => void;
  /** Called when user adds a comment - parent can use to open panel */
  onCommentAdded?: () => void;
  /** Note title for breadcrumb */
  noteTitle?: string | null;
  /** Note folder ID for breadcrumb */
  noteFolderId?: string | null;
  /** Note SD ID for breadcrumb */
  noteSdId?: string | null | undefined;
  /** Callback when a task link is clicked (to open the task) */
  onTaskClick?: ((taskId: string) => void) | undefined;
}

export const EditorPanel: React.FC<EditorPanelProps> = ({
  selectedNoteId,
  isNewlyCreated = false,
  onNoteLoaded,
  showHistoryPanel = false,
  onHistoryPanelClose,
  showSearchPanel = false,
  onSearchPanelClose,
  onNavigateToNote,
  pendingHeadingId,
  showCommentPanel = false,
  onCommentPanelClose,
  showBacklinksPanel = false,
  onBacklinksPanelClose,
  onCommentAdded,
  noteTitle,
  noteFolderId,
  noteSdId,
  onTaskClick,
}) => {
  const theme = useTheme();
  const [isNoteDeleted, setIsNoteDeleted] = useState(false);
  // Lifted search term state - retained across panel open/close, cleared on note switch
  const [searchTerm, setSearchTerm] = useState('');
  // Selected comment thread ID (for highlighting in editor and panel)
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  // Side panel ref for programmatic expand/collapse (shared by comments and backlinks)
  const sidePanelRef = useRef<ImperativePanelHandle>(null);
  // Track saved panel size
  const [savedPanelSize, setSavedPanelSize] = useState<number>(() => {
    const saved = localStorage.getItem(SIDE_PANEL_STORAGE_KEY);
    return saved ? parseFloat(saved) : DEFAULT_SIDE_PANEL_SIZE;
  });
  // Which panel is currently active in the side panel slot
  const sidePanelOpen = showCommentPanel || showBacklinksPanel;
  // Track if panel was opened via "view all" (prevents auto-close when no thread selected)
  const [openedViaViewAll, setOpenedViaViewAll] = useState(false);

  // Clear search term and selected thread when note changes
  useEffect(() => {
    setSearchTerm('');
    setSelectedThreadId(null);
    setOpenedViaViewAll(false);
  }, [selectedNoteId]);

  // Auto-close panel when no thread is selected (after a small delay to allow for switching)
  // But don't auto-close if opened via "view all" button
  useEffect(() => {
    if (!selectedThreadId && showCommentPanel && !openedViaViewAll) {
      const timer = setTimeout(() => {
        onCommentPanelClose?.();
      }, 300);
      return () => {
        clearTimeout(timer);
      };
    }
    return undefined;
  }, [selectedThreadId, showCommentPanel, onCommentPanelClose, openedViaViewAll]);

  // Expand/collapse side panel based on showCommentPanel or showBacklinksPanel
  useEffect(() => {
    const panel = sidePanelRef.current;
    if (!panel) return;

    if (sidePanelOpen) {
      panel.expand();
      panel.resize(savedPanelSize);
    } else {
      panel.collapse();
    }
  }, [sidePanelOpen, savedPanelSize]);

  // Check if the selected note is deleted
  useEffect(() => {
    if (!selectedNoteId) {
      setIsNoteDeleted(false);
      return;
    }

    const checkNoteStatus = async (): Promise<void> => {
      try {
        const metadata = await window.electronAPI.note.getMetadata(selectedNoteId);
        setIsNoteDeleted(metadata.deleted);
      } catch (err) {
        console.error('Failed to get note metadata:', err);
        setIsNoteDeleted(false);
      }
    };

    void checkNoteStatus();
  }, [selectedNoteId]);

  const handleTitleChange = useCallback(
    async (noteId: string, title: string, contentText: string) => {
      try {
        await window.electronAPI.note.updateTitle(noteId, title, contentText);
      } catch (err) {
        console.error('Failed to update note title:', err);
      }
    },
    []
  );

  // Memoized wrapper to prevent TipTapEditor from remounting when EditorPanel re-renders
  // TipTapEditor's cleanup effect includes onTitleChange in its dependencies,
  // so an unstable reference would cause the editor to be destroyed and recreated
  const stableTitleChangeHandler = useCallback(
    (noteId: string, title: string, contentText: string) => {
      void handleTitleChange(noteId, title, contentText);
    },
    [handleTitleChange]
  );

  // Save panel size when it changes
  const handlePanelResize = (sizes: number[]) => {
    const sideSize = sizes[1];
    if (sideSize && sideSize > 0) {
      setSavedPanelSize(sideSize);
      localStorage.setItem(SIDE_PANEL_STORAGE_KEY, sideSize.toString());
    }
  };

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', position: 'relative' }}>
      <PanelGroup direction="horizontal" onLayout={handlePanelResize}>
        {/* Editor Panel */}
        <Panel id="editor-panel" order={1} minSize={40}>
          <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            {/* Breadcrumb path */}
            <NoteBreadcrumb
              noteId={selectedNoteId}
              noteTitle={noteTitle}
              noteFolderId={noteFolderId}
              noteSdId={noteSdId}
            />
            {/* Show banner for deleted notes */}
            {isNoteDeleted && (
              <Alert severity="warning" sx={{ mx: 2, mt: 1, mb: 0, py: 0.5 }}>
                This note is in the trash. It is read-only.
              </Alert>
            )}
            {/* CRITICAL: Only render editor when we have a valid noteId to prevent
                creating Y.Doc with guid: null which causes orphaned CRDT updates */}
            {selectedNoteId && (
              <TipTapEditor
                key={selectedNoteId}
                noteId={selectedNoteId}
                readOnly={isNoteDeleted}
                isNewlyCreated={isNewlyCreated}
                {...(onNavigateToNote && { onNavigateToNote })}
                {...(onNoteLoaded && { onNoteLoaded })}
                {...(pendingHeadingId && { pendingHeadingId })}
                onTitleChange={stableTitleChangeHandler}
                showSearchPanel={showSearchPanel}
                {...(onSearchPanelClose && { onSearchPanelClose })}
                searchTerm={searchTerm}
                onSearchTermChange={setSearchTerm}
                selectedThreadId={selectedThreadId}
                onCommentClick={(threadId) => {
                  setSelectedThreadId(threadId);
                  setOpenedViaViewAll(false); // Clicked a specific thread
                  onCommentAdded?.(); // Open the panel when clicking on a comment
                }}
                onEditorBodyClick={() => {
                  setSelectedThreadId(null);
                }}
                onAddComment={({ threadId }) => {
                  // Select the new thread and notify parent (to open panel if needed)
                  setSelectedThreadId(threadId);
                  setOpenedViaViewAll(false); // Added a specific thread
                  onCommentAdded?.();
                }}
                onViewComments={() => {
                  // Open panel without selecting a thread
                  setOpenedViaViewAll(true);
                  onCommentAdded?.();
                }}
                onTaskClick={onTaskClick}
              />
            )}
          </Box>
        </Panel>

        {/* Resize Handle - only visible when side panel is open */}
        <PanelResizeHandle>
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
        </PanelResizeHandle>

        {/* Side Panel (Comment or Backlinks) */}
        <Panel
          id="side-panel"
          order={2}
          ref={sidePanelRef}
          defaultSize={0}
          minSize={0}
          maxSize={50}
          collapsible={true}
          collapsedSize={0}
        >
          <Box
            sx={{
              height: '100%',
              overflow: 'hidden',
              borderLeft: sidePanelOpen ? `1px solid ${theme.palette.divider}` : 'none',
              backgroundColor: theme.palette.background.paper,
            }}
          >
            {showCommentPanel && (
              <CommentPanel
                noteId={selectedNoteId}
                onClose={() => {
                  setSelectedThreadId(null);
                  setOpenedViaViewAll(false);
                  onCommentPanelClose?.();
                }}
                selectedThreadId={selectedThreadId}
                onThreadSelect={(threadId) => {
                  setSelectedThreadId(threadId);
                  setOpenedViaViewAll(false);
                }}
              />
            )}
            {showBacklinksPanel && (
              <BacklinksPanel
                noteId={selectedNoteId}
                onClose={() => {
                  onBacklinksPanelClose?.();
                }}
                onNavigateToNote={(noteId) => {
                  onNavigateToNote?.(noteId);
                }}
                onTaskClick={(taskId) => {
                  onTaskClick?.(taskId);
                }}
              />
            )}
          </Box>
        </Panel>
      </PanelGroup>

      {/* History full-window overlay */}
      {showHistoryPanel && selectedNoteId && (
        <HistoryView
          noteId={selectedNoteId}
          noteTitle={noteTitle ?? ''}
          onClose={onHistoryPanelClose ?? (() => {})}
        />
      )}
    </Box>
  );
};
