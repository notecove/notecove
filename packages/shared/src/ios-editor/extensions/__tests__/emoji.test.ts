/**
 * @jest-environment jsdom
 *
 * Tests for iOS emoji extension arrow key navigation.
 * Uses jsdom because TipTap/ProseMirror requires a DOM environment.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { iOSEmoji } from '../emoji.js';
import { getEmojiRegistry } from '../../../emojis/emoji-registry.js';

describe('iOSEmoji extension', () => {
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
        extensions: [StarterKit, iOSEmoji],
        content: '',
      });
    });

    afterEach(() => {
      editor.destroy();
    });

    function pressArrow(key: 'ArrowLeft' | 'ArrowRight') {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      editor.view.someProp('handleKeyDown', (f) => f(editor.view, event));
    }

    // For <p>before :smile: after</p>:
    // "before " = 7 chars → emoji starts at doc pos 8, ends at doc pos 15

    it('ArrowRight from before emoji jumps cursor to after emoji', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(8);
      pressArrow('ArrowRight');
      expect(editor.state.selection.from).toBe(15);
    });

    it('ArrowRight from inside emoji jumps cursor to after emoji', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(11);
      pressArrow('ArrowRight');
      expect(editor.state.selection.from).toBe(15);
    });

    it('ArrowLeft from after emoji jumps cursor to before emoji', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(15);
      pressArrow('ArrowLeft');
      expect(editor.state.selection.from).toBe(8);
    });

    it('ArrowLeft from inside emoji jumps cursor to before emoji', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(11);
      pressArrow('ArrowLeft');
      expect(editor.state.selection.from).toBe(8);
    });

    it('ArrowRight after emoji does not intercept', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(15);
      pressArrow('ArrowRight');
      expect(editor.state.selection.from).toBe(15);
    });

    it('ArrowLeft before emoji does not intercept', () => {
      editor.commands.setContent('<p>before :smile: after</p>');
      editor.commands.setTextSelection(8);
      pressArrow('ArrowLeft');
      expect(editor.state.selection.from).toBe(8);
    });

    it('ArrowRight does not intercept unrecognized shortcode', () => {
      editor.commands.setContent('<p>:unknown_xyz_abc:</p>');
      editor.commands.setTextSelection(1);
      pressArrow('ArrowRight');
      expect(editor.state.selection.from).toBe(1);
    });
  });
});
