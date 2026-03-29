/**
 * Tests for ReactionPicker component
 *
 * Covers:
 * - "More reactions" button opens EmojiPicker dialog
 * - Selecting a unicode emoji calls addReaction with the unicode character
 * - Selecting a custom (blob) emoji calls addReaction with ':shortcode:' format
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { getEmojiRegistry } from '@notecove/shared';
import { ReactionPicker } from '../ReactionPicker';

// Register test emojis before tests run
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

// Mock EmojiPicker so we can control what it renders and trigger onSelect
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

const mockAddReaction = jest.fn().mockResolvedValue(undefined);

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    comment: {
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
  noteId: 'note-1',
  threadId: 'thread-1',
  targetType: 'thread' as const,
  targetId: 'target-1',
};

describe('ReactionPicker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens EmojiPicker dialog when "More reactions" button is clicked', async () => {
    render(<ReactionPicker {...defaultProps} />);

    expect(screen.queryByTestId('emoji-picker-dialog')).not.toBeInTheDocument();

    const moreButton = screen.getByRole('button', { name: /more reactions/i });
    fireEvent.click(moreButton);

    await waitFor(() => {
      expect(screen.getByTestId('emoji-picker-dialog')).toBeInTheDocument();
    });
  });

  it('closes EmojiPicker when picker calls onClose', async () => {
    render(<ReactionPicker {...defaultProps} />);

    const moreButton = screen.getByRole('button', { name: /more reactions/i });
    fireEvent.click(moreButton);

    await waitFor(() => {
      expect(screen.getByTestId('emoji-picker-dialog')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('picker-close'));

    await waitFor(() => {
      expect(screen.queryByTestId('emoji-picker-dialog')).not.toBeInTheDocument();
    });
  });

  it('calls addReaction with unicode character when a unicode emoji is selected', async () => {
    render(<ReactionPicker {...defaultProps} />);

    // Wait for profile to load
    await waitFor(() => {
      expect(window.electronAPI.user.getCurrentProfile).toHaveBeenCalled();
    });

    const moreButton = screen.getByRole('button', { name: /more reactions/i });
    fireEvent.click(moreButton);

    await waitFor(() => {
      expect(screen.getByTestId('emoji-picker-dialog')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('picker-select-unicode'));
    });

    await waitFor(() => {
      expect(mockAddReaction).toHaveBeenCalledWith(
        'note-1',
        'thread-1',
        expect.objectContaining({
          emoji: '👍',
          targetType: 'thread',
          targetId: 'target-1',
          authorId: 'user-1',
        })
      );
    });
  });

  it('calls addReaction with :shortcode: format when a custom emoji is selected', async () => {
    render(<ReactionPicker {...defaultProps} />);

    // Wait for profile to load
    await waitFor(() => {
      expect(window.electronAPI.user.getCurrentProfile).toHaveBeenCalled();
    });

    const moreButton = screen.getByRole('button', { name: /more reactions/i });
    fireEvent.click(moreButton);

    await waitFor(() => {
      expect(screen.getByTestId('emoji-picker-dialog')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('picker-select-custom'));
    });

    await waitFor(() => {
      expect(mockAddReaction).toHaveBeenCalledWith(
        'note-1',
        'thread-1',
        expect.objectContaining({
          emoji: ':blobwave:',
          targetType: 'thread',
          targetId: 'target-1',
          authorId: 'user-1',
        })
      );
    });
  });

  it('closes EmojiPicker after selecting an emoji', async () => {
    render(<ReactionPicker {...defaultProps} />);

    await waitFor(() => {
      expect(window.electronAPI.user.getCurrentProfile).toHaveBeenCalled();
    });

    const moreButton = screen.getByRole('button', { name: /more reactions/i });
    fireEvent.click(moreButton);

    await waitFor(() => {
      expect(screen.getByTestId('emoji-picker-dialog')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('picker-select-unicode'));
    });

    await waitFor(() => {
      expect(screen.queryByTestId('emoji-picker-dialog')).not.toBeInTheDocument();
    });
  });

  it('tooltip on "More reactions" button does not mention a keyboard shortcut', () => {
    render(<ReactionPicker {...defaultProps} />);

    // The button should exist but its tooltip should not mention Ctrl+Cmd+Space
    const moreButton = screen.getByRole('button', { name: /more reactions/i });
    expect(moreButton).toBeInTheDocument();

    // aria-label or title should not contain the stub shortcut
    const label = moreButton.getAttribute('aria-label') ?? moreButton.getAttribute('title') ?? '';
    expect(label).not.toMatch(/ctrl\+cmd\+space/i);
    expect(label).not.toMatch(/⌃⌘space/i);
  });
});
