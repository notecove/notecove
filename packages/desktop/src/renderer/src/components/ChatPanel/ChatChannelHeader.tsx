/**
 * ChatChannelHeader
 *
 * Shows the channel's name and description above the message list, each
 * editable in place by clicking it (gh#131 bug fix: the channel name
 * belongs in the header area that used to hold the per-channel history
 * button, and channels need a way to set a description). Modeled on
 * TaskDetailHeader.tsx's click-to-edit title pattern, simplified since a
 * channel has just the two editable fields and no debounce-while-typing
 * requirement (saves happen on blur/Enter only).
 *
 * Also hosts the back/forward navigation buttons (gh#131 bug fix: chat
 * panes need the same back/forward parity as notes/tasks), mirroring the
 * IconButton + Tooltip pattern from TaskBreadcrumb.tsx/NoteBreadcrumb.tsx.
 */

import { useEffect, useRef, useState } from 'react';
import { Box, Typography, TextField, IconButton, Tooltip } from '@mui/material';
import { ArrowBack as ArrowBackIcon, ArrowForward as ArrowForwardIcon } from '@mui/icons-material';
import type { ChatChannelResponse } from '../../types/electron';

interface ChatChannelHeaderProps {
  channel: ChatChannelResponse | null;
  onUpdate: (updates: {
    name?: string;
    description?: string | null;
  }) => Promise<{ success: boolean; error?: string }>;
  canGoBack?: boolean | undefined;
  canGoForward?: boolean | undefined;
  onGoBack?: (() => void) | undefined;
  onGoForward?: (() => void) | undefined;
}

export function ChatChannelHeader({
  channel,
  onUpdate,
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
}: ChatChannelHeaderProps) {
  const [localName, setLocalName] = useState(channel?.name ?? '');
  const [isNameEditing, setIsNameEditing] = useState(false);
  const [localDescription, setLocalDescription] = useState(channel?.description ?? '');
  const [isDescriptionEditing, setIsDescriptionEditing] = useState(false);
  const previousChannelIdRef = useRef(channel?.id);

  // Keep local text in sync with the loaded/updated channel, but never while
  // the user is mid-edit of that field (an external refresh landing then
  // would clobber what they're typing).
  useEffect(() => {
    if (!channel) return;
    if (channel.id !== previousChannelIdRef.current) {
      previousChannelIdRef.current = channel.id;
      setIsNameEditing(false);
      setIsDescriptionEditing(false);
      setLocalName(channel.name);
      setLocalDescription(channel.description ?? '');
      return;
    }
    if (!isNameEditing) setLocalName(channel.name);
    if (!isDescriptionEditing) setLocalDescription(channel.description ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isNameEditing/isDescriptionEditing are read, not meant to retrigger this on their own transitions
  }, [channel]);

  if (!channel) return null;

  const commitName = (): void => {
    setIsNameEditing(false);
    const trimmed = localName.trim();
    if (trimmed && trimmed !== channel.name) {
      void onUpdate({ name: trimmed });
    } else {
      setLocalName(channel.name);
    }
  };

  const commitDescription = (): void => {
    setIsDescriptionEditing(false);
    const trimmed = localDescription.trim();
    const current = channel.description ?? '';
    if (trimmed !== current) {
      void onUpdate({ description: trimmed || null });
    }
  };

  return (
    <Box data-testid="chat-channel-header" sx={{ p: 1.5, borderBottom: 1, borderColor: 'divider' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', mb: 0.5 }}>
        <Tooltip title="Go Back">
          <span>
            <IconButton
              size="small"
              onClick={onGoBack}
              disabled={!canGoBack}
              aria-label="Go Back"
              data-testid="nav-back-button"
              sx={{ mr: 0.25 }}
            >
              <ArrowBackIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Go Forward">
          <span>
            <IconButton
              size="small"
              onClick={onGoForward}
              disabled={!canGoForward}
              aria-label="Go Forward"
              data-testid="nav-forward-button"
            >
              <ArrowForwardIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
      {isNameEditing ? (
        <TextField
          // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the field the user just clicked into edit mode
          autoFocus
          fullWidth
          variant="standard"
          value={localName}
          onChange={(e) => {
            setLocalName(e.target.value);
          }}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              setLocalName(channel.name);
              setIsNameEditing(false);
            }
          }}
          slotProps={{ htmlInput: { 'aria-label': 'Channel name' } }}
          sx={{ '& .MuiInputBase-input': { fontWeight: 600, fontSize: '1rem' } }}
        />
      ) : (
        // Rendered as a real h2 (ADR accessibility.md Rule 6: panel titles
        // are h2) via the same variant="h6"->component="h2" mapping every
        // other panel title uses. The click-to-edit affordance's role=button
        // lives on the inner span, not the heading itself - role="button" on
        // the h2 would override its exposed accessible role to "button",
        // hiding it from the heading tree entirely (gh#131 ADR review).
        <Typography variant="h6" component="h2" sx={{ fontWeight: 600, minHeight: '1.5rem' }}>
          <Box
            component="span"
            data-testid="chat-channel-name"
            onClick={() => {
              setIsNameEditing(true);
            }}
            role="button"
            tabIndex={0}
            aria-label={`Edit channel name, currently ${localName || channel.name}`}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsNameEditing(true);
              }
            }}
            sx={{
              cursor: 'text',
              '&:hover': { opacity: 0.8 },
            }}
          >
            # {localName || channel.name}
          </Box>
        </Typography>
      )}

      {isDescriptionEditing ? (
        <TextField
          // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the field the user just clicked into edit mode
          autoFocus
          fullWidth
          variant="standard"
          placeholder="Add a description"
          value={localDescription}
          onChange={(e) => {
            setLocalDescription(e.target.value);
          }}
          onBlur={commitDescription}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              setLocalDescription(channel.description ?? '');
              setIsDescriptionEditing(false);
            }
          }}
          slotProps={{ htmlInput: { 'aria-label': 'Channel description' } }}
          sx={{ mt: 0.25 }}
        />
      ) : (
        <Typography
          data-testid="chat-channel-description"
          variant="body2"
          color="text.secondary"
          onClick={() => {
            setIsDescriptionEditing(true);
          }}
          role="button"
          tabIndex={0}
          aria-label={
            channel.description
              ? `Edit channel description, currently ${channel.description}`
              : 'Add a channel description'
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsDescriptionEditing(true);
            }
          }}
          sx={{ cursor: 'text', minHeight: '1.25rem', '&:hover': { opacity: 0.8 } }}
        >
          {channel.description || 'Add a description'}
        </Typography>
      )}
    </Box>
  );
}
