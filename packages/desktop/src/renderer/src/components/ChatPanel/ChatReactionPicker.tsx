/**
 * ChatReactionPicker Component
 *
 * Displays quick reaction buttons for adding emoji reactions to a chat
 * message or reply (gh#131: reaction data/IPC/CRDT support existed, but no
 * chat UI ever rendered or added reactions). Mirrors
 * CommentPanel/ReactionPicker.tsx, wired to
 * window.electronAPI.chatChannel.addReaction instead of comment.addReaction.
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

interface ChatReactionPickerProps {
  channelId: string;
  messageId: string;
  targetType: 'message' | 'reply';
  targetId: string;
  onReactionAdded?: () => void;
}

export const ChatReactionPicker: React.FC<ChatReactionPickerProps> = ({
  channelId,
  messageId,
  targetType,
  targetId,
  onReactionAdded,
}) => {
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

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

    const unsubscribe = window.electronAPI.user.onProfileChanged((profile) => {
      setUserProfile(profile);
    });

    return unsubscribe;
  }, []);

  const handleAddReaction = async (emoji: string) => {
    if (!userProfile) return;

    try {
      await window.electronAPI.chatChannel.addReaction(channelId, messageId, {
        targetType,
        targetId,
        emoji,
        authorId: userProfile.profileId,
        authorName: userProfile.username || userProfile.handle || 'Anonymous',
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
