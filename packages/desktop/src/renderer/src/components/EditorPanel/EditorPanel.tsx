/**
 * Editor Panel Component
 *
 * Displays the TipTap note editor with formatting toolbar.
 * Includes a resizable comment panel on the right.
 */

import React, { useCallback, useEffect, useState, useRef } from 'react';
import { Alert, Box, Button, useTheme } from '@mui/material';
import { invalidateCitekeyCache } from './extensions/CitekeyDecoration';
import { Panel, Group, Separator, usePanelRef, type Layout } from 'react-resizable-panels';
import { TipTapEditor, type TipTapEditorHandle } from './TipTapEditor';
import { OutlineTocPanel } from './OutlineTocPanel';
import { HistoryView } from '../HistoryView';
import { CommentPanel } from '../CommentPanel';
import { BacklinksPanel } from '../BacklinksPanel';
import { AttachmentsPanel } from '../AttachmentsPanel';
import { NoteBreadcrumb } from './NoteBreadcrumb';
import { useOutlineTocSettings } from '../../contexts/OutlineTocSettingsContext';
import type { TocHeading } from './extensions/headingUtils';

/** Minimum total container width (px) before the TOC panel is shown */
const TOC_VISIBILITY_THRESHOLD = 800;
/** Fixed width of the TOC sidebar (px) */
const TOC_PANEL_WIDTH = 180;
/** Below this container width the outline stacks above the editor instead of beside it (WCAG 1.4.10) */
const TOC_STACK_THRESHOLD = 480;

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
  showAttachmentsPanel?: boolean;
  onAttachmentsPanelClose?: () => void;
  onAttachmentsPanelToggle?: () => void;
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
  /** Called when the user clicks "Set up BibTeX file" in the DOI suggestion banner */
  onOpenBibTeXSettings?: () => void;
  /** Whether the back button should be enabled */
  canGoBack?: boolean | undefined;
  /** Whether the forward button should be enabled */
  canGoForward?: boolean | undefined;
  /** Called when the user clicks the back button */
  onGoBack?: (() => void) | undefined;
  /** Called when the user clicks the forward button */
  onGoForward?: (() => void) | undefined;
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
  showAttachmentsPanel = false,
  onAttachmentsPanelClose,
  onAttachmentsPanelToggle,
  onCommentAdded,
  noteTitle,
  noteFolderId,
  noteSdId,
  onTaskClick,
  onOpenBibTeXSettings,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
}) => {
  const theme = useTheme();
  const { outlineTocVisible, setOutlineTocVisible } = useOutlineTocSettings();
  const [isNoteDeleted, setIsNoteDeleted] = useState(false);
  // DOI suggestion queue: each entry is one PDF attachment with its detected DOIs.
  // Inline (typed/pasted) DOIs use attachmentId='inline'.
  const [pendingDoisQueue, setPendingDoisQueue] = useState<
    { attachmentId: string; dois: string[] }[]
  >([]);
  // Duplicate check result for the currently-displayed DOI:
  //   undefined = check in progress, null = not a duplicate, object = existing reference
  const [currentDoiDuplicate, setCurrentDoiDuplicate] = useState<
    import('../../types/electron/reference-types').ReferenceCacheData | null | undefined
  >(undefined);
  // Whether the active SD has a bib file configured (null = not yet checked)
  const [hasBibFile, setHasBibFile] = useState<boolean | null>(null);
  // Name of the SD for the current note (shown in DOI banner)
  const [noteSdName, setNoteSdName] = useState<string | null>(null);
  // Lifted search term state - retained across panel open/close, cleared on note switch
  const [searchTerm, setSearchTerm] = useState('');
  // Selected comment thread ID (for highlighting in editor and panel)
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  // Side panel ref for programmatic expand/collapse (shared by comments and backlinks)
  const sidePanelRef = usePanelRef();
  // TipTapEditor imperative handle for scrolling to headings
  const tiptapEditorRef = useRef<TipTapEditorHandle>(null);
  // Headings extracted from the editor content (drives the TOC panel)
  const [tocHeadings, setTocHeadings] = useState<TocHeading[]>([]);
  // Container ref + width state for responsive TOC visibility
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  // TOC is visible when the user has toggled it on and there are headings to show
  const showToc = outlineTocVisible && tocHeadings.length > 0;
  const stackToc = containerWidth > 0 && containerWidth < TOC_STACK_THRESHOLD;
  // Track saved panel size
  const [savedPanelSize, setSavedPanelSize] = useState<number>(() => {
    const saved = localStorage.getItem(SIDE_PANEL_STORAGE_KEY);
    return saved ? parseFloat(saved) : DEFAULT_SIDE_PANEL_SIZE;
  });
  // Which panel is currently active in the side panel slot
  const sidePanelOpen = showCommentPanel || showBacklinksPanel || showAttachmentsPanel;

  // Clear search term, selected thread, TOC headings, DOI queue and duplicate state when note changes
  useEffect(() => {
    setSearchTerm('');
    setSelectedThreadId(null);
    setTocHeadings([]);
    setPendingDoisQueue([]);
    setCurrentDoiDuplicate(undefined);
  }, [selectedNoteId]);

  // Query pending DOIs for the note when it opens (picks up DOIs from earlier OCR runs)
  useEffect(() => {
    if (!selectedNoteId || !noteSdId) return;
    void window.electronAPI.attachment
      .getPendingDois('note', selectedNoteId, noteSdId)
      .then((entries) => {
        const nonEmpty = entries.filter((e) => e.dois.length > 0);
        if (nonEmpty.length > 0) {
          setPendingDoisQueue((prev) => {
            // Merge: avoid duplicating entries already in the queue
            const existing = new Set(prev.map((e) => e.attachmentId));
            const toAdd = nonEmpty.filter((e) => !existing.has(e.attachmentId));
            return [...prev, ...toAdd];
          });
        }
      });
  }, [selectedNoteId, noteSdId]);

  // Subscribe to OCR DOI detection broadcast (picks up DOIs discovered after note is open)
  useEffect(() => {
    if (!selectedNoteId) return;
    const unsubscribe = window.electronAPI.attachment.onOcrDoisDetected(
      ({ noteId, attachmentId, dois }) => {
        if (noteId !== selectedNoteId || dois.length === 0) return;
        setPendingDoisQueue((prev) => {
          if (prev.some((e) => e.attachmentId === attachmentId)) return prev;
          return [...prev, { attachmentId, dois }];
        });
      }
    );
    return unsubscribe;
  }, [selectedNoteId]);

  // Check if the first DOI in the queue already exists in the reference library
  const firstQueueDoi = pendingDoisQueue[0]?.dois[0];
  useEffect(() => {
    if (!firstQueueDoi || !noteSdId) {
      setCurrentDoiDuplicate(undefined);
      return;
    }
    setCurrentDoiDuplicate(undefined);
    let cancelled = false;
    void window.electronAPI.reference.getByDoi(noteSdId, firstQueueDoi).then((result) => {
      if (!cancelled) setCurrentDoiDuplicate(result);
    });
    return () => {
      cancelled = true;
    };
  }, [firstQueueDoi, noteSdId]);

  // Invalidate citekey decoration cache when a reference is created/updated/deleted
  useEffect(() => {
    const unsubscribe = window.electronAPI.reference.onUpdated(({ referenceId }) => {
      // referenceId may not directly map to a citekey — invalidate everything for simplicity
      // (cache will be repopulated on next decoration scan)
      void (async () => {
        const ref = await window.electronAPI.reference.get(referenceId).catch(() => null);
        if (ref) {
          invalidateCitekeyCache(ref.citekey);
        }
      })();
    });
    return unsubscribe;
  }, []);

  // Check if the active SD has a bib file configured and load SD name whenever the SD changes
  useEffect(() => {
    if (!noteSdId) {
      setHasBibFile(null);
      setNoteSdName(null);
      return;
    }
    void (async () => {
      try {
        const [settings, sds] = await Promise.all([
          window.electronAPI.bibtex.getSettings(noteSdId),
          window.electronAPI.sd.list(),
        ]);
        setHasBibFile(settings.bibPath !== null);
        const sd = sds.find((s) => s.id === noteSdId);
        setNoteSdName(sd?.name ?? null);
      } catch {
        setHasBibFile(null);
        setNoteSdName(null);
      }
    })();
  }, [noteSdId]);

  // Track container width via ResizeObserver to control TOC visibility
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setContainerWidth(entry.contentRect.width);
      }
    });
    observer.observe(el);
    // Set initial width
    setContainerWidth(el.getBoundingClientRect().width);
    return () => observer.disconnect();
  }, []);

  // Auto-collapse outline when viewport *transitions* from wide to narrow.
  // Only fires on the crossing — doesn't keep fighting the user if they
  // re-open the outline while the viewport is still narrow.
  const wasAboveThreshold = useRef(containerWidth >= TOC_VISIBILITY_THRESHOLD);
  useEffect(() => {
    const isAbove = containerWidth >= TOC_VISIBILITY_THRESHOLD;
    if (wasAboveThreshold.current && !isAbove && outlineTocVisible) {
      setOutlineTocVisible(false);
    }
    wasAboveThreshold.current = isAbove;
  }, [containerWidth, outlineTocVisible, setOutlineTocVisible]);

  // Expand/collapse side panel based on showCommentPanel or showBacklinksPanel
  useEffect(() => {
    const panel = sidePanelRef.current;
    if (!panel) return;

    if (sidePanelOpen) {
      panel.expand();
      panel.resize(`${savedPanelSize}%`);
    } else {
      panel.collapse();
    }
  }, [sidePanelOpen, savedPanelSize, sidePanelRef]);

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

  // Save side panel size when layout changes. Side panel id is "side-panel".
  const handlePanelResize = (layout: Layout) => {
    const sideSize = layout['side-panel'];
    if (sideSize && sideSize > 0) {
      setSavedPanelSize(sideSize);
      localStorage.setItem(SIDE_PANEL_STORAGE_KEY, sideSize.toString());
    }
  };

  const handleHeadingClick = useCallback((headingId: string) => {
    tiptapEditorRef.current?.scrollToAndExpandHeading(headingId);
  }, []);

  const consumeCurrentDoi = useCallback(() => {
    setPendingDoisQueue((prev) => {
      if (prev.length === 0) return prev;
      const current = prev[0]!;
      if (current.attachmentId !== 'inline') {
        void window.electronAPI.attachment.clearDois(current.attachmentId);
      }
      return prev.slice(1);
    });
  }, []);

  const handleCreateReferenceFromDOI = useCallback(
    async (doi: string) => {
      consumeCurrentDoi();
      try {
        const result = await window.electronAPI.bibtex.lookupDOI(doi);
        if (!result) {
          console.warn('[EditorPanel] DOI lookup returned null for:', doi);
          return;
        }
        const sdId = await window.electronAPI.sd.getActive();
        if (!sdId) {
          console.warn('[EditorPanel] No active SD, cannot create reference');
          return;
        }
        await window.electronAPI.reference.create(sdId, {
          id: crypto.randomUUID(),
          sdId,
          citekey: result.suggestedCitekey,
          title: result.title,
          authors: result.authors,
          year: result.year,
          abstract: result.abstract,
          journal: result.journal,
          doi: result.doi,
          url: result.url,
          // CrossRefResult.type values are identical to ReferenceTypeValue
          type: result.type,
          tags: [],
          sourceFile: '',
        });
      } catch (err) {
        console.error('[EditorPanel] Failed to create reference from DOI:', err);
      }
    },
    [consumeCurrentDoi]
  );

  return (
    <Box
      ref={containerRef}
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: stackToc ? 'column' : 'row',
        position: 'relative',
      }}
    >
      {/* Outline TOC — fixed-width sidebar, outside Group */}
      {showToc && (
        <Box
          sx={{
            width: stackToc ? '100%' : TOC_PANEL_WIDTH,
            flexShrink: 0,
            height: stackToc ? 'auto' : '100%',
            maxHeight: stackToc ? '30%' : undefined,
            borderRight: stackToc ? undefined : `1px solid ${theme.palette.divider}`,
            borderBottom: stackToc ? `1px solid ${theme.palette.divider}` : undefined,
            backgroundColor: theme.palette.background.paper,
            overflow: 'hidden',
          }}
        >
          <OutlineTocPanel headings={tocHeadings} onHeadingClick={handleHeadingClick} />
        </Box>
      )}

      {/* Main editor area */}
      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
        }}
      >
        <Group orientation="horizontal" onLayoutChanged={handlePanelResize}>
          {/* Editor Panel */}
          <Panel id="editor-panel" minSize="40">
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
              {/* Breadcrumb path */}
              <NoteBreadcrumb
                noteId={selectedNoteId}
                noteTitle={noteTitle}
                noteFolderId={noteFolderId}
                noteSdId={noteSdId}
                isNoteDeleted={isNoteDeleted}
                canGoBack={canGoBack}
                canGoForward={canGoForward}
                onGoBack={onGoBack}
                onGoForward={onGoForward}
              />
              {/* Show banner for deleted notes */}
              {isNoteDeleted && (
                <Alert severity="warning" sx={{ mx: 2, mt: 1, mb: 0, py: 0.5 }}>
                  This note is in the trash. It is read-only.
                </Alert>
              )}
              {/* DOI suggestion banner — shows the first DOI from the pending queue */}
              {(() => {
                const firstEntry = pendingDoisQueue[0];
                const firstDoi = firstEntry?.dois[0];
                if (!firstEntry || !firstDoi) return null;
                const isDuplicate = currentDoiDuplicate != null;
                return (
                  <Alert
                    severity={isDuplicate ? 'warning' : 'info'}
                    sx={{ mx: 2, mt: 1, mb: 0, py: 0.5 }}
                    action={
                      <>
                        {!isDuplicate && hasBibFile === false && onOpenBibTeXSettings && (
                          <Button
                            size="small"
                            color="inherit"
                            onClick={() => {
                              consumeCurrentDoi();
                              onOpenBibTeXSettings();
                            }}
                          >
                            Set up BibTeX file
                          </Button>
                        )}
                        {!isDuplicate && (
                          <Button
                            size="small"
                            color="inherit"
                            onClick={() => void handleCreateReferenceFromDOI(firstDoi)}
                          >
                            Create Reference
                          </Button>
                        )}
                        <Button size="small" color="inherit" onClick={consumeCurrentDoi}>
                          Dismiss
                        </Button>
                      </>
                    }
                  >
                    {isDuplicate
                      ? `DOI already in library as @${currentDoiDuplicate?.citekey}: ${firstDoi}`
                      : `DOI detected: ${firstDoi}`}
                    {!isDuplicate && noteSdName && (
                      <Box
                        component="span"
                        sx={{
                          display: 'block',
                          fontSize: '0.8em',
                          opacity: 0.8,
                        }}
                      >
                        Will be added to: {noteSdName}
                      </Box>
                    )}
                  </Alert>
                );
              })()}
              {/* CRITICAL: Only render editor when we have a valid noteId to prevent
                creating Y.Doc with guid: null which causes orphaned CRDT updates */}
              {selectedNoteId && (
                <TipTapEditor
                  ref={tiptapEditorRef}
                  key={selectedNoteId}
                  noteId={selectedNoteId}
                  itemType="note"
                  onHeadingsChange={setTocHeadings}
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
                    onCommentAdded?.(); // Open the panel when clicking on a comment
                  }}
                  onEditorBodyClick={() => {
                    setSelectedThreadId(null);
                  }}
                  onAddComment={({ threadId }) => {
                    // Select the new thread and notify parent (to open panel if needed)
                    setSelectedThreadId(threadId);
                    onCommentAdded?.();
                  }}
                  onViewComments={() => {
                    onCommentAdded?.();
                  }}
                  onTaskClick={onTaskClick}
                  {...(onAttachmentsPanelToggle && {
                    onAttachmentsPanelClick: onAttachmentsPanelToggle,
                  })}
                  onDOIDetected={(doi: string) => {
                    setPendingDoisQueue((prev) => {
                      if (prev.some((e) => e.attachmentId === 'inline')) return prev;
                      return [...prev, { attachmentId: 'inline', dois: [doi] }];
                    });
                  }}
                  showCitekeyDecoration={true}
                />
              )}
            </Box>
          </Panel>

          {/* Resize Handle - only visible when side panel is open */}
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

          {/* Side Panel (Comment or Backlinks) */}
          <Panel
            id="side-panel"
            panelRef={sidePanelRef}
            defaultSize="0"
            minSize="0"
            maxSize="50"
            collapsible={true}
            collapsedSize="0"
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
                    onCommentPanelClose?.();
                  }}
                  selectedThreadId={selectedThreadId}
                  onThreadSelect={(threadId) => {
                    setSelectedThreadId(threadId);
                  }}
                  {...(onNavigateToNote && { onOpenNote: onNavigateToNote })}
                  {...(onTaskClick && { onOpenTask: onTaskClick })}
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
              {showAttachmentsPanel && (
                <AttachmentsPanel
                  noteId={selectedNoteId}
                  sdId={noteSdId ?? null}
                  onClose={() => {
                    onAttachmentsPanelClose?.();
                  }}
                />
              )}
            </Box>
          </Panel>
        </Group>

        {/* History full-window overlay */}
        {showHistoryPanel && selectedNoteId && (
          <HistoryView
            noteId={selectedNoteId}
            noteTitle={noteTitle ?? ''}
            onClose={onHistoryPanelClose ?? (() => {})}
          />
        )}
      </Box>
      {/* end main editor area */}
    </Box>
  );
};
