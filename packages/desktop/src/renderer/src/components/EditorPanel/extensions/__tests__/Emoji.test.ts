/**
 * Emoji Extension Tests
 *
 * Tests for emoji pattern detection, rendering, and autocomplete.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Emoji, EMOJI_PATTERN } from '../Emoji';
import { getEmojiRegistry } from '@notecove/shared';

describe('Emoji Extension', () => {
  describe('EMOJI_PATTERN', () => {
    it('should match valid emoji shortcodes', () => {
      expect(':smile:'.match(EMOJI_PATTERN)).toBeTruthy();
      expect(':grin:'.match(EMOJI_PATTERN)).toBeTruthy();
      expect(':heart:'.match(EMOJI_PATTERN)).toBeTruthy();
      expect(':thumbs_up:'.match(EMOJI_PATTERN)).toBeTruthy();
      expect(':fire:'.match(EMOJI_PATTERN)).toBeTruthy();
    });

    it('should match shortcodes with hyphens', () => {
      expect(':thumbs-up:'.match(EMOJI_PATTERN)).toBeTruthy();
      expect(':face-with-tears:'.match(EMOJI_PATTERN)).toBeTruthy();
    });

    it('should match shortcodes with numbers', () => {
      expect(':100:'.match(EMOJI_PATTERN)).toBeTruthy();
      expect(':key2:'.match(EMOJI_PATTERN)).toBeTruthy();
    });

    it('should not match invalid formats', () => {
      expect('smile:'.match(EMOJI_PATTERN)).toBeFalsy(); // Missing leading :
      expect(':smile'.match(EMOJI_PATTERN)).toBeFalsy(); // Missing trailing :
      // Note: '::smile::' will match ':smile:' in the middle, which is correct
      expect(':smile with space:'.match(EMOJI_PATTERN)).toBeFalsy(); // Spaces not allowed
      expect('::'.match(EMOJI_PATTERN)).toBeFalsy(); // Empty shortcode not allowed
    });

    it('should match emojis with special characters', () => {
      // Support for emojis like thumbs up/down which use + and - in their shortcodes
      expect(':+1:'.match(EMOJI_PATTERN)).toEqual([':+1:']);
      expect(':-1:'.match(EMOJI_PATTERN)).toEqual([':-1:']);
    });

    it('should match multiple emojis in text', () => {
      const text = 'Hello :smile: how are you :wave:';
      const matches = text.match(new RegExp(EMOJI_PATTERN.source, 'g'));
      expect(matches).toHaveLength(2);
      expect(matches).toEqual([':smile:', ':wave:']);
    });

    it('should match adjacent emojis', () => {
      const text = ':smile::grin::heart:';
      const matches = text.match(new RegExp(EMOJI_PATTERN.source, 'g'));
      expect(matches).toHaveLength(3);
      expect(matches).toEqual([':smile:', ':grin:', ':heart:']);
    });

    it('should match emoji at start of text', () => {
      expect(':smile: at start'.match(EMOJI_PATTERN)).toBeTruthy();
    });

    it('should match emoji at end of text', () => {
      expect('at end :smile:'.match(EMOJI_PATTERN)).toBeTruthy();
    });
  });

  describe('Emoji rendering in editor', () => {
    let editor: Editor;
    let registry: any;

    beforeAll(() => {
      // Initialize emoji registry with test emojis
      registry = getEmojiRegistry();

      // Register test emojis for testing
      registry.register({
        shortcode: 'smile',
        unicode: '😊',
        category: 'smileys',
        tags: ['smile', 'happy'],
        name: 'Smiling Face',
      });
      registry.register({
        shortcode: 'grin',
        unicode: '😁',
        category: 'smileys',
        tags: ['grin', 'happy'],
        name: 'Grinning Face',
      });
      registry.register({
        shortcode: 'heart',
        unicode: '❤️',
        category: 'symbols',
        tags: ['heart', 'love'],
        name: 'Red Heart',
      });
      registry.register({
        shortcode: 'fire',
        unicode: '🔥',
        category: 'symbols',
        tags: ['fire', 'hot'],
        name: 'Fire',
      });
      registry.register({
        shortcode: 'wave',
        unicode: '👋',
        category: 'people',
        tags: ['wave', 'hello'],
        name: 'Waving Hand',
      });
    });

    beforeEach(() => {
      editor = new Editor({
        extensions: [StarterKit, Emoji],
        content: '',
      });
    });

    afterEach(() => {
      editor.destroy();
    });

    it('should render emoji in document', () => {
      editor.commands.setContent('<p>Hello :smile:</p>');

      const html = editor.getHTML();

      // The :smile: text should be in the document
      expect(html).toContain(':smile:');
    });

    it('should handle multiple emojis in one paragraph', () => {
      editor.commands.setContent('<p>:smile: :grin: :heart:</p>');

      const html = editor.getHTML();

      expect(html).toContain(':smile:');
      expect(html).toContain(':grin:');
      expect(html).toContain(':heart:');
    });

    it('should handle adjacent emojis', () => {
      editor.commands.setContent('<p>:smile::grin::heart:</p>');

      const html = editor.getHTML();

      expect(html).toContain(':smile:');
      expect(html).toContain(':grin:');
      expect(html).toContain(':heart:');
    });

    it('should handle emoji at start of document', () => {
      editor.commands.setContent('<p>:smile: at start</p>');

      const html = editor.getHTML();

      expect(html).toContain(':smile:');
    });

    it('should handle emoji at end of document', () => {
      editor.commands.setContent('<p>at end :smile:</p>');

      const html = editor.getHTML();

      expect(html).toContain(':smile:');
    });

    it('should handle text mixed with emojis', () => {
      editor.commands.setContent('<p>Hello :smile: how are :wave: you?</p>');

      const html = editor.getHTML();

      expect(html).toContain('Hello');
      expect(html).toContain(':smile:');
      expect(html).toContain('how are');
      expect(html).toContain('you?');
    });

    it('should not render invalid emoji shortcodes', () => {
      editor.commands.setContent('<p>:invalid_emoji_xyz:</p>');

      const html = editor.getHTML();

      // Should remain as plain text since emoji doesn't exist
      expect(html).toContain(':invalid_emoji_xyz:');
    });

    it('should handle emoji in multiple paragraphs', () => {
      editor.commands.setContent('<p>:smile:</p><p>:grin:</p><p>:heart:</p>');

      const html = editor.getHTML();

      expect(html).toContain(':smile:');
      expect(html).toContain(':grin:');
      expect(html).toContain(':heart:');
    });

    it('should preserve emoji after typing', () => {
      editor.commands.setContent('<p>:smile:</p>');

      // Type at the end
      editor.commands.focus('end');
      editor.commands.insertContent(' hello');

      const html = editor.getHTML();

      expect(html).toContain(':smile:');
      expect(html).toContain('hello');
    });

    it('should handle editing around emojis', () => {
      editor.commands.setContent('<p>before :smile: after</p>');

      // Move cursor before emoji and type
      editor.commands.setTextSelection(8); // Position before :smile:
      editor.commands.insertContent('text ');

      const html = editor.getHTML();

      expect(html).toContain('before text :smile: after');
    });

    it('should handle deleting emoji', () => {
      editor.commands.setContent('<p>:smile:</p>');

      // Select all and delete
      editor.commands.selectAll();
      editor.commands.deleteSelection();

      const html = editor.getHTML();

      expect(html).not.toContain(':smile:');
    });

    it('should not duplicate emoji when inserting space right after shortcode', () => {
      // Simulate: user types :smile: then presses space
      editor.commands.setContent('<p>:smile:</p>');

      // Position cursor right after the closing : of :smile: (position 8)
      editor.commands.setTextSelection(8);
      editor.commands.insertContent(' ');

      const text = editor.state.doc.textContent;

      // Should have exactly one :smile: shortcode, not two
      const matches = text.match(/:smile:/g);
      expect(matches).toHaveLength(1);
    });

    it('should not duplicate emoji when inserting space between shortcode and trailing space', () => {
      // Simulate: autocomplete inserts ":smile: ", user presses left then space
      editor.commands.setContent('<p>:smile: </p>');

      // Position cursor right after :smile: but before the trailing space (position 8)
      editor.commands.setTextSelection(8);
      editor.commands.insertContent(' ');

      const text = editor.state.doc.textContent;

      // Should have exactly one :smile: shortcode
      const matches = text.match(/:smile:/g);
      expect(matches).toHaveLength(1);
    });
  });

  describe('Arrow key navigation', () => {
    let editor: Editor;

    beforeAll(() => {
      const registry = getEmojiRegistry();
      registry.register({
        shortcode: 'smile',
        unicode: '😊',
        category: 'smileys',
        tags: ['smile'],
        name: 'Smiling Face',
      });
    });

    beforeEach(() => {
      editor = new Editor({
        extensions: [StarterKit, Emoji],
        content: '',
      });
    });

    afterEach(() => {
      editor.destroy();
    });

    function pressArrow(key: 'ArrowLeft' | 'ArrowRight') {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      // Use someProp to directly invoke ProseMirror's keydown handler chain
      // (more reliable than dispatchEvent in jsdom)
      editor.view.someProp('handleKeyDown', (f) => f(editor.view, event));
    }

    // For <p>before :smile: after</p>:
    // "before " = 7 chars → emoji starts at doc pos 8, ends at doc pos 15 (":smile:" = 7 chars)

    it('ArrowRight from before emoji jumps cursor to after emoji', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(8); // just before :smile:
      pressArrow('ArrowRight');
      expect(editor.state.selection.from).toBe(15);
    });

    it('ArrowRight from inside emoji jumps cursor to after emoji', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(11); // inside :smile:
      pressArrow('ArrowRight');
      expect(editor.state.selection.from).toBe(15);
    });

    it('ArrowLeft from after emoji jumps cursor to before emoji', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(15); // just after :smile:
      pressArrow('ArrowLeft');
      expect(editor.state.selection.from).toBe(8);
    });

    it('ArrowLeft from inside emoji jumps cursor to before emoji', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(11); // inside :smile:
      pressArrow('ArrowLeft');
      expect(editor.state.selection.from).toBe(8);
    });

    it('ArrowRight after emoji does not intercept (cursor stays — no native movement in jsdom)', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(15); // just after :smile:
      pressArrow('ArrowRight');
      // Our handler should not intercept; cursor stays (native movement doesn't fire in jsdom)
      expect(editor.state.selection.from).toBe(15);
    });

    it('ArrowLeft before emoji does not intercept (cursor stays — no native movement in jsdom)', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(8); // just before :smile:
      pressArrow('ArrowLeft');
      // Our handler should not intercept; cursor stays
      expect(editor.state.selection.from).toBe(8);
    });

    it('ArrowRight does not intercept unrecognized shortcode', () => {
      editor.commands.setContent('<p>:unknown_xyz_abc:</p>');
      editor.commands.setTextSelection(1); // before the shortcode
      pressArrow('ArrowRight');
      // Our handler should not intercept; cursor stays
      expect(editor.state.selection.from).toBe(1);
    });

    it('typing after ArrowRight over emoji does not duplicate emoji widget', () => {
      // Regression test: ArrowRight jumps cursor to range.to (end of :smile:).
      // Inserting a char there triggered incremental decoration update with a range
      // straddling the emoji boundary, causing the widget to be re-added while
      // the old widget was never removed — producing a visual duplicate emoji.
      editor.commands.setContent('<p>:smile:</p>');
      // :smile: is at pos 1-8 in <p>:smile:</p>
      editor.commands.setTextSelection(1); // before :smile:
      pressArrow('ArrowRight'); // jumps to pos 8
      expect(editor.state.selection.from).toBe(8);

      // Insert 'S' via transaction (simulates typing immediately after the jump)
      editor.view.dispatch(editor.state.tr.insertText('S', 8));

      // Document text must be exactly :smile:S — no text duplication
      expect(editor.state.doc.textContent).toBe(':smile:S');

      // DOM must have exactly one emoji widget span (the visible 😊)
      const emojiWidgets = Array.from(
        editor.view.dom.querySelectorAll('span[data-shortcode="smile"]')
      ).filter((el) => (el as HTMLElement).textContent === '😊');
      expect(emojiWidgets).toHaveLength(1);
    });
  });

  describe('Emoji autocomplete', () => {
    let editor: Editor;
    let registry: any;

    beforeAll(() => {
      registry = getEmojiRegistry();
      // Test emojis already registered in previous describe block
      // (registry is a singleton)
    });

    beforeEach(() => {
      editor = new Editor({
        extensions: [StarterKit, Emoji],
        content: '',
      });
    });

    afterEach(() => {
      editor.destroy();
    });

    it('should search emojis by shortcode', () => {
      const results = registry.search('smile');

      expect(results.length).toBeGreaterThan(0);
      // Results are EmojiSearchResult objects with emoji and score properties
      // Verify at least one result contains 'smile' in shortcode or tags
      const hasSmile = results.some(
        (r: any) => r.emoji.shortcode.includes('smile') || r.emoji.tags.includes('smile')
      );
      expect(hasSmile).toBe(true);
    });

    it('should return multiple matching emojis', () => {
      const results = registry.search('grin');

      expect(results.length).toBeGreaterThan(0);
    });

    it('should return empty array for non-existent emoji', () => {
      const results = registry.search('nonexistent_xyz_123');

      expect(results).toEqual([]);
    });

    it('should search case-insensitively', () => {
      const lowerResults = registry.search('smile');
      const upperResults = registry.search('SMILE');
      const mixedResults = registry.search('SmIlE');

      expect(lowerResults.length).toBeGreaterThan(0);
      expect(upperResults.length).toBeGreaterThan(0);
      expect(mixedResults.length).toBeGreaterThan(0);
    });

    it('should limit search results', () => {
      const results = registry.search('face', 5);

      expect(results.length).toBeLessThanOrEqual(5);
    });
  });

  describe('Error handling', () => {
    let editor: Editor;
    let registry: any;

    beforeAll(() => {
      registry = getEmojiRegistry();
    });

    beforeEach(() => {
      editor = new Editor({
        extensions: [StarterKit, Emoji],
        content: '',
      });
    });

    afterEach(() => {
      editor.destroy();
    });

    it('should handle missing emoji gracefully', () => {
      editor.commands.setContent('<p>:nonexistent:</p>');

      const html = editor.getHTML();

      // Should keep the :shortcode: as plain text
      expect(html).toContain(':nonexistent:');
    });

    it('should handle empty shortcode', () => {
      editor.commands.setContent('<p>::</p>');

      const html = editor.getHTML();

      // Should not crash
      expect(html).toContain('::');
    });

    it('should handle malformed shortcodes', () => {
      editor.commands.setContent('<p>:smile</p>');

      const html = editor.getHTML();

      // Should not match (missing trailing :)
      expect(html).toContain(':smile');
    });

    it('should get emoji from registry', () => {
      const emoji = registry.get('smile');

      expect(emoji).toBeDefined();
      expect(emoji?.shortcode).toBe('smile');
    });

    it('should return undefined for non-existent emoji', () => {
      const emoji = registry.get('nonexistent_xyz');

      expect(emoji).toBeUndefined();
    });

    it('should provide registry stats', () => {
      const stats = registry.getStats();

      expect(stats).toHaveProperty('totalEmojis');
      expect(stats.totalEmojis).toBeGreaterThanOrEqual(0);
      expect(stats).toHaveProperty('unicodeEmojis');
      expect(stats).toHaveProperty('customEmojis');
      expect(stats).toHaveProperty('categories');
    });
  });

  describe('Performance', () => {
    let editor: Editor;

    beforeEach(() => {
      editor = new Editor({
        extensions: [StarterKit, Emoji],
        content: '',
      });
    });

    afterEach(() => {
      editor.destroy();
    });

    it('should handle large documents with many emojis', () => {
      // Create a document with 100 emojis
      const content = '<p>' + ':smile: '.repeat(100) + '</p>';

      const start = Date.now();
      editor.commands.setContent(content);
      const elapsed = Date.now() - start;

      // Generous bound: guards against pathological slowness without flaking under parallel CI load
      expect(elapsed).toBeLessThan(2000);

      const html = editor.getHTML();
      expect(html).toContain(':smile:');
    });

    it('should handle incremental updates efficiently', () => {
      editor.commands.setContent('<p>:smile:</p>');

      // Make multiple small edits
      const start = Date.now();
      for (let i = 0; i < 10; i++) {
        editor.commands.focus('end');
        editor.commands.insertContent(' :grin:');
      }
      const elapsed = Date.now() - start;

      // Should complete in reasonable time (< 1000ms allows for CI/parallel test CPU contention)
      expect(elapsed).toBeLessThan(1000);
    });
  });
});
