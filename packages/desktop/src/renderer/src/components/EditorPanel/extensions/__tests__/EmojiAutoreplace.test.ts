/**
 * EmojiAutoreplace Extension Tests
 *
 * Tests that typed emoticons are auto-replaced with emoji shortcodes
 * when followed by a space.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { undo } from '@tiptap/pm/history';
import { EmojiAutoreplace } from '../EmojiAutoreplace';

/**
 * Simulate a single character being typed into the editor at the current
 * cursor position. Tries handleTextInput first (matching real browser
 * behavior), then falls back to direct dispatch for non-handled input.
 */
function typeChar(editor: Editor, char: string): void {
  const { from, to } = editor.state.selection;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handled = (editor.view as any).someProp('handleTextInput', (f: any) =>
    f(editor.view, from, to, char)
  );
  if (!handled) {
    editor.view.dispatch(editor.state.tr.insertText(char, from, to));
  }
}

/**
 * Type a full string character by character.
 */
function typeString(editor: Editor, text: string): void {
  for (const char of text) {
    // After each char the selection advances; re-read it inside typeChar
    typeChar(editor, char);
  }
}

describe('EmojiAutoreplace Extension', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit.configure({ undoRedo: false }), EmojiAutoreplace],
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  describe('basic replacement on space', () => {
    function replaceResult(emoticon: string): string {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, emoticon + ' ');
      return editor.state.doc.textContent;
    }

    it(':) followed by space → :slightly_smiling_face: ', () => {
      expect(replaceResult(':)')).toBe(':slightly_smiling_face: ');
    });

    it(':-) followed by space → :slightly_smiling_face: ', () => {
      expect(replaceResult(':-)')).toBe(':slightly_smiling_face: ');
    });

    it(':D followed by space → :grinning: ', () => {
      expect(replaceResult(':D')).toBe(':grinning: ');
    });

    it(':-D followed by space → :grinning: ', () => {
      expect(replaceResult(':-D')).toBe(':grinning: ');
    });

    it(':( followed by space → :disappointed: ', () => {
      expect(replaceResult(':(')).toBe(':disappointed: ');
    });

    it(':( followed by space → :disappointed: ', () => {
      expect(replaceResult(':-(')).toBe(':disappointed: ');
    });

    it('D: followed by space → :anguished: ', () => {
      expect(replaceResult('D:')).toBe(':anguished: ');
    });

    it(';) followed by space → :wink: ', () => {
      expect(replaceResult(';)')).toBe(':wink: ');
    });

    it(';-) followed by space → :wink: ', () => {
      expect(replaceResult(';-)')).toBe(':wink: ');
    });

    it(':P followed by space → :face_with_tongue: ', () => {
      expect(replaceResult(':P')).toBe(':face_with_tongue: ');
    });

    it(':-P followed by space → :face_with_tongue: ', () => {
      expect(replaceResult(':-P')).toBe(':face_with_tongue: ');
    });

    it(':/ followed by space → :confused: ', () => {
      expect(replaceResult(':/')).toBe(':confused: ');
    });

    it(':-/ followed by space → :confused: ', () => {
      expect(replaceResult(':-/')).toBe(':confused: ');
    });

    it('<3 followed by space → :heart: ', () => {
      expect(replaceResult('<3')).toBe(':heart: ');
    });

    it('XD followed by space → :laughing: ', () => {
      expect(replaceResult('XD')).toBe(':laughing: ');
    });
  });

  describe('word boundary — no replacement mid-word', () => {
    it('does not replace D: after a letter (e.g. "ID: ")', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'ID: ');
      expect(editor.state.doc.textContent).toBe('ID: ');
    });

    it('does not replace XD after a letter (e.g. "aXD ")', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'aXD ');
      expect(editor.state.doc.textContent).toBe('aXD ');
    });

    it('does not replace XD after a digit (e.g. "0XD ")', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, '0XD ');
      expect(editor.state.doc.textContent).toBe('0XD ');
    });
  });

  describe('replacement in context (after other text)', () => {
    it('replaces emoticon at end of a sentence', () => {
      // Type the prefix manually to preserve the trailing space
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'Hello :) ');
      expect(editor.state.doc.textContent).toBe('Hello :slightly_smiling_face: ');
    });

    it('replaces D: after a space', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'oh no D: ');
      expect(editor.state.doc.textContent).toBe('oh no :anguished: ');
    });

    it('replaces XD after a space', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'lol XD ');
      expect(editor.state.doc.textContent).toBe('lol :laughing: ');
    });
  });

  describe('no replacement without trailing space', () => {
    it('does not replace :) without a space', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, ':)');
      expect(editor.state.doc.textContent).toBe(':)');
    });
  });
});

describe('EmojiAutoreplace undo behaviour', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      // Enable history so undo/redo works
      extensions: [StarterKit, EmojiAutoreplace],
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  it('Cmd+Z after XD<space> undoes conversion and leaves "XD " (space preserved)', () => {
    editor.commands.setContent('<p></p>');
    editor.commands.focus('end');
    typeString(editor, 'XD ');
    // Conversion happened → emoji shortcode
    expect(editor.state.doc.textContent).toBe(':laughing: ');

    // Undo the conversion (T2); space from T1 should remain
    undo(editor.state, editor.view.dispatch);
    expect(editor.state.doc.textContent).toBe('XD ');
  });

  it('second Cmd+Z after XD<space> removes all typed text', () => {
    editor.commands.setContent('<p></p>');
    editor.commands.focus('end');
    typeString(editor, 'XD ');

    undo(editor.state, editor.view.dispatch); // undo conversion → 'XD '
    // X, D, and space are in the same history group (typed within the same tick),
    // so a second undo removes all of them.
    undo(editor.state, editor.view.dispatch);
    expect(editor.state.doc.textContent).toBe('');
  });
});
