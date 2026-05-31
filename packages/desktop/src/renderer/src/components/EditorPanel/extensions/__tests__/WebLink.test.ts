/**
 * WebLink Extension Tests
 *
 * Tests for link boundary behavior - typing before/after links
 * should not extend the link mark.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import type { Mark } from '@tiptap/pm/model';
import { WebLink } from '../WebLink';
import { webLinkChipPluginKey } from '../WebLinkChipPlugin';

describe('WebLink Extension', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit.configure({ undoRedo: false, link: false }), WebLink],
      content: '<p>Hello <a href="https://example.com">link text</a> world</p>',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  it('should register the link extension', () => {
    const markTypes = editor.extensionManager.extensions.filter(
      (ext) => ext.type === 'mark' && ext.name === 'link'
    );
    expect(markTypes.length).toBe(1);
  });

  describe('link mark schema', () => {
    it('should have inclusive set to false', () => {
      // The inclusive property controls whether typing at mark boundaries extends the mark
      // It should be false so that typing next to a link doesn't make the new text part of the link
      const linkMarkType = editor.schema.marks['link'];
      expect(linkMarkType).toBeDefined();
      expect(linkMarkType?.spec.inclusive).toBe(false);
    });
  });

  describe('link boundary behavior', () => {
    it('should not extend link when typing after it using transactions', () => {
      // Content: "Hello [link text] world"
      // Position 17 is right after "link text" (at the space before "world")

      // Set cursor at the end of the link (position 17)
      editor.commands.setTextSelection(17);

      // Simulate typing by creating a transaction that inserts text
      // This uses the stored marks which are affected by the inclusive property
      const { state } = editor;
      const { tr } = state;

      // Insert text at cursor position - this should respect storedMarks
      tr.insertText('X', 17);
      editor.view.dispatch(tr);

      // Check if the inserted 'X' has the link mark
      // Position 17 now contains 'X'
      const marks = editor.state.doc.resolve(17).marks();
      const linkMark = marks.find((m) => m.type.name === 'link');

      expect(linkMark).toBeUndefined();
    });

    it('should not extend link when typing before it using transactions', () => {
      // Position 7 is right before "link text"

      // Set cursor at the start of the link
      editor.commands.setTextSelection(7);

      const { state } = editor;
      const { tr } = state;

      // Insert text at cursor position
      tr.insertText('X', 7);
      editor.view.dispatch(tr);

      // Check if the inserted 'X' has the link mark
      const marks = editor.state.doc.resolve(7).marks();
      const linkMark = marks.find((m) => m.type.name === 'link');

      expect(linkMark).toBeUndefined();
    });

    it('should preserve link mark on existing link text', () => {
      // The original "link text" should still have the link mark
      // Check position 10 which is in the middle of "link text"
      const marks = editor.state.doc.resolve(10).marks();
      const linkMark = marks.find((m) => m.type.name === 'link');

      expect(linkMark).toBeDefined();
      expect(linkMark?.attrs['href']).toBe('https://example.com');
    });
  });

  describe('autolink behavior', () => {
    it('should autolink pasted URLs', () => {
      // Create a fresh editor with no initial link
      editor.destroy();
      editor = new Editor({
        extensions: [StarterKit.configure({ undoRedo: false, link: false }), WebLink],
        content: '<p>Check this </p>',
      });

      // Position at end of text
      editor.commands.setTextSelection(12);

      // Use pasteContent to simulate paste, which triggers linkOnPaste
      // First, let's verify the extension is configured with linkOnPaste: true
      const linkExtension = editor.extensionManager.extensions.find((ext) => ext.name === 'link');
      expect(linkExtension?.options.linkOnPaste).toBe(true);
    });

    it('shouldAutoLink should reject bare domains without scheme', () => {
      const linkExtension = editor.extensionManager.extensions.find((ext) => ext.name === 'link');
      const shouldAutoLink = linkExtension?.options.shouldAutoLink as (url: string) => boolean;
      expect(shouldAutoLink).toBeDefined();
      expect(shouldAutoLink('notecove.io')).toBe(false);
      expect(shouldAutoLink('example.com')).toBe(false);
      expect(shouldAutoLink('www.example.com')).toBe(false);
    });

    it('shouldAutoLink should accept URLs with http or https scheme', () => {
      const linkExtension = editor.extensionManager.extensions.find((ext) => ext.name === 'link');
      const shouldAutoLink = linkExtension?.options.shouldAutoLink as (url: string) => boolean;
      expect(shouldAutoLink('https://notecove.io')).toBe(true);
      expect(shouldAutoLink('http://example.com')).toBe(true);
      expect(shouldAutoLink('https://www.example.com/path?q=1')).toBe(true);
    });

    it('shouldAutoLink should accept shortcuts:// URLs', () => {
      const linkExtension = editor.extensionManager.extensions.find((ext) => ext.name === 'link');
      const shouldAutoLink = linkExtension?.options.shouldAutoLink as (url: string) => boolean;
      expect(shouldAutoLink('shortcuts://run?name=MyShortcut')).toBe(true);
      expect(shouldAutoLink('shortcuts://')).toBe(true);
    });

    it('protocols should include shortcuts', () => {
      const linkExtension = editor.extensionManager.extensions.find((ext) => ext.name === 'link');
      expect(linkExtension?.options.protocols).toContain('shortcuts');
    });
  });

  describe('displayMode attribute', () => {
    it('should have displayMode attribute with default value of auto', () => {
      const linkMarkType = editor.schema.marks['link'];
      expect(linkMarkType?.spec.attrs).toBeDefined();
      expect(linkMarkType?.spec.attrs?.['displayMode']).toBeDefined();
      expect(linkMarkType?.spec.attrs?.['displayMode']?.default).toBe('auto');
    });

    it('should parse displayMode from HTML data-display-mode attribute', () => {
      editor.destroy();
      editor = new Editor({
        extensions: [StarterKit.configure({ undoRedo: false, link: false }), WebLink],
        content:
          '<p>Check <a href="https://example.com" data-display-mode="chip">this link</a></p>',
      });

      // Find the link mark
      const doc = editor.state.doc;
      let linkMark: Mark | undefined;

      doc.descendants((node) => {
        const mark = node.marks.find((m) => m.type.name === 'link');
        if (mark) {
          linkMark = mark;
          return false;
        }
        return true;
      });

      expect(linkMark).toBeDefined();
      expect(linkMark?.attrs['displayMode']).toBe('chip');
    });

    it('should parse displayMode unfurl from HTML', () => {
      editor.destroy();
      editor = new Editor({
        extensions: [StarterKit.configure({ undoRedo: false, link: false }), WebLink],
        content:
          '<p>Check <a href="https://example.com" data-display-mode="unfurl">this link</a></p>',
      });

      const doc = editor.state.doc;
      let linkMark: Mark | undefined;

      doc.descendants((node) => {
        const mark = node.marks.find((m) => m.type.name === 'link');
        if (mark) {
          linkMark = mark;
          return false;
        }
        return true;
      });

      expect(linkMark?.attrs['displayMode']).toBe('unfurl');
    });

    it('should parse displayMode link from HTML', () => {
      editor.destroy();
      editor = new Editor({
        extensions: [StarterKit.configure({ undoRedo: false, link: false }), WebLink],
        content:
          '<p>Check <a href="https://example.com" data-display-mode="link">this link</a></p>',
      });

      const doc = editor.state.doc;
      let linkMark: Mark | undefined;

      doc.descendants((node) => {
        const mark = node.marks.find((m) => m.type.name === 'link');
        if (mark) {
          linkMark = mark;
          return false;
        }
        return true;
      });

      expect(linkMark?.attrs['displayMode']).toBe('link');
    });

    it('should default to auto when no displayMode attribute present', () => {
      // The original editor already has a link without data-display-mode
      const doc = editor.state.doc;
      let linkMark: Mark | undefined;

      doc.descendants((node) => {
        const mark = node.marks.find((m) => m.type.name === 'link');
        if (mark) {
          linkMark = mark;
          return false;
        }
        return true;
      });

      expect(linkMark?.attrs['displayMode']).toBe('auto');
    });

    it('should render displayMode chip to HTML with data-display-mode', () => {
      editor.destroy();
      editor = new Editor({
        extensions: [StarterKit.configure({ undoRedo: false, link: false }), WebLink],
        content: '<p>Test</p>',
      });

      // Insert text and apply link with displayMode
      editor.commands.insertContent('link text');
      editor.commands.setTextSelection({ from: 1, to: 10 });
      editor.commands.setMark('link', { href: 'https://example.com', displayMode: 'chip' });

      const html = editor.getHTML();
      expect(html).toContain('data-display-mode="chip"');
    });

    it('should NOT render data-display-mode for auto mode', () => {
      // The original editor has auto mode (no displayMode attribute)
      const html = editor.getHTML();
      expect(html).not.toContain('data-display-mode');
    });
  });

  describe('toolbar link creation with selected text', () => {
    let selectionEditor: Editor;

    beforeEach(() => {
      selectionEditor = new Editor({
        extensions: [StarterKit.configure({ undoRedo: false, link: false }), WebLink],
        content: '<p>Hello world this is a test</p>',
      });
    });

    afterEach(() => {
      selectionEditor.destroy();
    });

    it('should create a link with displayMode link (not chip/unfurl) when applied to selected text', () => {
      // Simulate the toolbar "link" button flow: select text, then apply link.
      // The default global preference is 'unfurl', so using setLink({ href }) would
      // cause the bake-in plugin to convert displayMode 'auto' → 'unfurl', hiding the
      // selected text behind an unfurl card. The fix is to use setMark with an explicit
      // displayMode: 'link' so the bake-in plugin leaves it alone.
      selectionEditor.commands.setTextSelection({ from: 7, to: 12 });

      // This is what the toolbar handler does after the fix:
      selectionEditor
        .chain()
        .focus()
        .setMark('link', { href: 'https://example.com', displayMode: 'link' })
        .run();

      let linkMark: Mark | undefined;
      selectionEditor.state.doc.descendants((node) => {
        const mark = node.marks.find((m) => m.type.name === 'link');
        if (mark) {
          linkMark = mark;
          return false;
        }
        return true;
      });

      expect(linkMark).toBeDefined();
      expect(linkMark?.attrs['href']).toBe('https://example.com');
      expect(linkMark?.attrs['displayMode']).toBe('link');
    });

    it('should bake auto displayMode to unfurl when setLink is used (demonstrating the bug)', () => {
      // This test documents the OLD broken behavior:
      // setLink({ href }) creates displayMode 'auto', and the bake-in plugin converts
      // it to 'unfurl' (the default global preference in tests), which hides the
      // selected text. This is why the toolbar must use setMark with displayMode: 'link'.
      selectionEditor.commands.setTextSelection({ from: 7, to: 12 });
      selectionEditor.commands.setLink({ href: 'https://example.com' });

      let linkMark: Mark | undefined;
      selectionEditor.state.doc.descendants((node) => {
        const mark = node.marks.find((m) => m.type.name === 'link');
        if (mark) {
          linkMark = mark;
          return false;
        }
        return true;
      });

      // The bake-in plugin converts 'auto' → 'unfurl' (the default preference)
      expect(linkMark?.attrs['displayMode']).toBe('unfurl');
    });
  });
});

describe('WebLink chip arrow key navigation', () => {
  let editor: Editor;

  // Content: "before link after" where "link" is a chip
  // "before " = 7 chars → paragraph positions 1–7 (text node at pos=1, nodeEnd=8)
  // "link"    = 4 chars → paragraph positions 8–11 (link text: pos=8, nodeEnd=12)
  // " after"  = 6 chars → paragraph positions 12–17 (text node at pos=12, nodeEnd=18)
  const BEFORE_CHIP = 8; // cursor position just before the chip
  const AFTER_CHIP = 12; // cursor position just after the chip
  const INSIDE_CHIP = 10; // cursor position inside the hidden chip text

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit.configure({ undoRedo: false, link: false }), WebLink],
      content:
        '<p>before <a href="https://example.com" data-display-mode="chip">link</a> after</p>',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  function pressKey(key: string) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    editor.view.someProp('handleKeyDown', (f) => f(editor.view, event));
  }

  function pressArrow(key: 'ArrowLeft' | 'ArrowRight') {
    pressKey(key);
  }

  function pressKeyAndReturnHandled(key: string): boolean | undefined {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    return editor.view.someProp('handleKeyDown', (f) => f(editor.view, event)) as
      | boolean
      | undefined;
  }

  it('chip plugin should have decorations for chip link', () => {
    const decoSet = webLinkChipPluginKey.getState(editor.state);
    expect(decoSet).not.toBeNull();
    expect(decoSet).not.toBeUndefined();
    // All decorations in the full doc range (for diagnosis)
    const allDecos = decoSet!.find(0, 50);
    // Should find at least the web-link-hidden inline decoration
    const hiddenDecos = decoSet!.find(0, 50, (spec) => spec.class === 'web-link-hidden');
    expect({
      totalDecoCount: allDecos.length,
      hiddenDecoCount: hiddenDecos.length,
      hiddenFrom: hiddenDecos[0]?.from,
      hiddenTo: hiddenDecos[0]?.to,
    }).toEqual({
      totalDecoCount: 2, // inline + widget
      hiddenDecoCount: 1,
      hiddenFrom: BEFORE_CHIP,
      hiddenTo: AFTER_CHIP,
    });
  });

  it('ArrowRight from before chip jumps cursor to after chip', () => {
    editor.commands.setTextSelection(BEFORE_CHIP);
    pressArrow('ArrowRight');
    expect(editor.state.selection.from).toBe(AFTER_CHIP);
  });

  it('ArrowLeft from after chip jumps cursor to before chip', () => {
    editor.commands.setTextSelection(AFTER_CHIP);
    pressArrow('ArrowLeft');
    expect(editor.state.selection.from).toBe(BEFORE_CHIP);
  });

  it('ArrowLeft from inside chip jumps cursor to before chip', () => {
    editor.commands.setTextSelection(INSIDE_CHIP);
    pressArrow('ArrowLeft');
    expect(editor.state.selection.from).toBe(BEFORE_CHIP);
  });

  it('ArrowRight from inside chip jumps cursor to after chip', () => {
    editor.commands.setTextSelection(INSIDE_CHIP);
    pressArrow('ArrowRight');
    expect(editor.state.selection.from).toBe(AFTER_CHIP);
  });

  it('ArrowLeft before chip does not intercept', () => {
    editor.commands.setTextSelection(BEFORE_CHIP);
    pressArrow('ArrowLeft');
    // Should NOT jump — cursor stays before chip (handler returns false)
    expect(editor.state.selection.from).toBe(BEFORE_CHIP);
  });

  it('ArrowRight after chip does not intercept', () => {
    editor.commands.setTextSelection(AFTER_CHIP);
    pressArrow('ArrowRight');
    // Should NOT jump — cursor stays after chip (handler returns false)
    expect(editor.state.selection.from).toBe(AFTER_CHIP);
  });

  // --- Backspace / cursor-guard tests (these fail before the pos < deco.to fix) ---

  it('ArrowRight at AFTER_CHIP is not intercepted by chip handler', () => {
    editor.commands.setTextSelection(AFTER_CHIP);
    // The handler should return false (not consume the event) at AFTER_CHIP
    const handled = pressKeyAndReturnHandled('ArrowRight');
    expect(handled).toBeFalsy();
  });

  it('cursor guard does not eject cursor at AFTER_CHIP when arriving from a later position', () => {
    // Simulate: user was somewhere after the chip, then clicked just after the chip.
    // oldPos > chipRange.from triggers the ejection bug.
    editor.commands.setTextSelection(15); // position in " after" text
    editor.commands.setTextSelection(AFTER_CHIP);
    // Without the fix, cursor guard sees pos===deco.to as "inside chip" and
    // ejects the cursor backwards to BEFORE_CHIP (8).
    expect(editor.state.selection.from).toBe(AFTER_CHIP);
  });

  it('Backspace from AFTER_CHIP selects the chip range', () => {
    // Arrive at AFTER_CHIP from a later position (triggers the ejection without fix)
    editor.commands.setTextSelection(15);
    editor.commands.setTextSelection(AFTER_CHIP);
    // First Backspace should select the chip
    pressKey('Backspace');
    expect(editor.state.selection.from).toBe(BEFORE_CHIP);
    expect(editor.state.selection.to).toBe(AFTER_CHIP);
  });
});
