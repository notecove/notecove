/**
 * ChatReactionDisplay Component
 *
 * Displays aggregated reactions on a chat message or reply, with hover
 * tooltips showing who reacted (gh#131: reaction data/IPC/CRDT support
 * existed, but no chat UI ever rendered or added reactions). Mirrors
 * CommentPanel/ReactionDisplay.tsx, wired to
 * window.electronAPI.chatChannel.addReaction/removeReaction instead of
 * comment.addReaction/removeReaction.
 */

import React, { useState, useEffect } from 'react';
import { Box, Chip, Tooltip } from '@mui/material';
import { aggregateReactions } from '@notecove/shared/comments';
import { EmojiText } from '../EmojiText/EmojiText';
import type { ChatMessageReactionResponse } from '../../types/electron';

interface UserProfile {
  profileId: string;
  username: string;
  handle: string;
}

interface ChatReactionDisplayProps {
  channelId: string;
  messageId: string;
  reactions: ChatMessageReactionResponse[];
  targetType: 'message' | 'reply';
  targetId: string;
  onReactionToggled?: () => void;
}

export const ChatReactionDisplay: React.FC<ChatReactionDisplayProps> = ({
  channelId,
  messageId,
  reactions,
  targetType,
  targetId,
  onReactionToggled,
}) => {
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  useEffect(() => {
    window.electronAPI.user
      .getCurrentProfile()
      .then((profile) => {
        setUserProfile(profile);
      })
      .catch((err: unknown) => {
        console.error('[ChatReactionDisplay] Failed to get user profile:', err);
        setUserProfile({
          profileId: 'unknown',
          username: 'Anonymous',
          handle: '@anonymous',
        });
      });

    const unsubscribe = window.electronAPI.user.onProfileChanged((profile) => {
      setUserProfile(profile);
    });

    return unsubscribe;
  }, []);

  const targetReactions = reactions.filter(
    (r) => r.targetType === targetType && r.targetId === targetId
  );

  const currentUserId = userProfile?.profileId ?? '';
  const aggregated = aggregateReactions(targetReactions, currentUserId);

  if (aggregated.length === 0) {
    return null;
  }

  const handleToggleReaction = async (emoji: string, currentUserReacted: boolean) => {
    if (!userProfile) return;

    try {
      if (currentUserReacted) {
        const userReaction = targetReactions.find(
          (r) => r.emoji === emoji && r.authorId === userProfile.profileId
        );
        if (userReaction) {
          await window.electronAPI.chatChannel.removeReaction(
            channelId,
            messageId,
            userReaction.id
          );
        }
      } else {
        await window.electronAPI.chatChannel.addReaction(channelId, messageId, {
          targetType,
          targetId,
          emoji,
          authorId: userProfile.profileId,
          authorName: userProfile.username || 'Anonymous',
        });
      }
      onReactionToggled?.();
    } catch (error) {
      console.error('Failed to toggle reaction:', error);
    }
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 0.5,
        mt: 0.5,
      }}
      onClick={(e) => {
        e.stopPropagation();
      }}
    >
      {aggregated.map((reaction) => (
        <Tooltip
          key={reaction.emoji}
          title={reaction.users.map((u) => u.name).join(', ')}
          placement="top"
        >
          <Chip
            label={
              <Box
                component="span"
                sx={{ display: 'inline-flex', alignItems: 'center', gap: '0.2em' }}
              >
                <EmojiText text={reaction.emoji} />
                {reaction.count}
              </Box>
            }
            size="small"
            variant={reaction.currentUserReacted ? 'filled' : 'outlined'}
            onClick={() => {
              void handleToggleReaction(reaction.emoji, reaction.currentUserReacted);
            }}
            sx={{
              cursor: 'pointer',
              height: '22px',
              fontSize: '0.75rem',
              '& .MuiChip-label': {
                px: 0.75,
              },
              ...(reaction.currentUserReacted && {
                backgroundColor: 'primary.light',
                color: 'primary.contrastText',
              }),
            }}
          />
        </Tooltip>
      ))}
    </Box>
  );
};
