/**
 * HistoryPreviewPane
 *
 * Right pane of the full-window history overlay.
 * Shows a timeline scrubber for the selected session, a rendered preview
 * of the reconstructed document at the selected update, and action buttons
 * (Restore, Duplicate from here).
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Box,
  Typography,
  Button,
  Slider,
  CircularProgress,
  Alert,
  Divider,
  Paper,
  TextField,
  Collapse,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
} from '@mui/material';
import RestoreIcon from '@mui/icons-material/Restore';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import LabelOutlinedIcon from '@mui/icons-material/LabelOutlined';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import { format } from 'date-fns';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- History pane decodes Yjs updates for display
import * as Y from 'yjs';
import { xmlFragmentToJson, TASK_LINK_PATTERN, LINK_WITH_HEADING_PATTERN } from '@notecove/shared';
import { HistoryBranchView } from './HistoryBranchView';
import { HistoryDocRenderer, type JSONContent, type TaskLinkData } from './HistoryDocRenderer';

interface ParallelBranch {
  instanceId: string;
  startTime: number;
  endTime: number;
  updates: { instanceId: string; timestamp: number; sequence: number; data: Uint8Array }[];
}

interface HistorySession {
  id: string;
  startTime: number;
  endTime: number;
  updateCount: number;
  instanceIds: string[];
  updates: {
    instanceId: string;
    timestamp: number;
    sequence: number;
    data: Uint8Array;
  }[];
  parallelBranches?: ParallelBranch[];
}

interface HistoryPreviewPaneProps {
  session: HistorySession;
  noteId: string;
  /** Optional: jump scrubber to the update closest to this timestamp (e.g. from tag click) */
  jumpToTimestamp?: number;
  onRestore: (timestamp: number) => Promise<void>;
  onDuplicate: (timestamp: number) => Promise<void>;
  /** Called after a tag is created/edited/deleted so the parent can refresh the timeline */
  onTagMutated?: () => void;
  /** If set, the compare anchor has been marked at this timestamp */
  compareAnchor?: { timestamp: number };
  /** Called when the user clicks "Compare" to mark the current position as the compare anchor */
  onMarkForCompare?: (timestamp: number) => void;
  /** Called when the user wants to show the diff between the anchor and current position */
  onShowDiff?: (currentTimestamp: number) => void;
}

function docToJson(doc: Y.Doc): JSONContent {
  const fragment = doc.getXmlFragment('content');
  return xmlFragmentToJson(fragment) as JSONContent;
}

/** Walk all text nodes in a JSONContent tree and collect task/note link IDs. */
function extractLinksFromDoc(node: JSONContent): { taskIds: Set<string>; noteIds: Set<string> } {
  const taskIds = new Set<string>();
  const noteIds = new Set<string>();

  function walk(n: JSONContent): void {
    if (n.type === 'text' && n.text) {
      const taskRe = new RegExp(TASK_LINK_PATTERN.source, 'gi');
      const noteRe = new RegExp(LINK_WITH_HEADING_PATTERN.source, 'gi');
      let m: RegExpExecArray | null;
      while ((m = taskRe.exec(n.text)) !== null) {
        if (m[1]) taskIds.add(m[1]);
      }
      while ((m = noteRe.exec(n.text)) !== null) {
        if (m[1]) noteIds.add(m[1]);
      }
    }
    if (n.content) {
      for (const child of n.content) walk(child);
    }
  }

  walk(node);
  return { taskIds, noteIds };
}

