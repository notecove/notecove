/**
 * Tests for clipboardTextSerializer, built against real ProseMirror docs/slices
 * constructed via the actual production schema (no mocked editor).
 *
 * Slices are built with `doc.slice(from, to, true)` -- the `includeParents=true`
 * form used by the real clipboard-copy path (`Selection.content()` in
 * prosemirror-state always passes `includeParents=true`). This matters because
 * `slice.openStart`/`openEnd` reflect the ABSOLUTE depth of the cut boundary from
 * the doc root, not depth relative to the copied node: a fully-selected single
 * item nested in a bulletList/orderedList gives openStart=1/openEnd=1 (the
 * wrapper consumes one level), not 0/0. See CLAU-y6q for the empirical trace.
 */

import { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { BulletList, OrderedList } from '@tiptap/extension-list';
import { TriStateTaskItem } from '../extensions/TriStateTaskItem';
import { NotecoveListItem } from '../extensions/NotecoveListItem';
import { clipboardTextSerializer } from '../clipboardTextSerializer';

jest.mock('../../../contexts/CheckboxSettingsContext', () => ({
  getCheckboxAutoReorder: jest.fn(() => true),
  getCheckboxNopeEnabled: jest.fn(() => true),
}));

function makeEditor(html: string): Editor {
  return new Editor({
    extensions: [
      StarterKit.configure({ bulletList: false, orderedList: false, listItem: false }),
      BulletList.extend({ content: '(listItem | taskItem)+' }),
      OrderedList.extend({ content: '(listItem | taskItem)+' }),
      NotecoveListItem,
      TriStateTaskItem.configure({ nested: true }),
    ],
    content: html,
  });
}

function findNodes(doc: PMNode, typeName: string): { node: PMNode; pos: number }[] {
  const matches: { node: PMNode; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === typeName) matches.push({ node, pos });
  });
  return matches;
}

function findNode(doc: PMNode, typeName: string, occurrence = 0): { node: PMNode; pos: number } {
  const match = findNodes(doc, typeName)[occurrence];
  if (!match) throw new Error(`No ${typeName} node found (occurrence ${occurrence})`);
  return match;
}

function findWrapper(doc: PMNode): { node: PMNode; pos: number } {
  const bullet = findNodes(doc, 'bulletList');
  if (bullet.length > 0) return bullet[0]!;
  const ordered = findNodes(doc, 'orderedList');
  if (ordered.length > 0) return ordered[0]!;
  throw new Error('No list wrapper found');
}

