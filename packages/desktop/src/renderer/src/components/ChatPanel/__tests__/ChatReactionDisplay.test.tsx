/**
 * Tests for ChatReactionDisplay component
 *
 * Mirrors CommentPanel/__tests__/ReactionDisplay.test.tsx (gh#131 chat
 * reactions UI gap), wired to window.electronAPI.chatChannel instead of
 * .comment, and to ChatMessageReactionResponse's 'message' | 'reply'
 * targetType instead of CommentReaction's 'thread' | 'reply'.
 *
 * Covers:
 * - Renders unicode emoji reactions correctly
 * - Renders custom emoji shortcodes via EmojiText (as <img>), not literal text
 * - Chip label shows reaction count
 * - Reaction toggling (add/remove) via chatChannel.addReaction/removeReaction
 * - Filters to only the reactions matching this target (message vs. a specific reply)
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { getEmojiRegistry } from '@notecove/shared';
import type { ChatMessageReactionResponse } from '../../../types/electron';
import { ChatReactionDisplay } from '../ChatReactionDisplay';

beforeAll(() => {
  const registry = getEmojiRegistry();
  if (!registry.get('heart')) {
    registry.register({
      shortcode: 'heart',
      unicode: '❤️',
      category: 'symbols',
      tags: ['love', 'heart'],
      name: 'Red Heart',
    });
  }
  if (!registry.get('blobsmile')) {
    registry.register({
      shortcode: 'blobsmile',
      imageUrl: './emojis/blob-emoji/emoji_u1f600.svg',
      category: 'blob-emoji',
      tags: ['smile', 'happy'],
      name: 'Blob Smile',
      animated: false,
    });
  }
});

const mockAddReaction = jest.fn().mockResolvedValue({ success: true });
const mockRemoveReaction = jest.fn().mockResolvedValue({ success: true });

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    chatChannel: {
      addReaction: mockAddReaction,
      removeReaction: mockRemoveReaction,
    },
    user: {
      getCurrentProfile: jest.fn().mockResolvedValue({
        profileId: 'user-1',
        username: 'Test User',
        handle: '@testuser',
      }),
      onProfileChanged: jest.fn(() => () => {}),
    },
  },
});

function makeReaction(
  overrides: Partial<ChatMessageReactionResponse> = {}
): ChatMessageReactionResponse {
  return {
    id: 'reaction-1',
    targetType: 'message',
    targetId: 'message-1',
    emoji: '❤️',
    authorId: 'user-2',
    authorName: 'Other User',
    created: Date.now(),
    ...overrides,
  };
}

const defaultProps = {
  channelId: 'channel-1',
  messageId: 'message-1',
  targetType: 'message' as const,
  targetId: 'message-1',
};

describe('ChatReactionDisplay', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders nothing when there are no reactions', () => {
    const { container } = render(<ChatReactionDisplay {...defaultProps} reactions={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders a unicode emoji reaction with the correct count', () => {
    const reactions = [
      makeReaction({ emoji: '❤️', authorId: 'user-2' }),
      makeReaction({ id: 'reaction-2', emoji: '❤️', authorId: 'user-3', authorName: 'Third' }),
    ];
    render(<ChatReactionDisplay {...defaultProps} reactions={reactions} />);

    expect(screen.getByText('2', { exact: false })).toBeInTheDocument();
  });

  it('renders a custom emoji shortcode as an img element, not as literal text', () => {
    const reactions = [makeReaction({ emoji: ':blobsmile:', authorId: 'user-2' })];
    render(<ChatReactionDisplay {...defaultProps} reactions={reactions} />);

    const img = screen.getByRole('img', { name: /blob smile/i });
    expect(img).toBeInTheDocument();
    expect(img.tagName).toBe('IMG');
    expect(screen.queryByText(':blobsmile:')).not.toBeInTheDocument();
  });

  it('only shows reactions matching this target (message vs. a specific reply)', () => {
    const reactions = [
      makeReaction({ id: 'r-message', targetType: 'message', targetId: 'message-1', emoji: '❤️' }),
      makeReaction({ id: 'r-reply', targetType: 'reply', targetId: 'reply-1', emoji: '🎉' }),
    ];
    render(<ChatReactionDisplay {...defaultProps} reactions={reactions} />);

    expect(screen.getByText('❤️', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText('🎉', { exact: false })).not.toBeInTheDocument();
  });

  it('calls chatChannel.removeReaction when current user clicks their own reaction', async () => {
    const reactions = [
      makeReaction({ id: 'my-reaction', emoji: '❤️', authorId: 'user-1', authorName: 'Test User' }),
    ];
    render(<ChatReactionDisplay {...defaultProps} reactions={reactions} />);

    await waitFor(() => {
      expect(window.electronAPI.user.getCurrentProfile).toHaveBeenCalled();
    });

    let reactionChip: HTMLElement | undefined;
    await waitFor(() => {
      const chips = screen.getAllByRole('button');
      reactionChip = chips.find((c) => c.textContent?.includes('1'));
      expect(reactionChip).toBeDefined();
    });
    fireEvent.click(reactionChip!);

    await waitFor(() => {
      expect(mockRemoveReaction).toHaveBeenCalledWith('channel-1', 'message-1', 'my-reaction');
    });
  });

  it('calls chatChannel.addReaction when clicking an emoji the user has not reacted with', async () => {
    const reactions = [makeReaction({ id: 'other-reaction', emoji: '❤️', authorId: 'user-2' })];
    render(<ChatReactionDisplay {...defaultProps} reactions={reactions} />);

    await waitFor(() => {
      expect(window.electronAPI.user.getCurrentProfile).toHaveBeenCalled();
    });

    let reactionChip: HTMLElement | undefined;
    await waitFor(() => {
      const chips = screen.getAllByRole('button');
      reactionChip = chips.find((c) => c.textContent?.includes('1'));
      expect(reactionChip).toBeDefined();
    });
    fireEvent.click(reactionChip!);

    await waitFor(() => {
      expect(mockAddReaction).toHaveBeenCalledWith(
        'channel-1',
        'message-1',
        expect.objectContaining({
          emoji: '❤️',
          targetType: 'message',
          targetId: 'message-1',
          authorId: 'user-1',
        })
      );
    });
  });
});
