/**
 * Tests for collapsedHeadingRange helpers.
 *
 * These helpers expand a copy/cut range so that the content hidden under a
 * collapsed heading is included, and clear the `collapsed` attribute on copied
 * heading nodes so pasted content is visible.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { CollapsibleHeading } from '../CollapsibleHeading';
import {
  expandRangeForCollapsedHeadings,
  getCollapsedHeadingSubtreeEnd,
  uncollapseHeadingsInSlice,
} from '../collapsedHeadingRange';

function makeEditor(html: string): Editor {
  return new Editor({
    extensions: [StarterKit.configure({ heading: false }), CollapsibleHeading],
    content: html,
  });
}

interface FoundHeading {
  node: ProseMirrorNode;
  pos: number;
}

/** Collect top-level heading nodes with their positions. */
function headings(doc: ProseMirrorNode): FoundHeading[] {
  const out: FoundHeading[] = [];
  doc.forEach((node, offset) => {
    if (node.type.name === 'heading') {
      out.push({ node, pos: offset });
    }
  });
  return out;
}

/** Full-text selection range over a heading's text (triple-click style). */
function headingTextRange(h: FoundHeading): { from: number; to: number } {
  return { from: h.pos + 1, to: h.pos + h.node.nodeSize - 1 };
}

/** Plain text of a doc range, blocks joined by newline. */
function rangeText(doc: ProseMirrorNode, from: number, to: number): string {
  return doc.textBetween(from, to, '\n', '\n');
}