describe('clipboardTextSerializer', () => {
  describe.each([
    {
      label: 'taskItem (bulletList)',
      singleHtml: `<ul><li data-type="taskItem" data-checked="unchecked">Hello world</li></ul>`,
      multiHtml: `<ul>
        <li data-type="taskItem" data-checked="unchecked">First item</li>
        <li data-type="taskItem" data-checked="unchecked">Second item</li>
        <li data-type="taskItem" data-checked="unchecked">Third item</li>
      </ul>`,
      itemType: 'taskItem',
      markerFor: (text: string) => `[ ] ${text}`,
      markerAt: (_index: number, text: string) => `[ ] ${text}`,
      bareFor: (text: string) => text,
    },
    {
      label: 'listItem (bulletList)',
      singleHtml: `<ul><li>Hello world</li></ul>`,
      multiHtml: `<ul><li>First item</li><li>Second item</li><li>Third item</li></ul>`,
      itemType: 'listItem',
      markerFor: (text: string) => `- ${text}`,
      markerAt: (_index: number, text: string) => `- ${text}`,
      bareFor: (text: string) => text,
    },
    {
      label: 'listItem (orderedList)',
      singleHtml: `<ol><li>Hello world</li></ol>`,
      multiHtml: `<ol><li>First item</li><li>Second item</li><li>Third item</li></ol>`,
      itemType: 'listItem',
      markerFor: (text: string) => `1. ${text}`,
      markerAt: (index: number, text: string) => `${index}. ${text}`,
      bareFor: (text: string) => text,
    },
  ])('$label', ({ singleHtml, multiHtml, itemType, markerFor, markerAt, bareFor }) => {
    it('keeps the marker when the single item is fully selected', () => {
      const editor = makeEditor(singleHtml);
      const doc = editor.state.doc;
      const { pos, node } = findNode(doc, itemType);
      const slice = doc.slice(pos, pos + node.nodeSize, true);

      expect(slice.openStart).toBeLessThanOrEqual(1);
      expect(slice.openEnd).toBeLessThanOrEqual(1);

      expect(clipboardTextSerializer(slice)).toBe(markerFor('Hello world'));
      editor.destroy();
    });

    it('drops the marker for a mid-text partial selection', () => {
      const editor = makeEditor(singleHtml);
      const doc = editor.state.doc;
      const { pos } = findNode(doc, itemType);
      const textStart = pos + 2; // inside the paragraph, before the text node
      const from = textStart + 1; // after 'H'
      const to = textStart + 4; // selects 'ell'
      const slice = doc.slice(from, to, true);

      expect(clipboardTextSerializer(slice)).toBe(bareFor('ell'));
      editor.destroy();
    });

    it('drops the marker for a selection from the item start but not reaching its end', () => {
      const editor = makeEditor(singleHtml);
      const doc = editor.state.doc;
      const { pos } = findNode(doc, itemType);
      const from = pos; // item's own start boundary
      const to = pos + 2 + 5; // "Hello" (partway into the text)
      const slice = doc.slice(from, to, true);

      expect(clipboardTextSerializer(slice)).toBe(bareFor('Hello'));
      editor.destroy();
    });

    it('drops the marker for a selection reaching the item end but not starting at its start', () => {
      const editor = makeEditor(singleHtml);
      const doc = editor.state.doc;
      const { pos, node } = findNode(doc, itemType);
      const from = pos + 2 + 6; // after "Hello "
      const to = pos + node.nodeSize; // item's own end boundary
      const slice = doc.slice(from, to, true);

      expect(clipboardTextSerializer(slice)).toBe(bareFor('world'));
      editor.destroy();
    });

    it('keeps every marker when multiple whole items are selected together', () => {
      const editor = makeEditor(multiHtml);
      const doc = editor.state.doc;
      const { pos, node } = findWrapper(doc);
      const slice = doc.slice(pos, pos + node.nodeSize, true);

      expect(slice.openStart).toBe(0);
      expect(slice.openEnd).toBe(0);

      const expected = [
        markerAt(1, 'First item'),
        markerAt(2, 'Second item'),
        markerAt(3, 'Third item'),
      ].join('\n');
      expect(clipboardTextSerializer(slice)).toBe(expected);
      editor.destroy();
    });

    it('keeps every marker, including the boundary items, when the first and last items are only partially selected', () => {
      const editor = makeEditor(multiHtml);
      const doc = editor.state.doc;
      const { pos: firstPos } = findNode(doc, itemType, 0);
      const { pos: lastPos } = findNode(doc, itemType, 2);

      // "First item" (10 chars): drop the first 3 chars -> "st item"
      const from = firstPos + 2 + 3;
      // "Third item" (10 chars): drop the last 2 chars -> "Third it"
      const to = lastPos + 2 + 8;
      const slice = doc.slice(from, to, true);

      // Every line in a multi-item copy keeps its marker, even the partially-selected
      // boundary items -- per the user's explicit clarification that marker-dropping
      // only applies to single-line/single-item copies.
      const expected = [
        markerAt(1, 'st item'),
        markerAt(2, 'Second item'),
        markerAt(3, 'Third it'),
      ].join('\n');
      expect(clipboardTextSerializer(slice)).toBe(expected);
      editor.destroy();
    });
  });

  it('drops the marker via the processListItems wrapper path for a single partially-selected child', () => {
    const editor = makeEditor(
      `<ul><li data-type="taskItem" data-checked="unchecked">Hello world</li></ul>`
    );
    const doc = editor.state.doc;
    const { pos: wrapperPos } = findWrapper(doc);
    const { pos: itemPos } = findNode(doc, 'taskItem');
    const textStart = itemPos + 2;

    // Selection starts inside the wrapper (not at the item's own start) and ends
    // inside the wrapper (not at the item's own end), so slice.content's top node
    // is the bulletList itself (wrapperPos as `from`), but the one child item is
    // only partially included.
    const from = wrapperPos; // wrapper's own start boundary (aligns top node = bulletList)
    const to = textStart + 5; // partway into "Hello"
    const slice = doc.slice(from, to, true);

    expect(slice.content.firstChild?.type.name).toBe('bulletList');
    expect(slice.content.firstChild?.childCount).toBe(1);

    expect(clipboardTextSerializer(slice)).toBe('Hello');
    editor.destroy();
  });
});
