/**
 * @jest-environment jsdom
 *
 * Tests for iOS web-link extension autolink behavior.
 * Verifies that bare domains (e.g. "notecove.io") are NOT auto-linked,
 * while URLs with explicit scheme (e.g. "https://notecove.io") ARE auto-linked.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { iOSWebLink } from '../web-link.js';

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

/** Check if any text node in the doc has a link mark */
function hasLinkMark(editor: Editor): boolean {
  let found = false;
  editor.state.doc.descendants((node) => {
    if (node.isText && node.marks.some((m) => m.type.name === 'link')) {
      found = true;
    }
    return !found;
  });
  return found;
}

/** Get the href of the first link mark found, or null */
function getFirstLinkHref(editor: Editor): string | null {
  let href: string | null = null;
  editor.state.doc.descendants((node) => {
    if (href) return false;
    if (node.isText) {
      const linkMark = node.marks.find((m) => m.type.name === 'link');
      if (linkMark) {
        href = linkMark.attrs['href'] as string;
      }
    }
    return true;
  });
  return href;
}

describe('iOSWebLink autolink behavior', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit.configure({ undoRedo: false, link: false }), iOSWebLink],
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  describe('shouldAutoLink option', () => {
    it('should reject bare domains without scheme', () => {
      const linkExtension = editor.extensionManager.extensions.find((ext) => ext.name === 'link');
      const shouldAutoLink = linkExtension?.options.shouldAutoLink as (url: string) => boolean;
      expect(shouldAutoLink).toBeDefined();
      expect(shouldAutoLink('notecove.io')).toBe(false);
      expect(shouldAutoLink('example.com')).toBe(false);
      expect(shouldAutoLink('www.example.com')).toBe(false);
      expect(shouldAutoLink('hello.world')).toBe(false);
    });

    it('should accept URLs with http or https scheme', () => {
      const linkExtension = editor.extensionManager.extensions.find((ext) => ext.name === 'link');
      const shouldAutoLink = linkExtension?.options.shouldAutoLink as (url: string) => boolean;
      expect(shouldAutoLink('https://notecove.io')).toBe(true);
      expect(shouldAutoLink('http://example.com')).toBe(true);
      expect(shouldAutoLink('https://www.example.com/path?q=1')).toBe(true);
    });
  });

  describe('typing autolink', () => {
    it('should NOT auto-link bare domain typed followed by space', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'notecove.io ');
      expect(hasLinkMark(editor)).toBe(false);
    });

    it('should NOT auto-link bare domain with common TLD', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'example.com ');
      expect(hasLinkMark(editor)).toBe(false);
    });

    it('should auto-link URL with https:// scheme typed followed by space', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'https://notecove.io ');
      expect(hasLinkMark(editor)).toBe(true);
      expect(getFirstLinkHref(editor)).toBe('https://notecove.io');
    });

    it('should auto-link URL with http:// scheme typed followed by space', () => {
      editor.commands.setContent('<p></p>');
      editor.commands.focus('end');
      typeString(editor, 'http://example.com ');
      expect(hasLinkMark(editor)).toBe(true);
      expect(getFirstLinkHref(editor)).toBe('http://example.com');
    });
  });

  describe('duplicate Link extension prevention', () => {
    it('should only have one link extension registered', () => {
      const linkExtensions = editor.extensionManager.extensions.filter(
        (ext) => ext.name === 'link'
      );
      expect(linkExtensions.length).toBe(1);
    });
  });

  describe('paste handler', () => {
    it('should have corrected paste handler (iOSHandlePasteLink) not TipTap default', () => {
      const plugins = editor.state.plugins;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pluginKeys = plugins.map((p: any) => String(p.key));
      expect(pluginKeys.some((k: string) => k.startsWith('iOSHandlePasteLink$'))).toBe(true);
      expect(pluginKeys.some((k: string) => k.startsWith('handlePasteLink$'))).toBe(false);
    });
  });
});

describe('regression: StarterKit without link:false causes duplicate Link extension', () => {
  it('bare domain gets auto-linked when StarterKit link is not disabled', () => {
    // This test documents the bug: StarterKit's default Link extension
    // has shouldAutoLink: t => !!t, which accepts bare domains.
    // When loaded alongside iOSWebLink, the duplicate autolink plugin
    // creates links for bare domains.
    const buggyEditor = new Editor({
      extensions: [StarterKit.configure({ undoRedo: false }), iOSWebLink],
    });

    buggyEditor.commands.setContent('<p></p>');
    buggyEditor.commands.focus('end');
    typeString(buggyEditor, 'notecove.io ');

    // With two Link extensions, bare domain IS linked (the bug)
    expect(hasLinkMark(buggyEditor)).toBe(true);

    buggyEditor.destroy();
  });
});