describe('collapsedHeadingRange', () => {
  describe('expandRangeForCollapsedHeadings', () => {
    it('leaves the range unchanged when there is no collapsed heading', () => {
      const editor = makeEditor('<h1>Title</h1><p>Body</p>');
      const doc = editor.state.doc;
      const h = headings(doc)[0]!;
      const { from, to } = headingTextRange(h);

      const result = expandRangeForCollapsedHeadings(doc, from, to);

      expect(result).toEqual({ from, to });
      editor.destroy();
    });

    it('leaves the range unchanged for an expanded (non-collapsed) heading', () => {
      const editor = makeEditor('<h1>Title</h1><p>Body</p><h1>Next</h1>');
      const doc = editor.state.doc;
      const h = headings(doc)[0]!;
      const { from, to } = headingTextRange(h);

      const result = expandRangeForCollapsedHeadings(doc, from, to);

      expect(result).toEqual({ from, to });
      editor.destroy();
    });

    it('expands to include hidden content under a collapsed heading, stopping at the next same-level heading', () => {
      const editor = makeEditor(
        '<h1 data-collapsed="true">Collapsed</h1><p>Hidden body</p><h1>Next</h1><p>Visible body</p>'
      );
      const doc = editor.state.doc;
      const h = headings(doc)[0]!;
      const { from, to } = headingTextRange(h);

      const result = expandRangeForCollapsedHeadings(doc, from, to);

      expect(result.from).toBe(from);
      expect(result.to).toBeGreaterThan(to);
      const text = rangeText(doc, result.from, result.to);
      expect(text).toContain('Collapsed');
      expect(text).toContain('Hidden body');
      expect(text).not.toContain('Next');
      expect(text).not.toContain('Visible body');
      editor.destroy();
    });

    it('does NOT expand when only the beginning of the collapsed heading is selected', () => {
      const editor = makeEditor(
        '<h1 data-collapsed="true">Collapsed heading text</h1><p>Hidden body</p>'
      );
      const doc = editor.state.doc;
      const h = headings(doc)[0]!;
      // Select just the first few characters of the heading text.
      const from = h.pos + 1;
      const to = h.pos + 4;

      const result = expandRangeForCollapsedHeadings(doc, from, to);

      expect(result).toEqual({ from, to });
      editor.destroy();
    });

    it('expands when the end of the heading is selected even if the start is not', () => {
      const editor = makeEditor(
        '<h1 data-collapsed="true">Collapsed heading text</h1><p>Hidden body</p>'
      );
      const doc = editor.state.doc;
      const h = headings(doc)[0]!;
      // Select from the middle of the heading text to its end.
      const from = h.pos + 5;
      const to = h.pos + h.node.nodeSize - 1;

      const result = expandRangeForCollapsedHeadings(doc, from, to);

      expect(result.to).toBeGreaterThan(to);
      expect(rangeText(doc, result.from, result.to)).toContain('Hidden body');
      editor.destroy();
    });

    it('covers nested deeper headings when an outer collapsed heading is selected', () => {
      const editor = makeEditor(
        '<h1 data-collapsed="true">Outer</h1><p>Para A</p><h2>Inner</h2><p>Para B</p><h1>Next</h1><p>After</p>'
      );
      const doc = editor.state.doc;
      const h = headings(doc)[0]!; // the collapsed h1
      const { from, to } = headingTextRange(h);

      const result = expandRangeForCollapsedHeadings(doc, from, to);

      const text = rangeText(doc, result.from, result.to);
      expect(text).toContain('Para A');
      expect(text).toContain('Inner');
      expect(text).toContain('Para B');
      expect(text).not.toContain('Next');
      expect(text).not.toContain('After');
      editor.destroy();
    });

    it('only expands the selected sibling among multiple collapsed headings', () => {
      const editor = makeEditor(
        '<h2 data-collapsed="true">A</h2><p>body a</p><h2 data-collapsed="true">B</h2><p>body b</p>'
      );
      const doc = editor.state.doc;
      const first = headings(doc)[0]!; // collapsed "A"
      const { from, to } = headingTextRange(first);

      const result = expandRangeForCollapsedHeadings(doc, from, to);

      const text = rangeText(doc, result.from, result.to);
      expect(text).toContain('body a');
      expect(text).not.toContain('body b');
      expect(text).not.toContain('B');
      editor.destroy();
    });

    it('expands to the end of the document when the collapsed heading has no following heading', () => {
      const editor = makeEditor(
        '<h1 data-collapsed="true">Collapsed</h1><p>Body one</p><p>Body two</p>'
      );
      const doc = editor.state.doc;
      const h = headings(doc)[0]!;
      const { from, to } = headingTextRange(h);

      const result = expandRangeForCollapsedHeadings(doc, from, to);

      expect(result.to).toBe(doc.content.size);
      const text = rangeText(doc, result.from, result.to);
      expect(text).toContain('Body one');
      expect(text).toContain('Body two');
      editor.destroy();
    });
  });

  describe('getCollapsedHeadingSubtreeEnd', () => {
    it('returns the position of the next same-or-higher level heading', () => {
      const editor = makeEditor(
        '<h1 data-collapsed="true">Collapsed</h1><p>Hidden</p><h2>Deeper</h2><p>Still hidden</p><h1>Next</h1>'
      );
      const doc = editor.state.doc;
      const collapsed = headings(doc)[0]!;
      const next = headings(doc).find((h) => h.node.attrs['level'] === 1 && h.pos > collapsed.pos)!;

      const end = getCollapsedHeadingSubtreeEnd(
        doc,
        collapsed.pos,
        collapsed.node.attrs['level'] as number
      );

      expect(end).toBe(next.pos);
      editor.destroy();
    });

    it('returns the document end when there is no following heading of equal/higher level', () => {
      const editor = makeEditor('<h2 data-collapsed="true">Collapsed</h2><p>Hidden</p>');
      const doc = editor.state.doc;
      const collapsed = headings(doc)[0]!;

      const end = getCollapsedHeadingSubtreeEnd(
        doc,
        collapsed.pos,
        collapsed.node.attrs['level'] as number
      );

      expect(end).toBe(doc.content.size);
      editor.destroy();
    });
  });

  describe('uncollapseHeadingsInSlice', () => {
    it('clears the collapsed attribute on heading nodes in a slice', () => {
      const editor = makeEditor(
        '<h1 data-collapsed="true">Collapsed</h1><p>Body</p><h2 data-collapsed="true">Sub</h2><p>More</p>'
      );
      const doc = editor.state.doc;
      const slice = doc.slice(0, doc.content.size);

      const result = uncollapseHeadingsInSlice(slice);

      let headingCount = 0;
      result.content.descendants((node) => {
        if (node.type.name === 'heading') {
          headingCount++;
          expect(node.attrs['collapsed']).toBe(false);
        }
        return true;
      });
      expect(headingCount).toBe(2);
      editor.destroy();
    });

    it('returns an equivalent slice when there are no collapsed headings', () => {
      const editor = makeEditor('<h1>Title</h1><p>Body</p>');
      const doc = editor.state.doc;
      const slice = doc.slice(0, doc.content.size);

      const result = uncollapseHeadingsInSlice(slice);

      expect(result.content.size).toBe(slice.content.size);
      editor.destroy();
    });
  });
});
