/**
 * Tests for ChatReactionPicker component
 *
 * Mirrors CommentPanel/__tests__/ReactionPicker.test.tsx (gh#131 chat
 * reactions UI gap): the chat message/reply reaction picker wires the same
 * quick-reaction row + EmojiPicker-dialog UX to
 * window.electronAPI.chatChannel.addReaction instead of comment.addReaction,
 * and targets a message or a reply rather than a comment thread.
 *
 * Covers:
 * - "More reactions" button opens EmojiPicker dialog
 * - Selecting a unicode emoji calls chatChannel.addReaction with the unicode character
 * - Selecting a custom (blob) emoji calls chatChannel.addReaction with ':shortcode:' format
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { getEmojiRegistry } from '@notecove/shared';
import { ChatReactionPicker } from '../ChatReactionPicker';

beforeAll(() => {
  const registry = getEmojiRegistry();
  if (!registry.get('thumbsup')) {
    registry.register({
      shortcode: 'thumbsup',
      unicode: '👍',
      category: 'people',
      tags: ['thumbs', 'up', 'like'],
      name: 'Thumbs Up',
    });
  }
  if (!registry.get('blobwave')) {
    registry.register({
      shortcode: 'blobwave',
      imageUrl: './emojis/blob-emoji/emoji_u1f44b.svg',
      category: 'blob-emoji',
      tags: ['wave', 'hello'],
      name: 'Blob Wave',
      animated: false,
    });
  }
});

jest.mock('../../EditorPanel/EmojiPicker', () => ({
  EmojiPicker: ({
    open,
    onClose,
    onSelect,
  }: {
    open: boolean;
    onClose: () => void;
    onSelect: (emoji: { shortcode: string; unicode?: string; imageUrl?: string }) => void;
  }) => {
    if (!open) return null;
    return (
      <div data-testid="emoji-picker-dialog">
        <button
          data-testid="picker-select-unicode"
          onClick={() => onSelect({ shortcode: 'thumbsup', unicode: '👍' })}
        >
          Select Unicode
        </button>
        <button
          data-testid="picker-select-custom"
          onClick={() =>
            onSelect({ shortcode: 'blobwave', imageUrl: './emojis/blob-emoji/emoji_u1f44b.svg' })
          }
        >
          Select Custom
        </button>
        <button data-testid="picker-close" onClick={onClose}>
          Close
        </button>
      </div>
    );
  },
}));

const mockAddReaction = jest.fn().mockResolvedValue({ success: true });

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    chatChannel: {
      addReaction: mockAddReaction,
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

const defaultProps = {
  channelId: 'channel-1',
  messageId: 'message-1',
  targetType: 'message' as const,
  targetId: 'message-1',
};

describe('ChatReactionPicker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens EmojiPicker dialog when "More reactions" button is clicked', async () => {
    render(<ChatReactionPicker {...defaultProps} />);

    expect(screen.queryByTestId('emoji-picker-dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /more reactions/i }));

    await waitFor(() => {
      expect(screen.getByTestId('emoji-picker-dialog')).toBeInTheDocument();
    });
  });

  it('calls chatChannel.addReaction with unicode character and message target', async () => {
    render(<ChatReactionPicker {...defaultProps} />);

    await waitFor(() => {
      expect(window.electronAPI.user.getCurrentProfile).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: /more reactions/i }));
    await waitFor(() => {
      expect(screen.getByTestId('emoji-picker-dialog')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('picker-select-unicode'));
    });

    await waitFor(() => {
      expect(mockAddReaction).toHaveBeenCalledWith(
        'channel-1',
        'message-1',
        expect.objectContaining({
          emoji: '👍',
          targetType: 'message',
          targetId: 'message-1',
          authorId: 'user-1',
        })
      );
    });
  });

  it('calls chatChannel.addReaction with :shortcode: format for a custom emoji', async () => {
    render(<ChatReactionPicker {...defaultProps} />);

    await waitFor(() => {
      expect(window.electronAPI.user.getCurrentProfile).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: /more reactions/i }));
    await waitFor(() => {
      expect(screen.getByTestId('emoji-picker-dialog')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('picker-select-custom'));
    });

    await waitFor(() => {
      expect(mockAddReaction).toHaveBeenCalledWith(
        'channel-1',
        'message-1',
        expect.objectContaining({
          emoji: ':blobwave:',
          targetType: 'message',
          targetId: 'message-1',
          authorId: 'user-1',
        })
      );
    });
  });

  it('targets a reply when targetType is reply', async () => {
    render(
      <ChatReactionPicker
        channelId="channel-1"
        messageId="message-1"
        targetType="reply"
        targetId="reply-1"
      />
    );

    await waitFor(() => {
      expect(window.electronAPI.user.getCurrentProfile).toHaveBeenCalled();
    });

    const quickButton = screen.getByText('👍').closest('button');
    expect(quickButton).not.toBeNull();

    // Re-click on each retry: the handler closes over userProfile, so the first
    // click(s) may fire before the async profile fetch has flushed into state.
    await waitFor(() => {
      fireEvent.click(quickButton!);
      expect(mockAddReaction).toHaveBeenCalledWith(
        'channel-1',
        'message-1',
        expect.objectContaining({
          emoji: '👍',
          targetType: 'reply',
          targetId: 'reply-1',
          authorId: 'user-1',
        })
      );
    });
  });
});
