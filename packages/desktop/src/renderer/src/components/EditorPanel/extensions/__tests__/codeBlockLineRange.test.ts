/**
 * Tests for triple-click line selection in code blocks.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { NotecoveCodeBlock } from '../CodeBlockLowlight';
import { getCodeBlockLineRange } from '../codeBlockLineRange';

describe('getCodeBlockLineRange', () => {
  const text = 'foo\nbar baz\nqux';

  it('returns the first line', () => {
    expect(getCodeBlockLineRange(text, 1)).toEqual({ from: 0, to: 3 });
  });

  it('returns a middle line without newlines', () => {
    expect(getCodeBlockLineRange(text, 6)).toEqual({ from: 4, to: 11 });
  });

  it('returns the last line (no trailing newline)', () => {
    expect(getCodeBlockLineRange(text, 14)).toEqual({ from: 12, to: 15 });
  });

  it('treats offset at end of a line as part of that line', () => {
    expect(getCodeBlockLineRange(text, 3)).toEqual({ from: 0, to: 3 });
  });

  it('treats offset at start of a line as part of that line', () => {
    expect(getCodeBlockLineRange(text, 4)).toEqual({ from: 4, to: 11 });
  });

  it('returns an empty range for an empty line', () => {
    expect(getCodeBlockLineRange('a\n\nb', 2)).toEqual({ from: 2, to: 2 });
  });

  it('returns an empty range for an empty first line', () => {
    expect(getCodeBlockLineRange('\nb', 0)).toEqual({ from: 0, to: 0 });
  });

  it('handles a single-line block', () => {
    expect(getCodeBlockLineRange('only', 2)).toEqual({ from: 0, to: 4 });
  });
});

describe('NotecoveCodeBlock triple-click', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit.configure({ codeBlock: false }), NotecoveCodeBlock],
      content: {
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            content: [{ type: 'text', text: 'foo\nbar baz\nqux' }],
          },
          { type: 'paragraph', content: [{ type: 'text', text: 'hello world' }] },
        ],
      },
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  const tripleClick = (pos: number): boolean =>
    Boolean(
      editor.view.someProp('handleTripleClick', (f) =>
        f(editor.view, pos, new MouseEvent('mousedown', { detail: 3 }))
      )
    );

  it('selects exactly the clicked logical line inside a code block', () => {
    // code block content starts at pos 1; "bar baz" spans 5..12
    expect(tripleClick(7)).toBe(true);
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe('bar baz');
    expect(from).toBe(5);
    expect(to).toBe(12);
  });

  it('does not handle triple-click outside a code block', () => {
    // paragraph starts after code block (node size 17): content at 18+
    expect(tripleClick(20)).toBe(false);
  });
});