export const HistoryPreviewPane: React.FC<HistoryPreviewPaneProps> = ({
  session,
  noteId,
  jumpToTimestamp,
  onRestore,
  onDuplicate,
  onTagMutated,
  compareAnchor,
  onMarkForCompare,
  onShowDiff,
}) => {
  const [selectedUpdateIndex, setSelectedUpdateIndex] = useState(session.updates.length - 1);
  const [currentDoc, setCurrentDoc] = useState<JSONContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [showTagInput, setShowTagInput] = useState(false);
  const [tagName, setTagName] = useState('');
  const [savingTag, setSavingTag] = useState(false);
  const [showRestoreConfirm, setShowRestoreConfirm] = useState(false);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const previewScrollRef = useRef<HTMLDivElement>(null);
  // Save scroll position before loading new content so we can restore it afterwards
  const savedScrollTop = useRef(0);

  // Session-scoped link data cache — persists across scrubber moves for the life of this pane.
  const linkCache = useRef<{
    tasks: Map<string, TaskLinkData>;
    notes: Map<string, string>;
  }>({ tasks: new Map(), notes: new Map() });
  const [taskData, setTaskData] = useState<Map<string, TaskLinkData>>(new Map());
  const [noteTitles, setNoteTitles] = useState<Map<string, string>>(new Map());

  // Reset slider when session changes; also reset saved scroll so we start at top
  useEffect(() => {
    savedScrollTop.current = 0;
    setSelectedUpdateIndex(session.updates.length - 1);
  }, [session.id, session.updates.length]);

  // Jump scrubber to nearest update when jumpToTimestamp changes
  useEffect(() => {
    if (jumpToTimestamp === undefined || session.updates.length === 0) return;
    let bestIdx = 0;
    let bestDiff = Infinity;
    session.updates.forEach((u, i) => {
      const diff = Math.abs(u.timestamp - jumpToTimestamp);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    });
    setSelectedUpdateIndex(bestIdx);
  }, [jumpToTimestamp, session.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // After content loads, restore the saved scroll position (deferred to next frame
  // so the new DOM content is measured before scrolling)
  useEffect(() => {
    if (!loading && previewScrollRef.current) {
      const savedTop = savedScrollTop.current;
      requestAnimationFrame(() => {
        if (previewScrollRef.current) {
          previewScrollRef.current.scrollTop = savedTop;
        }
      });
    }
  }, [loading]);

  // Load preview when selected update changes
  useEffect(() => {
    const loadPreview = async (): Promise<void> => {
      // Save scroll position before the content changes
      if (previewScrollRef.current) {
        savedScrollTop.current = previewScrollRef.current.scrollTop;
      }
      const update = session.updates[selectedUpdateIndex];
      if (!update) {
        setCurrentDoc(null);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const fullState = await window.electronAPI.history.getFullStateAt(noteId, {
          timestamp: update.timestamp,
        });
        const tempDoc = new Y.Doc();
        Y.applyUpdate(tempDoc, fullState);
        setCurrentDoc(docToJson(tempDoc));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load preview');
      } finally {
        setLoading(false);
      }
    };

    void loadPreview();
  }, [session.id, noteId, selectedUpdateIndex, session.updates]);

  // Fetch live task/note title data for links in the current document.
  // Results are cached in linkCache for the session; only uncached IDs are fetched.
  useEffect(() => {
    if (!currentDoc) return;

    const { taskIds, noteIds } = extractLinksFromDoc(currentDoc);
    const cache = linkCache.current;

    const uncachedTaskIds = [...taskIds].filter((id) => !cache.tasks.has(id));
    const uncachedNoteIds = [...noteIds].filter((id) => !cache.notes.has(id));

    if (uncachedTaskIds.length === 0 && uncachedNoteIds.length === 0) {
      // Everything already cached — update state from cache
      setTaskData(new Map(cache.tasks));
      setNoteTitles(new Map(cache.notes));
      return;
    }

    void (async () => {
      await Promise.all([
        ...uncachedTaskIds.map(async (id) => {
          try {
            const task = await window.electronAPI.task.get(id);
            if (task) {
              cache.tasks.set(id, {
                title: task.title,
                stateColor: task.stateColor,
                stateName: task.stateName,
                slug: `${task.projectSlugPrefix}-${id.substring(0, 3)}`,
              });
            }
          } catch {
            // silently ignore — chip will fall back to embedded title
          }
        }),
        ...uncachedNoteIds.map(async (id) => {
          try {
            const meta = await window.electronAPI.note.getMetadata(id);
            if (meta?.title) {
              cache.notes.set(id, meta.title);
            }
          } catch {
            // silently ignore — chip will fall back to embedded title
          }
        }),
      ]);
      setTaskData(new Map(cache.tasks));
      setNoteTitles(new Map(cache.notes));
    })();
  }, [currentDoc]);

  const handleRestore = useCallback(async () => {
    const update = session.updates[selectedUpdateIndex];
    if (!update) return;
    setRestoring(true);
    setError(null);
    try {
      await onRestore(update.timestamp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore version');
      setRestoring(false);
    }
  }, [session, selectedUpdateIndex, onRestore]);

  const handleDuplicate = useCallback(async () => {
    const update = session.updates[selectedUpdateIndex];
    if (!update) return;
    setDuplicating(true);
    setError(null);
    try {
      await onDuplicate(update.timestamp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to duplicate note');
      setDuplicating(false);
    }
  }, [session, selectedUpdateIndex, onDuplicate]);

  const handleCreateTag = useCallback(async () => {
    if (!tagName.trim()) return;
    const update = session.updates[selectedUpdateIndex];
    if (!update) return;

    setSavingTag(true);
    try {
      const fullState = await window.electronAPI.history.getFullStateAt(noteId, {
        timestamp: update.timestamp,
      });
      const tempDoc = new Y.Doc();
      Y.applyUpdate(tempDoc, fullState);
      const stateVector = Y.encodeStateVector(tempDoc);

      await window.electronAPI.history.createTag(
        noteId,
        tagName.trim(),
        stateVector,
        update.timestamp
      );
      setTagName('');
      setShowTagInput(false);
      onTagMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create tag');
    } finally {
      setSavingTag(false);
    }
  }, [noteId, session, selectedUpdateIndex, tagName, onTagMutated]);

  const selectedUpdate = session.updates[selectedUpdateIndex];

  const sliderMarks =
    session.updates.length === 1
      ? [{ value: 0, label: 'Only Update' }]
      : [
          { value: 0, label: 'Start' },
          { value: session.updates.length - 1, label: 'End' },
        ];

  // Whether the current scrubber position matches the compare anchor
  const isAtAnchor =
    compareAnchor !== undefined &&
    selectedUpdate !== undefined &&
    selectedUpdate.timestamp === compareAnchor.timestamp;

  return (
    <Box
      data-testid="history-detail-pane"
      sx={{ p: 2, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
    >
      {/* Session header — compact single line */}
      <Box
        sx={{
          mb: 1,
          display: 'flex',
          alignItems: 'baseline',
          gap: 1,
          flexWrap: 'wrap',
          flexShrink: 0,
        }}
      >
        <Typography variant="subtitle2">
          {format(session.startTime, 'MMM d, yyyy')}
          {' · '}
          {session.updates.length === 1
            ? format(session.startTime, 'h:mm a')
            : `${format(session.startTime, 'h:mm a')} – ${format(session.endTime, 'h:mm a')}`}
        </Typography>
        {session.instanceIds.length > 1 && (
          <Typography variant="caption" color="text.secondary">
            {session.instanceIds.length} devices
          </Typography>
        )}
      </Box>

      <Divider sx={{ mb: 1, flexShrink: 0 }} />

      {/* Parallel branch visualization */}
      {session.parallelBranches && session.parallelBranches.length > 0 && (
        <>
          <HistoryBranchView
            noteId={noteId}
            sessionStartTime={session.startTime}
            sessionEndTime={session.endTime}
            branches={session.parallelBranches}
          />
          <Divider sx={{ mb: 1, flexShrink: 0 }} />
        </>
      )}

      {error && (
        <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 1, flexShrink: 0 }}>
          {error}
        </Alert>
      )}

      {/* Timeline scrubber */}
      {session.updates.length > 0 && (
        <>
          <Box sx={{ mb: 1, flexShrink: 0 }}>
            <Box sx={{ px: 1 }}>
              <Slider
                value={selectedUpdateIndex}
                onChange={(_e, v) => {
                  setSelectedUpdateIndex(v as number);
                }}
                min={0}
                max={session.updates.length - 1}
                step={1}
                marks={sliderMarks}
                valueLabelDisplay="auto"
                valueLabelFormat={(v) => {
                  const u = session.updates[v];
                  return u ? format(u.timestamp, 'h:mm:ss a') : '';
                }}
                disabled={session.updates.length === 1}
                size="small"
              />
            </Box>
            {selectedUpdate && (
              <Typography variant="caption" color="text.secondary">
                {selectedUpdateIndex + 1}/{session.updates.length} ·{' '}
                {format(selectedUpdate.timestamp, 'h:mm:ss a')}
              </Typography>
            )}
          </Box>

          <Divider sx={{ mb: 1, flexShrink: 0 }} />

          {/* Rendered content preview — fills remaining space */}
          <Box ref={previewScrollRef} sx={{ mb: 1, flex: 1, overflow: 'auto', minHeight: 0 }}>
            {loading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
                <CircularProgress size={24} />
              </Box>
            ) : currentDoc ? (
              <Paper variant="outlined" sx={{ p: 2, minHeight: '100%', boxSizing: 'border-box' }}>
                <HistoryDocRenderer
                  doc={currentDoc}
                  noteId={noteId}
                  taskData={taskData}
                  noteTitles={noteTitles}
                />
              </Paper>
            ) : (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ fontStyle: 'italic', textAlign: 'center', py: 4 }}
              >
                No content yet
              </Typography>
            )}
          </Box>

          {/* Tag creation */}
          <Box sx={{ mb: 1, flexShrink: 0 }}>
            {!showTagInput ? (
              <Button
                variant="text"
                size="small"
                data-testid="history-create-tag-btn"
                startIcon={
                  savingTag ? (
                    <CircularProgress size={14} />
                  ) : (
                    <LabelOutlinedIcon fontSize="small" />
                  )
                }
                onClick={() => {
                  setShowTagInput(true);
                  setTagName('');
                  setTimeout(() => tagInputRef.current?.focus(), 50);
                }}
                disabled={savingTag}
              >
                Tag this version
              </Button>
            ) : (
              <Collapse in={showTagInput}>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                  <TextField
                    inputRef={tagInputRef}
                    size="small"
                    placeholder="Tag name"
                    value={tagName}
                    onChange={(e) => setTagName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleCreateTag();
                      else if (e.key === 'Escape') {
                        setShowTagInput(false);
                        setTagName('');
                      }
                    }}
                    inputProps={{ 'data-testid': 'history-tag-name-input' }}
                    sx={{ flex: 1 }}
                    disabled={savingTag}
                    autoFocus
                  />
                  <Button
                    size="small"
                    variant="contained"
                    onClick={() => {
                      void handleCreateTag();
                    }}
                    disabled={savingTag || !tagName.trim()}
                  >
                    {savingTag ? <CircularProgress size={14} /> : 'Save'}
                  </Button>
                  <Button
                    size="small"
                    onClick={() => {
                      setShowTagInput(false);
                      setTagName('');
                    }}
                  >
                    Cancel
                  </Button>
                </Box>
              </Collapse>
            )}
          </Box>

          <Divider sx={{ mb: 1, flexShrink: 0 }} />

          {/* Action buttons — compact row */}
          <Box
            sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', flexShrink: 0 }}
          >
            {/* Compare controls */}
            {onMarkForCompare && !compareAnchor && (
              <Button
                variant="text"
                size="small"
                data-testid="history-diff-mode-btn"
                startIcon={<CompareArrowsIcon fontSize="small" />}
                onClick={() => {
                  if (selectedUpdate) onMarkForCompare(selectedUpdate.timestamp);
                }}
                disabled={!selectedUpdate}
              >
                Compare
              </Button>
            )}
            {onShowDiff && compareAnchor && !isAtAnchor && selectedUpdate && (
              <Button
                variant="text"
                size="small"
                data-testid="history-show-diff-btn"
                startIcon={<CompareArrowsIcon fontSize="small" />}
                onClick={() => {
                  onShowDiff(selectedUpdate.timestamp);
                }}
              >
                {'Diff with'} {format(compareAnchor.timestamp, 'h:mm:ss a')}
              </Button>
            )}

            <Button
              variant="outlined"
              size="small"
              data-testid="history-duplicate-btn"
              startIcon={
                duplicating ? <CircularProgress size={14} /> : <ContentCopyIcon fontSize="small" />
              }
              onClick={() => {
                void handleDuplicate();
              }}
              disabled={duplicating || restoring || loading}
            >
              {duplicating ? 'Duplicating…' : 'Duplicate'}
            </Button>
            <Button
              variant="contained"
              size="small"
              data-testid="history-restore-btn"
              startIcon={
                restoring ? <CircularProgress size={14} /> : <RestoreIcon fontSize="small" />
              }
              onClick={() => {
                setShowRestoreConfirm(true);
              }}
              disabled={restoring || duplicating || loading}
            >
              {restoring ? 'Restoring…' : 'Restore'}
            </Button>
          </Box>
        </>
      )}

      {session.updates.length === 0 && (
        <Box sx={{ p: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Typography variant="body2" color="text.secondary">
            No updates in this session
          </Typography>
        </Box>
      )}

      {/* Restore confirmation dialog */}
      <Dialog open={showRestoreConfirm} onClose={() => setShowRestoreConfirm(false)}>
        <DialogTitle>Restore this version?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This will replace the current content of the note with the version from{' '}
            {selectedUpdate
              ? format(selectedUpdate.timestamp, 'MMM d, yyyy h:mm:ss a')
              : 'this point'}
            . The current version will be preserved in the history log.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowRestoreConfirm(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={() => {
              setShowRestoreConfirm(false);
              void handleRestore();
            }}
            startIcon={<RestoreIcon />}
          >
            Restore
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
