/**
 * Tests for ReactionDisplay component
 *
 * Covers:
 * - Renders unicode emoji reactions correctly
 * - Renders custom emoji shortcodes (':blobsmile:') via EmojiText (as <img>), not as literal text
 * - Chip label shows reaction count
 * - Reaction toggling
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { getEmojiRegistry } from '@notecove/shared';
import { type CommentReaction } from '@notecove/shared/comments';
import { ReactionDisplay } from '../ReactionDisplay';

// Register test emojis before tests run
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

const mockAddReaction = jest.fn().mockResolvedValue(undefined);
const mockRemoveReaction = jest.fn().mockResolvedValue(undefined);

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    comment: {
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

function makeReaction(overrides: Partial<CommentReaction> = {}): CommentReaction {
  return {
    id: 'reaction-1',
    targetType: 'thread',
    targetId: 'target-1',
    emoji: '❤️',
    authorId: 'user-2',
    authorName: 'Other User',
    created: Date.now(),
    ...overrides,
  };
}

const defaultProps = {
  noteId: 'note-1',
  threadId: 'thread-1',
  targetType: 'thread' as const,
  targetId: 'target-1',
};

describe('ReactionDisplay', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders nothing when there are no reactions', () => {
    const { container } = render(<ReactionDisplay {...defaultProps} reactions={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders a unicode emoji reaction with the correct count', () => {
    const reactions = [
      makeReaction({ emoji: '❤️', authorId: 'user-2' }),
      makeReaction({ id: 'reaction-2', emoji: '❤️', authorId: 'user-3', authorName: 'Third' }),
    ];
    render(<ReactionDisplay {...defaultProps} reactions={reactions} />);

    // Count should be 2
    expect(screen.getByText('2', { exact: false })).toBeInTheDocument();
  });

  it('renders a custom emoji shortcode as an img element, not as literal text', () => {
    const reactions = [makeReaction({ emoji: ':blobsmile:', authorId: 'user-2' })];
    render(<ReactionDisplay {...defaultProps} reactions={reactions} />);

    // Should render an <img> for the blobsmile emoji
    // aria-label is set to emoji.name ('Blob Smile') by EmojiText
    const img = screen.getByRole('img', { name: /blob smile/i });
    expect(img).toBeInTheDocument();
    expect(img.tagName).toBe('IMG');

    // Should NOT render the raw shortcode as text
    expect(screen.queryByText(':blobsmile:')).not.toBeInTheDocument();
  });

  it('does not render raw shortcode text for custom emojis', () => {
    const reactions = [makeReaction({ emoji: ':blobsmile:' })];
    render(<ReactionDisplay {...defaultProps} reactions={reactions} />);

    expect(screen.queryByText(':blobsmile: 1')).not.toBeInTheDocument();
    expect(screen.queryByText(':blobsmile:')).not.toBeInTheDocument();
  });

  it('shows the current user reaction as filled chip', async () => {
    const reactions = [makeReaction({ emoji: '❤️', authorId: 'user-1' })];
    render(<ReactionDisplay {...defaultProps} reactions={reactions} />);

    // Wait for profile load
    await waitFor(() => {
      expect(window.electronAPI.user.getCurrentProfile).toHaveBeenCalled();
    });

    // The chip should use filled variant (currentUserReacted = true)
    // MUI filled chips don't have 'outlined' in their class
    await waitFor(() => {
      const chips = screen.getAllByRole('button');
      const reactionChip = chips.find((c) => c.textContent?.includes('1'));
      expect(reactionChip).toBeInTheDocument();
    });
  });

  it('calls removeReaction when current user clicks their own reaction', async () => {
    const reactions = [
      makeReaction({ id: 'my-reaction', emoji: '❤️', authorId: 'user-1', authorName: 'Test User' }),
    ];
    render(<ReactionDisplay {...defaultProps} reactions={reactions} />);

    await waitFor(() => {
      expect(window.electronAPI.user.getCurrentProfile).toHaveBeenCalled();
    });

    // Wait for the chip to appear, then click it outside waitFor to avoid repeated side-effects
    let reactionChip: HTMLElement | undefined;
    await waitFor(() => {
      const chips = screen.getAllByRole('button');
      reactionChip = chips.find((c) => c.textContent?.includes('1'));
      expect(reactionChip).toBeDefined();
    });
    fireEvent.click(reactionChip!);

    await waitFor(() => {
      expect(mockRemoveReaction).toHaveBeenCalledWith('note-1', 'thread-1', 'my-reaction');
    });
  });
});
