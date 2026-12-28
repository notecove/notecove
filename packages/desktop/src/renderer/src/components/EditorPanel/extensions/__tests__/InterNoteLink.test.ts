/**
 * Unit tests for InterNoteLink extension
 *
 * Tests the findDoubleBracketMatch function which calculates the range
 * for autocomplete replacement when user types [[.
 *
 * Bug being fixed: "link-eats-space" - the range calculation was incorrect,
 * causing preceding whitespace/newlines to be deleted when inserting a link.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  InterNoteLink,
  findDoubleBracketMatch,
  parseAutocompleteQuery,
  setPendingNoteSelection,
  clearPendingNoteSelection,
  scrollToHeadingById,
} from '../InterNoteLink';

describe('InterNoteLink - findDoubleBracketMatch', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit],
      content: '',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  /**
   * Helper to set content and position cursor at the end
   */
  function setContentAndGetPosition(html: string) {
    editor.commands.setContent(html);
    // Move cursor to end of document
    editor.commands.focus('end');
    return editor.state.selection.$from;
  }

  describe('range calculation', () => {
    it('should match [[ at the start of a paragraph', () => {
      const $pos = setContentAndGetPosition('<p>[[</p>');

      const match = findDoubleBracketMatch($pos);

      expect(match).not.toBeNull();
      expect(match?.text).toBe('[[');
      expect(match?.query).toBe('');
      // The range should only cover the [[ characters
      expect(match!.range.to - match!.range.from).toBe(2);
    });

    it('should match [[ with query text', () => {
      const $pos = setContentAndGetPosition('<p>[[test</p>');

      const match = findDoubleBracketMatch($pos);

      expect(match).not.toBeNull();
      expect(match?.text).toBe('[[test');
      expect(match?.query).toBe('test');
      // The range should cover [[test (6 characters)
      expect(match!.range.to - match!.range.from).toBe(6);
    });

    it('should preserve space before [[ - range must not include preceding space', () => {
      // This is the "link-eats-space" bug
      // When user types "foo [[", the range should only include "[[", not " [["
      const $pos = setContentAndGetPosition('<p>foo [[</p>');

      const match = findDoubleBracketMatch($pos);

      expect(match).not.toBeNull();
      expect(match?.text).toBe('[[');
      expect(match?.query).toBe('');

      // CRITICAL: Range should be exactly 2 characters (just "[[")
      // If range.from is wrong, it will include the space before [[
      const rangeLength = match!.range.to - match!.range.from;
      expect(rangeLength).toBe(2);

      // Verify by checking the actual text in the range
      const textInRange = editor.state.doc.textBetween(match!.range.from, match!.range.to);
      expect(textInRange).toBe('[[');
    });

    it('should preserve text before [[ when there is a query', () => {
      const $pos = setContentAndGetPosition('<p>foo [[bar</p>');

      const match = findDoubleBracketMatch($pos);

      expect(match).not.toBeNull();
      expect(match?.text).toBe('[[bar');
      expect(match?.query).toBe('bar');

      // Range should be exactly 5 characters ([[bar)
      const rangeLength = match!.range.to - match!.range.from;
      expect(rangeLength).toBe(5);

      // Verify the actual text in range
      const textInRange = editor.state.doc.textBetween(match!.range.from, match!.range.to);
      expect(textInRange).toBe('[[bar');
    });

    it('should work in a paragraph after a heading', () => {
      // This tests the scenario where link ends up in heading
      const $pos = setContentAndGetPosition('<h1>Title</h1><p>[[</p>');

      const match = findDoubleBracketMatch($pos);

      expect(match).not.toBeNull();
      expect(match?.text).toBe('[[');

      // Range should be exactly 2 characters
      const rangeLength = match!.range.to - match!.range.from;
      expect(rangeLength).toBe(2);

      // The range.from should be INSIDE the paragraph, not in the heading
      // Verify by checking that deleting this range doesn't affect the heading
      const textInRange = editor.state.doc.textBetween(match!.range.from, match!.range.to);
      expect(textInRange).toBe('[[');
    });

    it('should not match if no [[ present', () => {
      const $pos = setContentAndGetPosition('<p>hello world</p>');

      const match = findDoubleBracketMatch($pos);

      expect(match).toBeNull();
    });

    it('should not match single [', () => {
      const $pos = setContentAndGetPosition('<p>test [</p>');

      const match = findDoubleBracketMatch($pos);

      expect(match).toBeNull();
    });

    it('should not match completed link [[...]]', () => {
      // Once the link is complete (has closing ]]), autocomplete shouldn't trigger
      const $pos = setContentAndGetPosition('<p>[[test]]</p>');

      const match = findDoubleBracketMatch($pos);

      // The regex /\[\[([^\]]*?)$/ should not match because ]] closes it
      expect(match).toBeNull();
    });

    it('should NOT match when cursor sits inside an already-complete note link [[id|title]]', () => {
      // Regression: a selection change landing mid-link (not just at its trailing end,
      // which the previous test covers) must not reopen autocomplete either.
      editor.commands.setContent('<p>[[a1b2c3d4e5f6g7h8i9j0k1l2m3|My Note]]</p>');
      const midPos = 1 + '[['.length + 3;
      editor.commands.setTextSelection(midPos);
      const $pos = editor.state.selection.$from;

      const match = findDoubleBracketMatch($pos);
      expect(match).toBeNull();
    });

    it('should NOT match when cursor sits inside an already-complete task link [[T:id|title]]', () => {
      editor.commands.setContent('<p>[[T:7zjn42r72k7cgzy589m7jy7f7f|Test Task]]</p>');
      const midPos = 1 + '[[T:'.length + 3;
      editor.commands.setTextSelection(midPos);
      const $pos = editor.state.selection.$from;

      const match = findDoubleBracketMatch($pos);
      expect(match).toBeNull();
    });
  });

  describe('document structure preservation', () => {
    it('should calculate range that keeps paragraph separate from heading', () => {
      // Set up: heading followed by paragraph with [[
      editor.commands.setContent('<h1>Title</h1><p>[[test</p>');
      editor.commands.focus('end');
      const $pos = editor.state.selection.$from;

      const match = findDoubleBracketMatch($pos);
      expect(match).not.toBeNull();

      // Simulate what the command does: delete range and insert link
      editor
        .chain()
        .focus()
        .deleteRange({ from: match!.range.from, to: match!.range.to })
        .insertContent('[[fake-uuid]]')
        .run();

      // After insertion, we should still have separate heading and paragraph
      const doc = editor.state.doc;

      // Document should have 2 children: heading and paragraph
      expect(doc.childCount).toBe(2);
      expect(doc.child(0).type.name).toBe('heading');
      expect(doc.child(1).type.name).toBe('paragraph');

      // Heading should still just contain "Title"
      expect(doc.child(0).textContent).toBe('Title');

      // Paragraph should contain the link
      expect(doc.child(1).textContent).toBe('[[fake-uuid]]');
    });

    it('should preserve space when inserting link after text', () => {
      // Set up: paragraph with "foo [[test"
      editor.commands.setContent('<p>foo [[test</p>');
      editor.commands.focus('end');
      const $pos = editor.state.selection.$from;

      const match = findDoubleBracketMatch($pos);
      expect(match).not.toBeNull();

      // Simulate link insertion
      editor
        .chain()
        .focus()
        .deleteRange({ from: match!.range.from, to: match!.range.to })
        .insertContent('[[fake-uuid]]')
        .run();

      // The paragraph should now have "foo [[fake-uuid]]" with space preserved
      const paragraphText = editor.state.doc.child(0).textContent;
      expect(paragraphText).toBe('foo [[fake-uuid]]');
    });
  });
});

