/**
 * ChannelHistoryView
 *
 * History overlay for a chat channel (gh#131 Phase 4): a session list, a
 * scrubber-driven transcript preview, a diff view between two scrubber
 * points, and revision tags. Mirrors HistoryView.tsx/HistoryPreviewPane.tsx's
 * note/task history overlay, but decodes a ChannelDoc instead of a
 * ProseMirror XmlFragment, and deliberately has no restore/duplicate
 * affordances — see chat-channel-history-handlers.ts's module header for why
 * CRDT-level rollback/cloning is out of scope for a live multi-party channel.
 *
 * Like HistoryPreviewPane.tsx, this decodes raw CRDT update bytes entirely
 * client-side (Y.applyUpdate on a scratch Y.Doc) rather than round-tripping
 * to the main process per scrubber position — the getSessions IPC call
 * already returns the raw update bytes for exactly this purpose.
 *
 * Rendered as a fullScreen MUI Dialog (gh#131 code review Finding -
 * Accessibility), mirroring HistoryView.tsx's conversion, for a focus trap,
 * aria-modal semantics and Escape-to-close instead of a plain position:fixed
 * Box.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- History pane decodes Yjs updates for display
import * as Y from 'yjs';
import {
  Box,
  Typography,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Slider,
  Button,
  TextField,
  Chip,
  CircularProgress,
  Dialog,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import HistoryIcon from '@mui/icons-material/History';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import LabelOutlinedIcon from '@mui/icons-material/LabelOutlined';
import { ChannelDoc } from '@notecove/shared';
import { chatMessagePlainText } from '@notecove/shared/chat';
import type { ChannelHistorySession, RevisionTag } from '../../types/electron';

interface ChannelHistoryViewProps {
  channelId: string;
  onClose: () => void;
}

function buildTranscript(doc: Y.Doc, channelId: string): string {
  const channelDoc = new ChannelDoc(channelId, doc);
  const messages = channelDoc
    .getMessages()
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  if (messages.length === 0) {
    return 'No messages yet at this point.';
  }
  const lines: string[] = [];
  for (const m of messages) {
    lines.push(`${m.authorName} (${new Date(m.created).toLocaleString()}):`);
    lines.push(m.deleted ? '[deleted]' : chatMessagePlainText(m));
    lines.push('');
  }
  return lines.join('\n');
}

export const ChannelHistoryView: React.FC<ChannelHistoryViewProps> = ({ channelId, onClose }) => {
  const [sessions, setSessions] = useState<ChannelHistorySession[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [scrubIndex, setScrubIndex] = useState(0);
  const [diffAnchorIndex, setDiffAnchorIndex] = useState<number | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [tags, setTags] = useState<RevisionTag[]>([]);
  const [tagInputOpen, setTagInputOpen] = useState(false);
  const [tagName, setTagName] = useState('');
  const tagInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (tagInputOpen) {
      tagInputRef.current?.focus();
    }
  }, [tagInputOpen]);

  useEffect(() => {
    let cancelled = false;
    void window.electronAPI.chatChannelHistory.getSessions(channelId).then((result) => {
      if (cancelled) return;
      const sorted = [...result].sort((a, b) => a.startTime - b.startTime);
      setSessions(sorted);
      const last = sorted[sorted.length - 1];
      if (last) {
        setSelectedSessionId(last.id);
        setScrubIndex(Math.max(last.updates.length - 1, 0));
        setTags(last.tags);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [channelId]);

  const selectedSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId]
  );

  const docAtIndex = (index: number): Y.Doc => {
    const doc = new Y.Doc();
    if (!selectedSession) return doc;
    for (let i = 0; i <= index && i < selectedSession.updates.length; i++) {
      const update = selectedSession.updates[i];
      if (update) Y.applyUpdate(doc, update.data);
    }
    return doc;
  };

  const transcript = useMemo(() => {
    if (!selectedSession) return '';
    return buildTranscript(docAtIndex(scrubIndex), channelId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- docAtIndex closes over selectedSession, re-derived from the same deps
  }, [selectedSession, scrubIndex, channelId]);

  const diffText = useMemo(() => {
    if (!selectedSession || diffAnchorIndex === null) return null;
    return {
      a: buildTranscript(docAtIndex(diffAnchorIndex), channelId),
      b: buildTranscript(docAtIndex(scrubIndex), channelId),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- docAtIndex closes over selectedSession, re-derived from the same deps
  }, [selectedSession, diffAnchorIndex, scrubIndex, channelId]);

  const handleSelectSession = (session: ChannelHistorySession): void => {
    setSelectedSessionId(session.id);
    setScrubIndex(Math.max(session.updates.length - 1, 0));
    setDiffAnchorIndex(null);
    setShowDiff(false);
    setTags(session.tags);
  };

  const handleCreateTag = (): void => {
    const trimmed = tagName.trim();
    if (!trimmed || !selectedSession) return;
    const stateVector = Y.encodeStateVector(docAtIndex(scrubIndex));
    const historyTimestamp = selectedSession.updates[scrubIndex]?.timestamp ?? Date.now();
    void window.electronAPI.chatChannelHistory
      .createTag(channelId, trimmed, stateVector, historyTimestamp)
      .then((tagId) => {
        const newTag: RevisionTag = {
          id: tagId,
          name: trimmed,
          stateVector,
          createdAt: Date.now(),
          historyTimestamp,
        };
        setTags((prev) => [...prev, newTag]);
        setTagName('');
        setTagInputOpen(false);
      });
  };

  if (loading) {
    return (
      <Dialog
        open
        fullScreen
        onClose={onClose}
        data-testid="channel-history-overlay"
        aria-label="Channel History"
        slotProps={{
          paper: {
            sx: {
              bgcolor: 'background.paper',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            },
          },
        }}
      >
        <CircularProgress />
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      fullScreen
      onClose={onClose}
      data-testid="channel-history-overlay"
      aria-labelledby="channel-history-view-title"
      slotProps={{
        paper: {
          sx: {
            bgcolor: 'background.paper',
            display: 'flex',
            flexDirection: 'column',
          },
        },
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          p: 1.5,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <HistoryIcon sx={{ mr: 1 }} />
        <Typography variant="h6" component="h2" id="channel-history-view-title" sx={{ flex: 1 }}>
          Channel History
        </Typography>
        <IconButton
          data-testid="channel-history-close-btn"
          onClick={onClose}
          size="small"
          aria-label="Close"
        >
          <CloseIcon />
        </IconButton>
      </Box>
      <Box sx={{ display: 'flex', flex: 1, minHeight: 0 }}>
        <Box
          data-testid="channel-history-session-list"
          sx={{ width: 260, overflowY: 'auto', borderRight: 1, borderColor: 'divider' }}
        >
          <List dense>
            {sessions.map((session) => (
              // A <ul> may only directly contain <li> elements (axe "list"
              // rule, WCAG 1.3.1) — ListItemButton alone renders a <div>,
              // so it's wrapped in a disablePadding ListItem (li) here.
              <ListItem key={session.id} disablePadding>
                <ListItemButton
                  data-testid="channel-history-session-item"
                  selected={session.id === selectedSessionId}
                  onClick={() => handleSelectSession(session)}
                >
                  <ListItemText
                    primary={new Date(session.startTime).toLocaleString()}
                    secondary={`${session.updateCount} update${session.updateCount === 1 ? '' : 's'}`}
                  />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
        </Box>
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          {selectedSession && (
            <Box sx={{ px: 2, pt: 2 }}>
              <Slider
                aria-label="History timeline position"
                value={scrubIndex}
                min={0}
                max={Math.max(selectedSession.updates.length - 1, 0)}
                step={1}
                onChange={(_event, value) => {
                  setScrubIndex(Array.isArray(value) ? value[0] : value);
                }}
              />
              <Box sx={{ display: 'flex', gap: 1, mb: 1, flexWrap: 'wrap' }}>
                <Button
                  data-testid="channel-history-diff-mode-btn"
                  size="small"
                  startIcon={<CompareArrowsIcon />}
                  onClick={() => {
                    setDiffAnchorIndex(scrubIndex);
                    setShowDiff(false);
                  }}
                >
                  Mark as diff anchor
                </Button>
                {diffAnchorIndex !== null && (
                  <Button
                    data-testid="channel-history-show-diff-btn"
                    size="small"
                    onClick={() => setShowDiff(true)}
                  >
                    Show diff
                  </Button>
                )}
                <Button
                  data-testid="channel-history-create-tag-btn"
                  size="small"
                  startIcon={<LabelOutlinedIcon />}
                  onClick={() => setTagInputOpen(true)}
                >
                  Tag
                </Button>
              </Box>
              {tagInputOpen && (
                <TextField
                  size="small"
                  inputRef={tagInputRef}
                  value={tagName}
                  onChange={(event) => setTagName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') handleCreateTag();
                  }}
                  placeholder="Tag name"
                  sx={{ mb: 1 }}
                  slotProps={{
                    htmlInput: {
                      'data-testid': 'channel-history-tag-name-input',
                      'aria-label': 'Tag name',
                    },
                  }}
                />
              )}
              {tags.length > 0 && (
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mb: 1 }}>
                  {tags.map((tag) => (
                    <Chip
                      key={tag.id}
                      data-testid="channel-history-tag-badge"
                      label={tag.name}
                      size="small"
                    />
                  ))}
                </Box>
              )}
            </Box>
          )}

          {showDiff && diffText ? (
            <Box
              data-testid="channel-history-diff-view"
              sx={{ flex: 1, display: 'flex', minHeight: 0 }}
            >
              <Box
                data-testid="channel-history-diff-pane-a"
                sx={{
                  flex: 1,
                  p: 2,
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                  borderRight: 1,
                  borderColor: 'divider',
                }}
              >
                {diffText.a}
              </Box>
              <Box
                data-testid="channel-history-diff-pane-b"
                sx={{ flex: 1, p: 2, overflowY: 'auto', whiteSpace: 'pre-wrap' }}
              >
                {diffText.b}
              </Box>
            </Box>
          ) : (
            <Box
              data-testid="channel-history-detail-pane"
              sx={{ flex: 1, p: 2, overflowY: 'auto', whiteSpace: 'pre-wrap' }}
            >
              {transcript}
            </Box>
          )}
        </Box>
      </Box>
    </Dialog>
  );
};
