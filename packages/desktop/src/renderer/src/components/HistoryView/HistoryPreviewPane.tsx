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
  Chip,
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
import { findFirstChangedParagraph } from './scroll-to-change-utils';
import { getIconForType } from '../Settings/TypeConfigList';
import type { StateConfig, TypeConfig } from '../../types/electron';
import type { TaskPriority } from '@notecove/shared';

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
  /** When true, hides the Duplicate button (tasks cannot be duplicated from history) */
  isTask?: boolean;
  /** Project states for resolving stateId → name in task metadata display */
  taskStates?: StateConfig[];
  /** Project types for resolving typeId → name in task metadata display */
  taskTypes?: TypeConfig[];
}

function docToJson(doc: Y.Doc): JSONContent {
  const fragment = doc.getXmlFragment('content');
  return xmlFragmentToJson(fragment);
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

const PRIORITY_LABELS: Record<number, string> = {
  1: 'Highest',
  2: 'High',
  3: 'Medium',
  4: 'Low',
  5: 'Lowest',
};

/** Matches PriorityIndicator bar colors */
const PRIORITY_COLORS: Record<number, string> = {
  1: '#EF4444', // Red - highest
  2: '#F97316', // Orange - high
  3: '#FBBF24', // Yellow - medium
  4: '#60A5FA', // Blue - low
  5: '#9CA3AF', // Gray - lowest
};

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
  isTask = false,
  taskStates,
  taskTypes,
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
  // Cache for reconstructed doc states — keyed by update index within the current session.
  // Prevents redundant IPC calls when revisiting scrubber positions.
  const stateCache = useRef<Map<number, JSONContent>>(new Map());
  // Tracks whether the initial content has loaded. During initial load we show a spinner;
  // during scrubber-driven updates we keep stale content visible instead.
  const hasLoadedOnce = useRef(false);
  // Previous doc state for scroll-to-change diff detection
  const prevDocRef = useRef<JSONContent | null>(null);

  // Task metadata at the currently selected timeline point (only used when isTask=true)
  const [currentTaskMeta, setCurrentTaskMeta] = useState<{
    stateId: string | null;
    priority: number | null;
    typeId: string | null;
    assigneeId: string | null;
    parentTaskId: string | null;
    title: string | null;
  } | null>(null);

  // Caches for resolving task metadata IDs → display names (populated on demand)
  const parentTaskCache = useRef<Map<string, string>>(new Map());
  const [parentTaskTitle, setParentTaskTitle] = useState<string | null>(null);
  const userCache = useRef<Map<string, string> | null>(null);
  const [assigneeName, setAssigneeName] = useState<string | null>(null);

  // Session-scoped link data cache — persists across scrubber moves for the life of this pane.
  const linkCache = useRef<{
    tasks: Map<string, TaskLinkData>;
    notes: Map<string, string>;
  }>({ tasks: new Map(), notes: new Map() });
  const [taskData, setTaskData] = useState<Map<string, TaskLinkData>>(new Map());
  const [noteTitles, setNoteTitles] = useState<Map<string, string>>(new Map());

  // Reset slider and task metadata when session changes; also reset saved scroll so we start at top
  useEffect(() => {
    savedScrollTop.current = 0;
    stateCache.current.clear();
    hasLoadedOnce.current = false;
    setSelectedUpdateIndex(session.updates.length - 1);
    setCurrentTaskMeta(null);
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

  // After content changes, scroll to the first changed paragraph and highlight it.
  // We use selectedUpdateIndex as the trigger (not currentDoc) because the cache
  // may return the same object reference, which wouldn't trigger the effect.
  useEffect(() => {
    if (!currentDoc || !previewScrollRef.current) return;

    const changedIdx = findFirstChangedParagraph(prevDocRef.current, currentDoc);
    if (changedIdx >= 0) {
      // Double-rAF: first frame React commits DOM, second frame we scroll
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const container = previewScrollRef.current;
          if (!container) return;
          const target = container.querySelector(`[data-paragraph-index="${changedIdx}"]`);
          if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            // Apply highlight animation
            target.classList.add('history-change-highlight');
            setTimeout(() => {
              target.classList.remove('history-change-highlight');
            }, 1200);
          }
        });
      });
    } else {
      // No change detected — restore saved position
      const savedTop = savedScrollTop.current;
      requestAnimationFrame(() => {
        if (previewScrollRef.current) {
          previewScrollRef.current.scrollTop = savedTop;
        }
      });
    }

    prevDocRef.current = currentDoc;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trigger on index change, not doc reference
  }, [selectedUpdateIndex]);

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

      // Check cache first — skip IPC if we've already reconstructed this position
      const cached = stateCache.current.get(selectedUpdateIndex);
      if (cached) {
        setCurrentDoc(cached);
        return;
      }

      // Only show loading spinner on the very first load; subsequent scrubber moves
      // keep stale content visible to avoid distracting flashes.
      if (!hasLoadedOnce.current) {
        setLoading(true);
      }
      setError(null);
      try {
        const fullState = await window.electronAPI.history.getFullStateAt(noteId, {
          timestamp: update.timestamp,
        });
        const tempDoc = new Y.Doc();
        Y.applyUpdate(tempDoc, fullState);
        const jsonDoc = docToJson(tempDoc);
        stateCache.current.set(selectedUpdateIndex, jsonDoc);
        setCurrentDoc(jsonDoc);

        // Extract task metadata from the reconstructed doc
        if (isTask) {
          const meta = tempDoc.getMap<unknown>('metadata');
          setCurrentTaskMeta({
            stateId: (meta.get('stateId') as string | null | undefined) ?? null,
            priority: (meta.get('priority') as number | null | undefined) ?? null,
            typeId: (meta.get('typeId') as string | null | undefined) ?? null,
            assigneeId: (meta.get('assigneeId') as string | null | undefined) ?? null,
            parentTaskId: (meta.get('parentTaskId') as string | null | undefined) ?? null,
            title: (meta.get('title') as string | null | undefined) ?? null,
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load preview');
      } finally {
        setLoading(false);
        hasLoadedOnce.current = true;
      }
    };

    void loadPreview();
  }, [session.id, noteId, selectedUpdateIndex, session.updates, isTask]);

  // Resolve parentTaskId → title (cached across scrubber moves)
  useEffect(() => {
    if (!currentTaskMeta?.parentTaskId) {
      setParentTaskTitle(null);
      return;
    }
    const pid = currentTaskMeta.parentTaskId;
    const cached = parentTaskCache.current.get(pid);
    if (cached !== undefined) {
      setParentTaskTitle(cached);
      return;
    }
    void window.electronAPI.task.get(pid).then((task) => {
      const title = task?.title ?? pid.substring(0, 8);
      parentTaskCache.current.set(pid, title);
      setParentTaskTitle(title);
    });
  }, [currentTaskMeta?.parentTaskId]);

  // Resolve assigneeId → display name (user list fetched once and cached)
  useEffect(() => {
    if (!currentTaskMeta?.assigneeId) {
      setAssigneeName(null);
      return;
    }
    const aid = currentTaskMeta.assigneeId;
    const resolve = (users: Map<string, string>): void => {
      setAssigneeName(users.get(aid) ?? aid);
    };
    if (userCache.current) {
      resolve(userCache.current);
      return;
    }
    void window.electronAPI.mention.getUsers().then((users) => {
      const map = new Map<string, string>();
      for (const u of users) {
        map.set(u.profileId, u.name || u.handle);
        map.set(u.handle, u.name || u.handle);
      }
      userCache.current = map;
      resolve(map);
    });
  }, [currentTaskMeta?.assigneeId]);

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
                slug: task.slug?.short ?? `${task.projectSlugPrefix}-${id.substring(0, 3)}`,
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
      {/* CSS for scroll-to-change highlight animation */}
      <style>{`
        @keyframes historyChangeHighlight {
          0% { background-color: rgba(255, 235, 59, 0.4); }
          100% { background-color: transparent; }
        }
        .history-change-highlight {
          animation: historyChangeHighlight 1.2s ease-out;
        }
      `}</style>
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
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
            }}
          >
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
                aria-label="History timeline position"
                value={selectedUpdateIndex}
                onChange={(_e, v) => {
                  setSelectedUpdateIndex(v);
                }}
                min={0}
                max={session.updates.length - 1}
                step={1}
                marks={sliderMarks}
                valueLabelDisplay="auto"
                valueLabelFormat={(v) => {
                  const u = session.updates[v];
                  return u ? format(u.timestamp, 'h:mm:ss.SSS a') : '';
                }}
                disabled={session.updates.length === 1}
                size="small"
              />
            </Box>
            {selectedUpdate && (
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {selectedUpdateIndex + 1}/{session.updates.length} ·{' '}
                {format(selectedUpdate.timestamp, 'h:mm:ss.SSS a')}
              </Typography>
            )}
          </Box>

          <Divider sx={{ mb: 1, flexShrink: 0 }} />

          {/* Task metadata at this point in history */}
          {isTask && currentTaskMeta && (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1, flexShrink: 0 }}>
              {/* State */}
              {currentTaskMeta.stateId &&
                (() => {
                  const state = taskStates?.find((s) => s.id === currentTaskMeta.stateId);
                  return state ? (
                    <Chip
                      data-testid="history-meta-state"
                      size="small"
                      label={state.name}
                      sx={{ bgcolor: state.color, color: '#fff', fontSize: '0.7rem', height: 20 }}
                    />
                  ) : (
                    <Chip
                      data-testid="history-meta-state"
                      size="small"
                      label={`State: ${currentTaskMeta.stateId.substring(0, 6)}…`}
                      sx={{ fontSize: '0.7rem', height: 20 }}
                      variant="outlined"
                    />
                  );
                })()}
              {/* Priority — colored to match the priority indicator bars */}
              {currentTaskMeta.priority !== null &&
                (() => {
                  const color =
                    PRIORITY_COLORS[currentTaskMeta.priority as TaskPriority] ?? '#9CA3AF';
                  return (
                    <Chip
                      data-testid="history-meta-priority"
                      size="small"
                      label={
                        PRIORITY_LABELS[currentTaskMeta.priority] ?? `P${currentTaskMeta.priority}`
                      }
                      sx={{
                        fontSize: '0.7rem',
                        height: 20,
                        bgcolor: color,
                        color: '#fff',
                      }}
                    />
                  );
                })()}
              {/* Type — with the type's icon */}
              {currentTaskMeta.typeId &&
                (() => {
                  const type = taskTypes?.find((t) => t.id === currentTaskMeta.typeId);
                  if (!type) return null;
                  return (
                    <Chip
                      data-testid="history-meta-type"
                      size="small"
                      label={
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.3 }}>
                          <Box
                            component="span"
                            sx={{
                              display: 'inline-flex',
                              '& .MuiSvgIcon-root': { fontSize: '0.8rem' },
                            }}
                          >
                            {getIconForType(type.icon)}
                          </Box>
                          {type.name}
                        </Box>
                      }
                      sx={{ fontSize: '0.7rem', height: 20 }}
                      variant="outlined"
                    />
                  );
                })()}
              {/* Assignee */}
              {currentTaskMeta.assigneeId && (
                <Chip
                  data-testid="history-meta-assignee"
                  size="small"
                  label={`Assignee: ${assigneeName ?? currentTaskMeta.assigneeId}`}
                  sx={{ fontSize: '0.7rem', height: 20 }}
                  variant="outlined"
                />
              )}
              {/* Parent task */}
              {currentTaskMeta.parentTaskId && (
                <Chip
                  data-testid="history-meta-parent"
                  size="small"
                  label={`Parent: ${parentTaskTitle ?? '…'}`}
                  sx={{ fontSize: '0.7rem', height: 20 }}
                  variant="outlined"
                />
              )}
            </Box>
          )}

          {/* Rendered content preview — fills remaining space */}
          <Box ref={previewScrollRef} sx={{ mb: 1, flex: 1, overflow: 'auto', minHeight: 0 }}>
            {loading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
                <CircularProgress size={24} />
              </Box>
            ) : currentDoc ? (
              <Paper
                data-testid="history-preview-content"
                variant="outlined"
                sx={{ p: 2, minHeight: '100%', boxSizing: 'border-box' }}
              >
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
                sx={{
                  color: 'text.secondary',
                  fontStyle: 'italic',
                  textAlign: 'center',
                  py: 4,
                }}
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
                    slotProps={{ htmlInput: { 'data-testid': 'history-tag-name-input' } }}
                    sx={{ flex: 1 }}
                    disabled={savingTag}
                    // Opened by a user action; moving focus to the field is the expected behavior
                    // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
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
                {'Diff with'} {format(compareAnchor.timestamp, 'h:mm:ss.SSS a')}
              </Button>
            )}

            {!isTask && (
              <Button
                variant="outlined"
                size="small"
                data-testid="history-duplicate-btn"
                startIcon={
                  duplicating ? (
                    <CircularProgress size={14} />
                  ) : (
                    <ContentCopyIcon fontSize="small" />
                  )
                }
                onClick={() => {
                  void handleDuplicate();
                }}
                disabled={duplicating || restoring || loading}
              >
                {duplicating ? 'Duplicating…' : 'Duplicate'}
              </Button>
            )}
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
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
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
              ? format(selectedUpdate.timestamp, 'MMM d, yyyy h:mm:ss.SSS a')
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