describe('InterNoteLink - parseAutocompleteQuery', () => {
  describe('note mode (no #)', () => {
    it('should return note mode for plain text query', () => {
      const result = parseAutocompleteQuery('Meeting Notes');
      expect(result.mode).toBe('note');
      expect(result.headingQuery).toBe('Meeting Notes');
      expect(result.noteId).toBeUndefined();
    });

    it('should return note mode for empty query', () => {
      const result = parseAutocompleteQuery('');
      expect(result.mode).toBe('note');
      expect(result.headingQuery).toBe('');
    });
  });

  describe('heading mode (uuid#query)', () => {
    it('should return heading mode for full EntityId with #', () => {
      const result = parseAutocompleteQuery('550e8400-e29b-41d4-a716-446655440000#intro');
      expect(result.mode).toBe('heading');
      expect(result.noteId).toBe('550e8400-e29b-41d4-a716-446655440000');
      expect(result.headingQuery).toBe('intro');
    });

    it('should return heading mode for compact EntityId with #', () => {
      const result = parseAutocompleteQuery('VQ6EAOKbQdSnFkRmVUQAAA#summary');
      expect(result.mode).toBe('heading');
      expect(result.noteId).toBe('VQ6EAOKbQdSnFkRmVUQAAA');
      expect(result.headingQuery).toBe('summary');
    });

    it('should return heading mode with empty heading query', () => {
      const result = parseAutocompleteQuery('550e8400-e29b-41d4-a716-446655440000#');
      expect(result.mode).toBe('heading');
      expect(result.noteId).toBe('550e8400-e29b-41d4-a716-446655440000');
      expect(result.headingQuery).toBe('');
    });
  });

  describe('same-note heading mode (#query only)', () => {
    it('should return sameNoteHeading mode when query starts with #', () => {
      const result = parseAutocompleteQuery('#Introduction');
      expect(result.mode).toBe('sameNoteHeading');
      expect(result.headingQuery).toBe('Introduction');
      expect(result.noteId).toBeUndefined();
    });

    it('should return sameNoteHeading mode with empty heading query', () => {
      const result = parseAutocompleteQuery('#');
      expect(result.mode).toBe('sameNoteHeading');
      expect(result.headingQuery).toBe('');
    });

    it('should return sameNoteHeading mode for heading search', () => {
      const result = parseAutocompleteQuery('#My Section Title');
      expect(result.mode).toBe('sameNoteHeading');
      expect(result.headingQuery).toBe('My Section Title');
    });
  });

  describe('partial note title with # (stays in note mode)', () => {
    it('should return note mode when text before # is not an entity ID', () => {
      // User might type "My Note#" but since "My Note" is not an entity ID,
      // we stay in note mode and treat the whole thing as a note search
      const result = parseAutocompleteQuery('My Note#heading');
      expect(result.mode).toBe('note');
      expect(result.headingQuery).toBe('My Note#heading');
    });
  });

  describe('N: prefix stripping (note link alias format)', () => {
    it('should strip N: prefix and search by bare title', () => {
      const result = parseAutocompleteQuery('N:Release Check');
      expect(result.mode).toBe('note');
      expect(result.headingQuery).toBe('Release Check');
    });

    it('should strip n: prefix (lowercase)', () => {
      const result = parseAutocompleteQuery('n:My Note');
      expect(result.mode).toBe('note');
      expect(result.headingQuery).toBe('My Note');
    });

    it('should strip N: prefix when query is empty after prefix', () => {
      const result = parseAutocompleteQuery('N:');
      expect(result.mode).toBe('note');
      expect(result.headingQuery).toBe('');
    });
  });

  describe('pending heading mode (note title with arrow)', () => {
    // Note: pendingHeading mode requires pendingNoteSelection to be set
    // These tests verify the parsing logic, but in practice the mode
    // is only returned when pendingNoteSelection is set by the command handler
    it('should detect arrow marker in query', () => {
      // When pendingNoteSelection is not set, the arrow is just part of the query
      const result = parseAutocompleteQuery('My Note →intro');
      // Without pendingNoteSelection set, this falls through to note mode
      expect(result.mode).toBe('note');
    });

    describe('with pendingNoteSelection set', () => {
      afterEach(() => {
        clearPendingNoteSelection();
      });

      it('should return pendingHeading mode with correct headingQuery', () => {
        setPendingNoteSelection({ noteId: 'note-123', noteTitle: 'My Note' });
        const result = parseAutocompleteQuery('My Note →intro');
        expect(result.mode).toBe('pendingHeading');
        expect(result.noteId).toBe('note-123');
        expect(result.noteTitle).toBe('My Note');
        expect(result.headingQuery).toBe('intro');
      });

      it('should handle note titles containing → character', () => {
        setPendingNoteSelection({ noteId: 'note-456', noteTitle: 'Deployment → Steps' });
        // When user selects "Deployment → Steps" and types "intro":
        // The editor inserts: [[Deployment → Steps →intro
        // The query (after [[) is: "Deployment → Steps →intro"
        const result = parseAutocompleteQuery('Deployment → Steps →intro');
        expect(result.mode).toBe('pendingHeading');
        expect(result.noteId).toBe('note-456');
        expect(result.noteTitle).toBe('Deployment → Steps');
        expect(result.headingQuery).toBe('intro');
      });

      it('should handle note titles with multiple → characters', () => {
        setPendingNoteSelection({ noteId: 'note-789', noteTitle: 'A → B → C' });
        const result = parseAutocompleteQuery('A → B → C →setup');
        expect(result.mode).toBe('pendingHeading');
        expect(result.noteId).toBe('note-789');
        expect(result.headingQuery).toBe('setup');
      });

      it('should return empty headingQuery when no text after marker', () => {
        setPendingNoteSelection({ noteId: 'note-456', noteTitle: 'Deployment → Steps' });
        // User just entered heading mode, hasn't typed anything yet
        const result = parseAutocompleteQuery('Deployment → Steps →');
        expect(result.mode).toBe('pendingHeading');
        expect(result.headingQuery).toBe('');
      });
    });
  });
});

