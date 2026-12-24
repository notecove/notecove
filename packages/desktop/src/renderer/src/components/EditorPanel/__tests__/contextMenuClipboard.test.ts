/**
 * Tests for serializeRangeForClipboard — the context-menu copy/cut payload builder.
 *
 * It expands the range to include collapsed-heading content, clears the
 * `collapsed` attribute (so pasted content is visible), and joins blocks in the
 * plain-text form with blank lines.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { CollapsibleHeading } from '../extensions/CollapsibleHeading';
import { CollapseDecorations } from '../extensions/CollapseDecorations';
import { serializeRangeForClipboard } from '../contextMenuClipboard';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';

function makeEditor(html: string): Editor {
  return new Editor({
    extensions: [StarterKit.configure({ heading: false }), CollapsibleHeading, CollapseDecorations],
    content: html,
  });
}

function firstHeading(doc: ProseMirrorNode): { node: ProseMirrorNode; pos: number } {
  let result: { node: ProseMirrorNode; pos: number } | null = null;
  doc.forEach((node, offset) => {
    if (!result && node.type.name === 'heading') {
      result = { node, pos: offset };
    }
  });
  return result!;
}

describe('serializeRangeForClipboard', () => {
  it('expands a collapsed heading selection and clears collapsed in the HTML', () => {
    const editor = makeEditor(
      '<h1 data-collapsed="true">Collapsed</h1><p>Hidden body</p><h1>Next</h1><p>Visible</p>'
    );
    const h = firstHeading(editor.state.doc);
    const from = h.pos + 1;
    const to = h.pos + h.node.nodeSize - 1;

    const result = serializeRangeForClipboard(editor, from, to);

    expect(result.to).toBeGreaterThan(to);
    expect(result.html).toContain('Hidden body');
    expect(result.html).not.toContain('data-collapsed');
    expect(result.html).not.toContain('Next');
    expect(result.plainText).toContain('Collapsed');
    expect(result.plainText).toContain('Hidden body');
    expect(result.plainText).not.toContain('Visible');
    editor.destroy();
  });

  it('joins multiple blocks in plain text with blank lines', () => {
    const editor = makeEditor(
      '<h1 data-collapsed="true">Heading</h1><p>Para one</p><p>Para two</p>'
    );
    const h = firstHeading(editor.state.doc);
    const from = h.pos + 1;
    const to = h.pos + h.node.nodeSize - 1;

    const result = serializeRangeForClipboard(editor, from, to);

    expect(result.plainText).toBe('Heading\n\nPara one\n\nPara two');
    editor.destroy();
  });

  it('leaves a normal selection unchanged', () => {
    const editor = makeEditor('<p>Hello World</p>');
    // Select "World"
    const result = serializeRangeForClipboard(editor, 7, 12);

    expect(result.to).toBe(12);
    expect(result.plainText).toBe('World');
    editor.destroy();
  });
});
