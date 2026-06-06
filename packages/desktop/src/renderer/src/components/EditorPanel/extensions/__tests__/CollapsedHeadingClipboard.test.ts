/**
 * Tests for the CollapsedHeadingClipboard extension.
 *
 * It contributes a `transformCopied` prop that, on copy (Cmd+C) — and idempotently
 * during cut — expands the copied slice to include the hidden content of any
 * collapsed heading whose end is selected, and clears the `collapsed` attribute so
 * pasted content is visible.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import { EditorView } from '@tiptap/pm/view';
import { CollapsibleHeading } from '../CollapsibleHeading';
import { CollapseDecorations } from '../CollapseDecorations';
import { CollapsedHeadingClipboard } from '../CollapsedHeadingClipboard';

function makeEditor(html: string): Editor {
  return new Editor({
    extensions: [
      StarterKit.configure({ heading: false }),
      CollapsibleHeading,
      CollapseDecorations,
      CollapsedHeadingClipboard,
    ],
    content: html,
  });
}

interface FoundHeading {
  node: ProseMirrorNode;
  pos: number;
}

function headings(doc: ProseMirrorNode): FoundHeading[] {
  const out: FoundHeading[] = [];
  doc.forEach((node, offset) => {
    if (node.type.name === 'heading') {
      out.push({ node, pos: offset });
    }
  });
  return out;
}

function sliceText(slice: Slice): string {
  return slice.content.textBetween(0, slice.content.size, '\n', '\n');
}

function getTransformCopied(
  editor: Editor
): ((slice: Slice, view: EditorView) => Slice) | undefined {
  return editor.view.someProp('transformCopied') as
    | ((slice: Slice, view: EditorView) => Slice)
    | undefined;
}

describe('CollapsedHeadingClipboard', () => {
  it('registers a transformCopied prop', () => {
    const editor = makeEditor('<p>hello</p>');
    expect(typeof getTransformCopied(editor)).toBe('function');
    editor.destroy();
  });

  it('expands the copied slice to include hidden content and clears collapsed', () => {
    const editor = makeEditor(
      '<h1 data-collapsed="true">Collapsed</h1><p>Hidden body</p><h1>Next</h1><p>Visible</p>'
    );
    const h = headings(editor.state.doc)[0]!;
    const from = h.pos + 1;
    const to = h.pos + h.node.nodeSize - 1;
    editor.commands.setTextSelection({ from, to });

    const transformCopied = getTransformCopied(editor)!;
    const inputSlice = editor.state.doc.slice(from, to);
    const result = transformCopied(inputSlice, editor.view);

    const text = sliceText(result);
    expect(text).toContain('Collapsed');
    expect(text).toContain('Hidden body');
    expect(text).not.toContain('Next');
    expect(text).not.toContain('Visible');

    let sawHeading = false;
    result.content.descendants((node) => {
      if (node.type.name === 'heading') {
        sawHeading = true;
        expect(node.attrs['collapsed']).toBe(false);
      }
      return true;
    });
    expect(sawHeading).toBe(true);
    editor.destroy();
  });

  it('does not change content for a non-collapsed selection', () => {
    const editor = makeEditor('<h1>Title</h1><p>Body</p>');
    const h = headings(editor.state.doc)[0]!;
    const from = h.pos + 1;
    const to = h.pos + h.node.nodeSize - 1;
    editor.commands.setTextSelection({ from, to });

    const transformCopied = getTransformCopied(editor)!;
    const inputSlice = editor.state.doc.slice(from, to);
    const result = transformCopied(inputSlice, editor.view);

    expect(sliceText(result)).toBe('Title');
    editor.destroy();
  });
});
