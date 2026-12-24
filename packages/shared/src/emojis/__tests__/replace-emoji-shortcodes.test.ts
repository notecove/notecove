/**
 * Tests for replaceEmojiShortcodes utility
 */

import { EmojiRegistry } from '../emoji-registry';
import { replaceEmojiShortcodes } from '../emoji-shortcode-replacer';

describe('replaceEmojiShortcodes', () => {
  let registry: EmojiRegistry;

  beforeEach(() => {
    registry = new EmojiRegistry();
    registry.register({
      shortcode: 'smile',
      unicode: '😊',
      category: 'smileys',
      tags: ['happy'],
      name: 'Smiling Face',
    });
    registry.register({
      shortcode: 'heart',
      unicode: '❤️',
      category: 'symbols',
      tags: ['love'],
      name: 'Red Heart',
    });
    registry.register({
      shortcode: 'blobwink',
      imageUrl: 'https://example.com/blobwink.svg',
      category: 'blob-emoji',
      tags: ['wink'],
      name: 'Blob Wink',
    });
  });

  it('should replace unicode emoji shortcodes with unicode characters', () => {
    const result = replaceEmojiShortcodes('Hello :smile: world', registry);
    expect(result).toBe('Hello 😊 world');
  });

  it('should replace multiple emoji shortcodes', () => {
    const result = replaceEmojiShortcodes(':smile: and :heart:', registry);
    expect(result).toBe('😊 and ❤️');
  });

  it('should leave unknown shortcodes as-is', () => {
    const result = replaceEmojiShortcodes('Hello :unknown_xyz: world', registry);
    expect(result).toBe('Hello :unknown_xyz: world');
  });

  it('should leave custom (non-unicode) emoji shortcodes as-is', () => {
    const result = replaceEmojiShortcodes('Hello :blobwink: world', registry);
    expect(result).toBe('Hello :blobwink: world');
  });

  it('should return text unchanged when no shortcodes present', () => {
    const result = replaceEmojiShortcodes('Hello world', registry);
    expect(result).toBe('Hello world');
  });

  it('should handle empty string', () => {
    const result = replaceEmojiShortcodes('', registry);
    expect(result).toBe('');
  });

  it('should handle adjacent emoji shortcodes', () => {
    const result = replaceEmojiShortcodes(':smile::heart:', registry);
    expect(result).toBe('😊❤️');
  });

  it('should handle emoji at start and end', () => {
    const result = replaceEmojiShortcodes(':smile: text :heart:', registry);
    expect(result).toBe('😊 text ❤️');
  });
});
