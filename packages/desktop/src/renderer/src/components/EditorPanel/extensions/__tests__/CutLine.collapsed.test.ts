/**
 * Tests for CutLine's collapsed-heading handling.
 *
 * `cutCollapsedHeading` cuts the whole subtree (heading + hidden content) to the
 * clipboard and removes it from the document when:
 *  - the cursor sits on a collapsed heading with no selection, or
 *  - a non-empty selection includes a collapsed heading's end.
 * Otherwise it returns false so normal cut behavior applies.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { CutLine } from '../CutLine';
import { CollapsibleHeading } from '../CollapsibleHeading';
import { CollapseDecorations } from '../CollapseDecorations';
import { waitForCondition } from '../../../../__tests__/test-utils';

// Capture clipboard.write payloads.
let lastWrite: { html: string; plainText: string } | null = null;

async function readBlobAsText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(blob);
  });
}

class MockClipboardItem {
  items: Record<string, Blob>;
  constructor(items: Record<string, Blob>) {
    this.items = items;
  }
  async getType(type: string): Promise<Blob> {
    const blob = this.items[type];
    if (!blob) throw new Error(`no blob ${type}`);
    return blob;
  }
}
// @ts-expect-error mock
global.ClipboardItem = MockClipboardItem;

const mockWrite = jest.fn().mockImplementation(async (items: MockClipboardItem[]) => {
  const item = items[0];
  if (item) {
    lastWrite = {
      html: await readBlobAsText(await item.getType('text/html')),
      plainText: await readBlobAsText(await item.getType('text/plain')),
    };
  }
});

Object.defineProperty(navigator, 'clipboard', {
  value: { write: mockWrite, writeText: jest.fn().mockResolvedValue(undefined) },
  writable: true,
});

function firstHeading(doc: ProseMirrorNode): { node: ProseMirrorNode; pos: number } {
  let result: { node: ProseMirrorNode; pos: number } | null = null;
  doc.forEach((node, offset) => {
    if (!result && node.type.name === 'heading') {
      result = { node, pos: offset };
    }
  });
  return result!;
}

describe('CutLine collapsed-heading cut', () => {
  let editor: Editor;

  beforeEach(() => {
    jest.clearAllMocks();
    lastWrite = null;
    editor = new Editor({
      extensions: [
        StarterKit.configure({ heading: false }),
        CollapsibleHeading,
        CollapseDecorations,
        CutLine,
      ],
      content: '',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  it('cuts the whole subtree when cursor is on a collapsed heading (no selection)', async () => {
    editor.commands.setContent(
      '<h1 data-collapsed="true">Collapsed</h1><p>Hidden body</p><h1>Next</h1><p>Visible</p>'
    );
    const h = firstHeading(editor.state.doc);
    // Cursor inside the collapsed heading text, no selection.
    editor.commands.setTextSelection(h.pos + 2);

    const result = editor.commands.cutCollapsedHeading();
    expect(result).toBe(true);

    await waitForCondition(() => lastWrite !== null);
    expect(lastWrite?.html).toContain('Hidden body');
    expect(lastWrite?.html).not.toContain('data-collapsed');
    expect(lastWrite?.plainText).toContain('Collapsed');
    expect(lastWrite?.plainText).toContain('Hidden body');

    const text = editor.getText();
    expect(text).not.toContain('Collapsed');
    expect(text).not.toContain('Hidden body');
    expect(text).toContain('Next');
    expect(text).toContain('Visible');
  });

  it('cuts hidden content for a non-empty selection that includes a collapsed heading end', async () => {
    editor.commands.setContent(
      '<h1 data-collapsed="true">Collapsed</h1><p>Hidden body</p><h1>Next</h1>'
    );
    const h = firstHeading(editor.state.doc);
    // Select the full heading text (triple-click style).
    editor.commands.setTextSelection({ from: h.pos + 1, to: h.pos + h.node.nodeSize - 1 });

    const result = editor.commands.cutCollapsedHeading();
    expect(result).toBe(true);

    const text = editor.getText();
    expect(text).not.toContain('Hidden body');
    expect(text).toContain('Next');
  });

  it('returns false for a normal line cursor (no collapsed heading)', () => {
    editor.commands.setContent('<p>First</p><p>Second</p>');
    editor.commands.setTextSelection(3);
    expect(editor.commands.cutCollapsedHeading()).toBe(false);
  });

  it('returns false when cursor is on an expanded (non-collapsed) heading', () => {
    editor.commands.setContent('<h1>Heading</h1><p>Body</p>');
    const h = firstHeading(editor.state.doc);
    editor.commands.setTextSelection(h.pos + 2);
    expect(editor.commands.cutCollapsedHeading()).toBe(false);
  });

  it('returns false for a non-empty selection not touching a collapsed heading end', () => {
    editor.commands.setContent('<p>Hello World</p>');
    editor.commands.setTextSelection({ from: 7, to: 12 });
    expect(editor.commands.cutCollapsedHeading()).toBe(false);
  });
});
