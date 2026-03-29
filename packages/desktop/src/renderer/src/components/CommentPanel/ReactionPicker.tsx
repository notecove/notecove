/**
 * ReactionPicker Component
 *
 * Displays quick reaction buttons for adding emoji reactions to comments.
 * The "More reactions" button opens the full EmojiPicker for custom emoji support.
 */

import React, { useState, useEffect } from 'react';
import { Box, IconButton, Tooltip } from '@mui/material';
import { AddReaction as AddReactionIcon } from '@mui/icons-material';
import { type Emoji } from '@notecove/shared';
import { EmojiPicker } from '../EditorPanel/EmojiPicker';

const QUICK_REACTIONS = ['👍', '👎', '❤️', '🎉', '😄', '🤔'];

interface UserProfile {
  profileId: string;
  username: string;
  handle: string;
}

interface ReactionPickerProps {
  noteId: string;
  threadId: string;
  targetType: 'thread' | 'reply';
  targetId: string;
  onReactionAdded?: () => void;
}

export const ReactionPicker: React.FC<ReactionPickerProps> = ({
  noteId,
  threadId,
  targetType,
  targetId,
  onReactionAdded,
}) => {
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Fetch user profile on mount and subscribe to changes
  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const profile = await window.electronAPI.user.getCurrentProfile();
        setUserProfile(profile);
      } catch (error) {
        console.error('Failed to fetch user profile:', error);
      }
    };
    void fetchProfile();

    // Subscribe to profile changes
    const unsubscribe = window.electronAPI.user.onProfileChanged((profile) => {
      setUserProfile(profile);
    });

    return unsubscribe;
  }, []);

  const handleAddReaction = async (emoji: string) => {
    if (!userProfile) return;

    try {
      await window.electronAPI.comment.addReaction(noteId, threadId, {
        targetType,
        targetId,
        emoji,
        authorId: userProfile.profileId,
        authorName: userProfile.username || userProfile.handle || 'Anonymous',
        created: Date.now(),
      });
      onReactionAdded?.();
    } catch (error) {
      console.error('Failed to add reaction:', error);
    }
  };

  const handlePickerSelect = (emoji: Emoji) => {
    // Unicode emojis: store as the actual unicode character (per ADR)
    // Custom emojis (blob/image-based): store as ':shortcode:' (per ADR)
    const emojiString = emoji.unicode ?? `:${emoji.shortcode}:`;
    setPickerOpen(false);
    void handleAddReaction(emojiString);
  };

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.25,
      }}
      onClick={(e) => {
        e.stopPropagation();
      }}
    >
      {QUICK_REACTIONS.map((emoji) => (
        <Tooltip key={emoji} title={`React with ${emoji}`} placement="top">
          <IconButton
            size="small"
            onClick={() => {
              void handleAddReaction(emoji);
            }}
            sx={{
              fontSize: '0.875rem',
              padding: '2px',
              minWidth: '24px',
              '&:hover': {
                backgroundColor: 'action.hover',
              },
            }}
          >
            {emoji}
          </IconButton>
        </Tooltip>
      ))}
      <Tooltip title="More reactions" placement="top">
        <IconButton
          size="small"
          aria-label="More reactions"
          onClick={() => {
            setPickerOpen(true);
          }}
          sx={{
            padding: '2px',
            minWidth: '24px',
          }}
        >
          <AddReactionIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>
      <EmojiPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handlePickerSelect}
      />
    </Box>
  );
};
