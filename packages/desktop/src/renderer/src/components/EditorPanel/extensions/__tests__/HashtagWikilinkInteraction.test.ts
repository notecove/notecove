/**
 * Test interaction between Hashtag decorations and wikilink text
 *
 * Verifies that hashtags inside wikilink brackets [[...]] are NOT
 * decorated as tags. The # in [[noteId#headingId|Title]] is a heading
 * reference, not a hashtag.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Hashtag } from '../Hashtag';

// Mock window.electronAPI
const mockElectronAPI = {
  tag: {
    getAll: jest.fn().mockResolvedValue([]),
  },
};

if (!global.window) {
  // @ts-expect-error - mocking global
  global.window = {};
}
// @ts-expect-error - mocking electronAPI
global.window.electronAPI = mockElectronAPI;

/**
 * Helper: get all hashtag decorations from the editor DOM
 */
function getHashtagDecorations(editor: Editor): { tag: string; text: string }[] {
  const elements = editor.view.dom.querySelectorAll('.hashtag');
  return Array.from(elements).map((el) => ({
    tag: el.getAttribute('data-tag') ?? '',
    text: el.textContent ?? '',
  }));
}

describe('Hashtag + Wikilink interaction', () => {
  let editor: Editor;

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  it('should NOT decorate # inside a wikilink with heading reference', () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: '',
    });

    // Insert a wikilink with heading reference (runtime format with pipe-separated title)
    editor.commands.insertContent('[[abc123def456ghij7890klmn#h_section1|My Note]]');

    const hashtags = getHashtagDecorations(editor);
    // The #h_section1 inside the wikilink should NOT be decorated
    // (Note: h_section1 is already caught by isValidHeadingId, but the principle applies)
    expect(hashtags).toEqual([]);
  });

  it('should NOT decorate # inside a same-note heading link', () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: '',
    });

    // Same-note heading link: [[#h_abcd1234|Section Title]]
    editor.commands.insertContent('[[#h_abcd1234|Section Title]]');

    const hashtags = getHashtagDecorations(editor);
    expect(hashtags).toEqual([]);
  });

  it('should decorate real hashtag but NOT # inside wikilink on same line', () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: '',
    });

    // Mix of real hashtag and wikilink with heading
    editor.commands.insertContent('#realtag [[abc123def456ghij7890klmn#h_section1|My Note]]');

    const hashtags = getHashtagDecorations(editor);
    // Only #realtag should be decorated, not #h_section1 inside the wikilink
    expect(hashtags).toEqual([{ tag: 'realtag', text: '#realtag' }]);
  });

  it('should decorate hashtag after a wikilink', () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: '',
    });

    editor.commands.insertContent('[[abc123def456ghij7890klmn|My Note]] #aftertag');

    const hashtags = getHashtagDecorations(editor);
    expect(hashtags).toEqual([{ tag: 'aftertag', text: '#aftertag' }]);
  });

  it('should NOT decorate arbitrary heading text after # in wikilink', () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: '',
    });

    // Wikilink where the heading part doesn't match the h_XXXXXXXX pattern
    // This is the key bug case — a heading reference like #Architecture
    // that looks like a valid hashtag
    editor.commands.insertContent('[[abc123def456ghij7890klmn#Architecture|Design Doc]]');

    const hashtags = getHashtagDecorations(editor);
    // #Architecture should NOT be decorated — it's inside [[...]]
    expect(hashtags).toEqual([]);
  });

  it('should handle multiple wikilinks with heading refs on the same line', () => {
    editor = new Editor({
      extensions: [StarterKit, Hashtag],
      content: '',
    });

    editor.commands.insertContent(
      '#tag1 [[noteA#h_heading1|Note A]] and [[noteB#Overview|Note B]] #tag2'
    );

    const hashtags = getHashtagDecorations(editor);
    expect(hashtags).toEqual([
      { tag: 'tag1', text: '#tag1' },
      { tag: 'tag2', text: '#tag2' },
    ]);
  });
});
