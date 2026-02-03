/**
 * EmojiText Component Tests
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { EmojiText } from '../EmojiText';
import { getEmojiRegistry } from '@notecove/shared';

// Register test emojis
beforeAll(() => {
  const registry = getEmojiRegistry();
  // Only register if not already there (singleton)
  if (!registry.get('smile')) {
    registry.register({
      shortcode: 'smile',
      unicode: '😊',
      category: 'smileys',
      tags: ['happy'],
      name: 'Smiling Face',
    });
  }
  if (!registry.get('heart')) {
    registry.register({
      shortcode: 'heart',
      unicode: '❤️',
      category: 'symbols',
      tags: ['love'],
      name: 'Red Heart',
    });
  }
  if (!registry.get('blobwink')) {
    registry.register({
      shortcode: 'blobwink',
      imageUrl: 'https://example.com/blobwink.svg',
      category: 'blob-emoji',
      tags: ['wink'],
      name: 'Blob Wink',
    });
  }
});

describe('EmojiText', () => {
  it('renders plain text without shortcodes unchanged', () => {
    render(<EmojiText text="Hello world" />);
    expect(screen.getByText('Hello world')).toBeInTheDocument();
  });

  it('renders unicode emoji shortcodes as emoji characters', () => {
    const { container } = render(<EmojiText text="Hello :smile: world" />);
    // Should contain the unicode emoji character
    expect(container.textContent).toContain('😊');
    // Should NOT contain the raw shortcode
    expect(container.textContent).not.toContain(':smile:');
  });

  it('renders custom emoji shortcodes as img elements', () => {
    render(<EmojiText text="Hello :blobwink: world" />);
    const img = screen.getByRole('img', { name: 'Blob Wink' });
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', 'https://example.com/blobwink.svg');
  });

  it('handles mixed text and emoji shortcodes', () => {
    const { container } = render(<EmojiText text="Start :smile: middle :heart: end" />);
    expect(container.textContent).toContain('😊');
    expect(container.textContent).toContain('❤️');
    expect(container.textContent).toContain('Start');
    expect(container.textContent).toContain('end');
  });

  it('leaves unknown shortcodes as plain text', () => {
    const { container } = render(<EmojiText text="Hello :unknown_xyz: world" />);
    expect(container.textContent).toContain(':unknown_xyz:');
  });

  it('handles empty text', () => {
    const { container } = render(<EmojiText text="" />);
    expect(container.textContent).toBe('');
  });

  it('handles adjacent emoji shortcodes', () => {
    const { container } = render(<EmojiText text=":smile::heart:" />);
    expect(container.textContent).toContain('😊');
    expect(container.textContent).toContain('❤️');
  });

  it('renders with custom className', () => {
    const { container } = render(<EmojiText text="Hello" className="custom-class" />);
    expect(container.firstChild).toHaveClass('custom-class');
  });

  it('renders as span by default', () => {
    const { container } = render(<EmojiText text="Hello" />);
    expect(container.firstChild?.nodeName).toBe('SPAN');
  });
});
