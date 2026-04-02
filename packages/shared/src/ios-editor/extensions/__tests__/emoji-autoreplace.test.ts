/**
 * @jest-environment jsdom
 *
 * Tests for iOS emoji-autoreplace extension.
 * Uses jsdom because TipTap/ProseMirror requires a DOM environment.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { undo } from '@tiptap/pm/history';
import { iOSEmojiAutoreplace } from '../emoji-autoreplace.js';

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

function typeString(editor: Editor, text: string): void {
  for (const char of text) {
    typeChar(editor, char);
  }
}

describe('iOSEmojiAutoreplace extension', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit.configure({ undoRedo: false }), iOSEmojiAutoreplace],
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

    it(':) → :slightly_smiling_face: ', () => {
      expect(replaceResult(':)')).toBe(':slightly_smiling_face: ');
    });

    it(':D → :grinning: ', () => {
      expect(replaceResult(':D')).toBe(':grinning: ');
    });

    it(':( → :disappointed: ', () => {
      expect(replaceResult(':(')).toBe(':disappointed: ');
    });

    it('D: → :anguished: ', () => {
      expect(replaceResult('D:')).toBe(':anguished: ');
    });

    it(';) → :wink: ', () => {
      expect(replaceResult(';)')).toBe(':wink: ');
    });

    it(':P → :face_with_tongue: ', () => {
      expect(replaceResult(':P')).toBe(':face_with_tongue: ');
    });

    it(':/ → :confused: ', () => {
      expect(replaceResult(':/')).toBe(':confused: ');
    });

    it('<3 → :heart: ', () => {
      expect(replaceResult('<3')).toBe(':heart: ');
    });

    it('XD → :laughing: ', () => {
      expect(replaceResult('XD')).toBe(':laughing: ');
    });
  });

  describe('word boundary — no replacement mid-word', () => {
    it('does not replace D: inside "ID: "', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'ID: ');
      expect(editor.state.doc.textContent).toBe('ID: ');
    });

    it('does not replace XD after a letter', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'aXD ');
      expect(editor.state.doc.textContent).toBe('aXD ');
    });
  });

  describe('replacement in context', () => {
    it('replaces XD after a space', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'lol XD ');
      expect(editor.state.doc.textContent).toBe('lol :laughing: ');
    });
  });
});

describe('iOSEmojiAutoreplace undo behaviour', () => {
  let editor: Editor;

  beforeEach(() => {
    // Enable history so undo/redo works
    editor = new Editor({
      extensions: [StarterKit, iOSEmojiAutoreplace],
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  it('undo after XD<space> undoes conversion and leaves "XD " (space preserved)', () => {
    editor.commands.setContent('<p></p>');
    editor.commands.focus('end');
    typeString(editor, 'XD ');
    expect(editor.state.doc.textContent).toBe(':laughing: ');

    undo(editor.state, editor.view.dispatch);
    expect(editor.state.doc.textContent).toBe('XD ');
  });

  it('second undo after XD<space> removes all typed text', () => {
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