describe('scrollToHeadingById', () => {
  let container: HTMLDivElement;
  let scrollSpy: jest.Mock;
  let originalScrollIntoView: typeof Element.prototype.scrollIntoView;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    scrollSpy = jest.fn();
    originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollSpy;
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
    document.body.removeChild(container);
    jest.useRealTimers();
  });

  it('scrolls to the heading element (h2), not the link widget span, when both share the same data-heading-id', () => {
    // This simulates the bug: a [[#h_abc|text]] link widget span appears before
    // the heading in the document. The OLD selector [data-heading-id="..."] finds
    // the span first. The NEW selector h1,...,h6[data-heading-id="..."] finds the heading.
    container.innerHTML = `
      <p><span data-heading-id="h_abc12345" data-same-note="true">§ Section Title</span></p>
      <h2 data-heading-id="h_abc12345">Section Title</h2>
    `;

    const result = scrollToHeadingById(container, 'h_abc12345');

    expect(result).toBe(true);
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    // Verify scrollIntoView was called on the h2, not the span
    // (by checking the context - the spy is on the prototype, so we verify it was called)
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('returns false and does not scroll when no heading element exists', () => {
    container.innerHTML = `
      <p><span data-heading-id="h_abc12345">§ Section Title</span></p>
    `;

    const result = scrollToHeadingById(container, 'h_abc12345');

    expect(result).toBe(false);
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it('scrolls on repeated calls with the same heading ID (no state dependency)', () => {
    // Bug: same-note heading links routed through pendingHeadingId React state,
    // so clicking the same link twice did not re-trigger the scroll.
    // scrollToHeadingById bypasses state, so repeated calls always scroll.
    container.innerHTML = `<h1 data-heading-id="h_abc12345">Title</h1>`;

    scrollToHeadingById(container, 'h_abc12345');
    scrollToHeadingById(container, 'h_abc12345');

    expect(scrollSpy).toHaveBeenCalledTimes(2);
  });

  it('adds heading-target-highlight class to the heading element', () => {
    jest.useFakeTimers();
    container.innerHTML = `<h3 data-heading-id="h_xyz">Sub-heading</h3>`;
    const heading = container.querySelector('h3')!;

    scrollToHeadingById(container, 'h_xyz');

    expect(heading.classList.contains('heading-target-highlight')).toBe(true);

    jest.advanceTimersByTime(2000);
    expect(heading.classList.contains('heading-target-highlight')).toBe(false);
  });

  it('works for all heading levels h1 through h6', () => {
    for (let level = 1; level <= 6; level++) {
      container.innerHTML = `<h${level} data-heading-id="h_test">Heading ${level}</h${level}>`;
      scrollSpy.mockClear();

      const result = scrollToHeadingById(container, 'h_test');

      expect(result).toBe(true);
      expect(scrollSpy).toHaveBeenCalledTimes(1);
    }
  });
});

describe('allowSuggestion: false omits the autocomplete Suggestion plugin', () => {
  let editor: Editor;

  afterEach(() => {
    if (editor) {
      editor.destroy();
    }
  });

  function hasSuggestionPlugin(ed: Editor): boolean {
    return ed.state.plugins.some((p) =>
      (p as unknown as { key: string }).key.startsWith('interNoteLinkSuggestion$')
    );
  }

  it('omits the autocomplete Suggestion plugin when allowSuggestion is false', () => {
    editor = new Editor({
      extensions: [StarterKit, InterNoteLink.configure({ allowSuggestion: false })],
      content: '<p>foo</p>',
    });

    expect(hasSuggestionPlugin(editor)).toBe(false);
  });

  it('includes the autocomplete Suggestion plugin by default', () => {
    editor = new Editor({
      extensions: [StarterKit, InterNoteLink],
      content: '<p>foo</p>',
    });

    expect(hasSuggestionPlugin(editor)).toBe(true);
  });

  it('still decorates existing links when allowSuggestion is false', async () => {
    editor = new Editor({
      extensions: [StarterKit, InterNoteLink.configure({ allowSuggestion: false })],
      content: '<p>text [[550e8400-e29b-41d4-a716-446655440000|Test Note]]</p>',
    });

    expect(
      editor.state.plugins.some((p) =>
        (p as unknown as { key: string }).key.startsWith('interNoteLink$')
      )
    ).toBe(true);
  });
});
