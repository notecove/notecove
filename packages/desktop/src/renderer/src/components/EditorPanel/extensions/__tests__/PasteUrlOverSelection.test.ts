/**
 * Tests for paste-URL-over-selection behavior.
 *
 * When text is selected and a URL is pasted, the selected text should become
 * a link (text preserved, URL as href, displayMode: 'link') instead of being
 * replaced by a chip or unfurl.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import type { Mark } from '@tiptap/pm/model';
import { WebLink } from '../WebLink';
import {
  isUrl,
  applyLinkToSelection,
  applyLinkToSelectionFromView,
} from '../../utils/pasteUrlOverSelection';

describe('pasteUrlOverSelection', () => {
  describe('isUrl', () => {
    it('should return true for http URLs', () => {
      expect(isUrl('http://example.com')).toBe(true);
    });

    it('should return true for https URLs', () => {
      expect(isUrl('https://example.com')).toBe(true);
    });

    it('should return true for URLs with trailing whitespace', () => {
      expect(isUrl('https://example.com\n')).toBe(true);
      expect(isUrl('https://example.com  ')).toBe(true);
      expect(isUrl('https://example.com\r\n')).toBe(true);
    });

    it('should return false for non-URL text', () => {
      expect(isUrl('hello world')).toBe(false);
      expect(isUrl('not a url')).toBe(false);
      expect(isUrl('')).toBe(false);
    });

    it('should return false for text with URL embedded in other text', () => {
      expect(isUrl('check out https://example.com please')).toBe(false);
    });

    it('should return false for ftp URLs', () => {
      expect(isUrl('ftp://example.com')).toBe(false);
    });
  });

  describe('applyLinkToSelection (Editor-level)', () => {
    let editor: Editor;

    beforeEach(() => {
      editor = new Editor({
        extensions: [StarterKit.configure({ undoRedo: false, link: false }), WebLink],
        content: '<p>Hello world this is a test</p>',
      });
    });

    afterEach(() => {
      editor.destroy();
    });

    it('should apply link mark to selected text with displayMode link', () => {
      editor.commands.setTextSelection({ from: 7, to: 12 });

      const result = applyLinkToSelection(editor, 'https://example.com');
      expect(result).toBe(true);

      const doc = editor.state.doc;
      expect(doc.textContent).toBe('Hello world this is a test');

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
      expect(linkMark?.attrs['href']).toBe('https://example.com');
      expect(linkMark?.attrs['displayMode']).toBe('link');
    });

    it('should return false when selection is empty (collapsed cursor)', () => {
      editor.commands.setTextSelection(7);

      const result = applyLinkToSelection(editor, 'https://example.com');
      expect(result).toBe(false);

      let linkMark: Mark | undefined;
      editor.state.doc.descendants((node) => {
        const mark = node.marks.find((m) => m.type.name === 'link');
        if (mark) {
          linkMark = mark;
          return false;
        }
        return true;
      });

      expect(linkMark).toBeUndefined();
    });

    it('should return false when URL is not valid', () => {
      editor.commands.setTextSelection({ from: 7, to: 12 });

      const result = applyLinkToSelection(editor, 'not a url');
      expect(result).toBe(false);
    });

    it('should handle URLs with trailing whitespace', () => {
      editor.commands.setTextSelection({ from: 7, to: 12 });

      const result = applyLinkToSelection(editor, 'https://example.com\n');
      expect(result).toBe(true);

      let linkMark: Mark | undefined;
      editor.state.doc.descendants((node) => {
        const mark = node.marks.find((m) => m.type.name === 'link');
        if (mark) {
          linkMark = mark;
          return false;
        }
        return true;
      });

      expect(linkMark?.attrs['href']).toBe('https://example.com');
    });

    it('should not modify text content when applying link', () => {
      editor.commands.setTextSelection({ from: 7, to: 12 });

      applyLinkToSelection(editor, 'https://example.com');

      expect(editor.state.doc.textContent).toBe('Hello world this is a test');
    });
  });

  describe('applyLinkToSelectionFromView (ProseMirror-level)', () => {
    let editor: Editor;

    beforeEach(() => {
      editor = new Editor({
        extensions: [StarterKit.configure({ undoRedo: false, link: false }), WebLink],
        content: '<p>Hello world this is a test</p>',
      });
    });

    afterEach(() => {
      editor.destroy();
    });

    it('should apply link mark to selected text with displayMode link', () => {
      editor.commands.setTextSelection({ from: 7, to: 12 });

      const result = applyLinkToSelectionFromView(editor.view, 'https://example.com');
      expect(result).toBe(true);

      const doc = editor.state.doc;
      expect(doc.textContent).toBe('Hello world this is a test');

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
      expect(linkMark?.attrs['href']).toBe('https://example.com');
      expect(linkMark?.attrs['displayMode']).toBe('link');
    });

    it('should return false when selection is empty', () => {
      editor.commands.setTextSelection(7);

      const result = applyLinkToSelectionFromView(editor.view, 'https://example.com');
      expect(result).toBe(false);
    });

    it('should return false when URL is not valid', () => {
      editor.commands.setTextSelection({ from: 7, to: 12 });

      const result = applyLinkToSelectionFromView(editor.view, 'not a url');
      expect(result).toBe(false);
    });

    it('should handle URLs with trailing whitespace', () => {
      editor.commands.setTextSelection({ from: 7, to: 12 });

      const result = applyLinkToSelectionFromView(editor.view, 'https://example.com\n');
      expect(result).toBe(true);

      let linkMark: Mark | undefined;
      editor.state.doc.descendants((node) => {
        const mark = node.marks.find((m) => m.type.name === 'link');
        if (mark) {
          linkMark = mark;
          return false;
        }
        return true;
      });

      expect(linkMark?.attrs['href']).toBe('https://example.com');
    });

    it('should preserve all text content', () => {
      editor.commands.setTextSelection({ from: 7, to: 12 });

      applyLinkToSelectionFromView(editor.view, 'https://example.com');

      expect(editor.state.doc.textContent).toBe('Hello world this is a test');
    });
  });
});
