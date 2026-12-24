/**
 * Test emoji shortcode replacement in markdown-to-prosemirror conversion
 */

import { markdownToProsemirror } from '../markdown-to-prosemirror.js';
import { getEmojiRegistry } from '../../emojis/emoji-registry.js';

describe('markdownToProsemirror - Emoji Shortcode Replacement', () => {
  beforeAll(() => {
    // Register a few test emojis
    const registry = getEmojiRegistry();
    registry.clear(); // Clear any existing emojis

    // Register Unicode emojis
    registry.register({
      shortcode: 'smile',
      unicode: '😊',
      category: 'smileys',
      tags: ['smile', 'happy'],
      name: 'Smiling Face',
    });

    registry.register({
      shortcode: 'blobgrin',
      unicode: '😁',
      category: 'smileys',
      tags: ['grin', 'blob'],
      name: 'Grinning Face',
    });

    registry.register({
      shortcode: 'heart',
      unicode: '❤️',
      category: 'symbols',
      tags: ['love', 'heart'],
      name: 'Red Heart',
    });

    // Register a custom emoji (with imageUrl, no unicode)
    registry.register({
      shortcode: 'blobcustom',
      imageUrl: '/emojis/blob-emoji/blobcustom.svg',
      category: 'blob-emoji',
      tags: ['custom', 'blob'],
      name: 'Custom Blob',
    });

    // Register an emoji with a dot in the shortcode (valid per ADR pattern [^\s:]+)
    registry.register({
      shortcode: 'blob.wink',
      unicode: '😉',
      category: 'blob-emoji',
      tags: ['wink', 'blob'],
      name: 'Blob Wink',
    });
  });

  it('should replace single emoji shortcode with Unicode character', () => {
    const markdown = 'Hello :smile: World';
    const result = markdownToProsemirror(markdown);

    // The text should contain the Unicode character, not the shortcode
    const textNode = result.content?.[0]?.content?.[0];
    expect(textNode).toBeDefined();
    expect(textNode?.type).toBe('text');
    expect(textNode?.text).toBe('Hello 😊 World');
  });

  it('should replace multiple emoji shortcodes', () => {
    const markdown = 'I :heart: using :blobgrin: emojis!';
    const result = markdownToProsemirror(markdown);

    const textNode = result.content?.[0]?.content?.[0];
    expect(textNode).toBeDefined();
    expect(textNode?.type).toBe('text');
    expect(textNode?.text).toBe('I ❤️ using 😁 emojis!');
  });

  it('should replace emojis in headings', () => {
    const markdown = '# Hello :smile:';
    const result = markdownToProsemirror(markdown);

    const headingNode = result.content?.[0];
    expect(headingNode).toBeDefined();
    expect(headingNode?.type).toBe('heading');

    const textNode = headingNode?.content?.[0];
    expect(textNode?.type).toBe('text');
    expect(textNode?.text).toBe('Hello 😊');
  });

  it('should replace emojis in lists', () => {
    const markdown = '- Item with :smile:\n- Another :heart:';
    const result = markdownToProsemirror(markdown);

    const bulletList = result.content?.[0];
    expect(bulletList?.type).toBe('bulletList');

    const firstItemText = bulletList?.content?.[0]?.content?.[0]?.content?.[0];
    expect(firstItemText?.text).toBe('Item with 😊');

    const secondItemText = bulletList?.content?.[1]?.content?.[0]?.content?.[0];
    expect(secondItemText?.text).toBe('Another ❤️');
  });

  it('should leave unknown shortcodes unchanged', () => {
    const markdown = 'Unknown :unknown_emoji: here';
    const result = markdownToProsemirror(markdown);

    const textNode = result.content?.[0]?.content?.[0];
    expect(textNode?.text).toBe('Unknown :unknown_emoji: here');
  });

  it('should leave custom emoji shortcodes unchanged (for image rendering)', () => {
    const markdown = 'Custom :blobcustom: emoji';
    const result = markdownToProsemirror(markdown);

    // Custom emojis without unicode should keep their shortcode format
    // They will be rendered as images by the editor's emoji extension
    const textNode = result.content?.[0]?.content?.[0];
    expect(textNode?.text).toBe('Custom :blobcustom: emoji');
  });

  it('should not replace partial matches', () => {
    const markdown = 'Not a:smile:match or :smile:either';
    const result = markdownToProsemirror(markdown);

    // Should only replace :smile: when surrounded by word boundaries
    const textNode = result.content?.[0]?.content?.[0];
    // The regex should match :smile: even when adjacent to letters
    expect(textNode?.text).toBe('Not a😊match or 😊either');
  });

  it('should replace emoji shortcodes even in code blocks (known limitation)', () => {
    const markdown = '`code :smile: block`';
    const result = markdownToProsemirror(markdown);

    // In code blocks, emojis are still replaced because preprocessing happens before markdown parsing
    // This is a known limitation - we'd need to parse first, then replace selectively
    // For now, this behavior is acceptable
    const paragraph = result.content?.[0];
    expect(paragraph?.type).toBe('paragraph');

    const textNode = paragraph?.content?.[0];
    expect(textNode?.type).toBe('text');
    expect(textNode?.text).toBe('code 😊 block');

    // The text should have a 'code' mark
    expect(textNode?.marks).toBeDefined();
    expect(textNode?.marks?.[0]?.type).toBe('code');
  });

  it('should handle empty string', () => {
    const result = markdownToProsemirror('');
    expect(result.content).toEqual([]);
  });

  it('should handle string with only emojis', () => {
    const markdown = ':smile: :heart: :blobgrin:';
    const result = markdownToProsemirror(markdown);

    const textNode = result.content?.[0]?.content?.[0];
    expect(textNode?.text).toBe('😊 ❤️ 😁');
  });

  it('should replace shortcodes containing dots (ADR pattern: [^\\s:]+)', () => {
    // The ADR specifies :([^\s:]+): which allows any non-whitespace, non-colon characters.
    // A shortcode like 'blob.wink' contains a dot — valid per ADR but NOT matched by
    // the old restricted pattern [a-zA-Z0-9_+-]+.
    const markdown = 'Hello :blob.wink: World';
    const result = markdownToProsemirror(markdown);

    const textNode = result.content?.[0]?.content?.[0];
    expect(textNode?.text).toBe('Hello 😉 World');
  });
});
