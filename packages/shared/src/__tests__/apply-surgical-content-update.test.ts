/**
 * Tests for applySurgicalContentUpdate:
 * - Unchanged top-level blocks keep their original Y.XmlElement identity
 * - Changed blocks get new Y.XmlElement nodes
 * - Unchanged list items within a modified list keep their identity
 * - Y.RelativePosition anchors on unchanged content survive
 * - Edge cases: empty-to-content, content-to-empty, full replacement
 */

import * as Y from 'yjs';
import { markdownToProsemirror } from '../markdown/markdown-to-prosemirror.js';
import { prosemirrorJsonToYXmlFragment } from '../markdown/prosemirror-to-yjs.js';
import { applySurgicalContentUpdate } from '../diff/apply-surgical-diff.js';

/** Collect the top-level Y.XmlElement children of a fragment into an array. */
function getTopLevelNodes(fragment: Y.XmlFragment): Y.XmlElement[] {
  const nodes: Y.XmlElement[] = [];
  for (let i = 0; i < fragment.length; i++) {
    const child = fragment.get(i);
    if (child instanceof Y.XmlElement) nodes.push(child);
  }
  return nodes;
}

/** Get the listItem children of a list Y.XmlElement. */
function getListItems(list: Y.XmlElement): Y.XmlElement[] {
  const items: Y.XmlElement[] = [];
  for (let i = 0; i < list.length; i++) {
    const child = list.get(i);
    if (child instanceof Y.XmlElement) items.push(child);
  }
  return items;
}

/** Get the first Y.XmlText child of a Y.XmlElement (e.g. a paragraph). */
function getFirstXmlText(el: Y.XmlElement): Y.XmlText | null {
  for (let i = 0; i < el.length; i++) {
    const child = el.get(i);
    if (child instanceof Y.XmlText) return child;
  }
  return null;
}

describe('applySurgicalContentUpdate — top-level blocks', () => {
  it('leaves unchanged paragraphs as the same Y.XmlElement', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Para A\n\nPara B\n\nPara C\n'), fragment);

    const [paraA, , paraC] = getTopLevelNodes(fragment);

    // New content changes only Para B
    const newDoc = markdownToProsemirror('Para A\n\nPara B modified\n\nPara C\n');
    applySurgicalContentUpdate(fragment, newDoc.content ?? []);

    const [newA, , newC] = getTopLevelNodes(fragment);
    expect(newA).toBe(paraA);
    expect(newC).toBe(paraC);
  });

  it('replaces the changed paragraph with a new Y.XmlElement', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Para A\n\nPara B\n\nPara C\n'), fragment);

    const [, paraB] = getTopLevelNodes(fragment);

    const newDoc = markdownToProsemirror('Para A\n\nPara B modified\n\nPara C\n');
    applySurgicalContentUpdate(fragment, newDoc.content ?? []);

    const [, newB] = getTopLevelNodes(fragment);
    expect(newB).not.toBe(paraB);
  });

  it('handles inserting a new paragraph', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Para A\n\nPara B\n'), fragment);

    const [paraA, paraB] = getTopLevelNodes(fragment);

    const newDoc = markdownToProsemirror('Para A\n\nPara inserted\n\nPara B\n');
    applySurgicalContentUpdate(fragment, newDoc.content ?? []);

    const nodes = getTopLevelNodes(fragment);
    expect(nodes).toHaveLength(3);
    expect(nodes[0]).toBe(paraA);
    expect(nodes[2]).toBe(paraB);
  });

  it('handles deleting a paragraph', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Para A\n\nPara B\n\nPara C\n'), fragment);

    const [paraA, , paraC] = getTopLevelNodes(fragment);

    const newDoc = markdownToProsemirror('Para A\n\nPara C\n');
    applySurgicalContentUpdate(fragment, newDoc.content ?? []);

    const nodes = getTopLevelNodes(fragment);
    expect(nodes).toHaveLength(2);
    expect(nodes[0]).toBe(paraA);
    expect(nodes[1]).toBe(paraC);
  });

  it('handles empty fragment to content', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    // Start with no content

    const newDoc = markdownToProsemirror('Para A\n\nPara B\n');
    applySurgicalContentUpdate(fragment, newDoc.content ?? []);

    const nodes = getTopLevelNodes(fragment);
    expect(nodes).toHaveLength(2);
  });

  it('handles content to empty (clears all blocks)', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Para A\n\nPara B\n'), fragment);

    applySurgicalContentUpdate(fragment, []);

    expect(fragment.length).toBe(0);
  });

  it('handles full replacement where all blocks change', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Old A\n\nOld B\n'), fragment);

    const [oldA, oldB] = getTopLevelNodes(fragment);

    const newDoc = markdownToProsemirror('New X\n\nNew Y\n');
    applySurgicalContentUpdate(fragment, newDoc.content ?? []);

    const [newX, newY] = getTopLevelNodes(fragment);
    expect(newX).not.toBe(oldA);
    expect(newY).not.toBe(oldB);
    expect(getTopLevelNodes(fragment)).toHaveLength(2);
  });
});

describe('applySurgicalContentUpdate — list items', () => {
  it('leaves unchanged list items as the same Y.XmlElement', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(
      markdownToProsemirror('- Item A\n- Item B\n- Item C\n'),
      fragment
    );

    const [list] = getTopLevelNodes(fragment);
    const [itemA, , itemC] = getListItems(list);

    const newDoc = markdownToProsemirror('- Item A\n- Item B modified\n- Item C\n');
    applySurgicalContentUpdate(fragment, newDoc.content ?? []);

    const [newList] = getTopLevelNodes(fragment);
    const [newA, , newC] = getListItems(newList);
    expect(newA).toBe(itemA);
    expect(newC).toBe(itemC);
  });

  it('replaces the changed list item with a new Y.XmlElement', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(
      markdownToProsemirror('- Item A\n- Item B\n- Item C\n'),
      fragment
    );

    const [list] = getTopLevelNodes(fragment);
    const [, itemB] = getListItems(list);

    const newDoc = markdownToProsemirror('- Item A\n- Item B modified\n- Item C\n');
    applySurgicalContentUpdate(fragment, newDoc.content ?? []);

    const [newList] = getTopLevelNodes(fragment);
    const [, newB] = getListItems(newList);
    expect(newB).not.toBe(itemB);
  });
});

describe('applySurgicalContentUpdate — Y.RelativePosition anchor survival', () => {
  it('anchor on unchanged paragraph resolves after update modifying a different paragraph', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Para A\n\nPara B\n\nPara C\n'), fragment);

    // Anchor in Para A (unchanged)
    const [paraA] = getTopLevelNodes(fragment);
    const xmlText = getFirstXmlText(paraA);
    expect(xmlText).not.toBeNull();
    const anchor = Y.createRelativePositionFromTypeIndex(xmlText!, 3);

    // Update only Para B
    const newDoc = markdownToProsemirror('Para A\n\nPara B modified\n\nPara C\n');
    applySurgicalContentUpdate(fragment, newDoc.content ?? []);

    const resolved = Y.createAbsolutePositionFromRelativePosition(anchor, doc);
    expect(resolved).not.toBeNull();
    expect(resolved!.index).toBe(3);
    expect(resolved!.type).toBe(xmlText);
  });

  it('anchor on unchanged list item resolves after update modifying a different item', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(
      markdownToProsemirror('- Item A\n- Item B\n- Item C\n'),
      fragment
    );

    const [list] = getTopLevelNodes(fragment);
    const [itemA] = getListItems(list);

    // Get paragraph inside listItem, then its XmlText
    let paraEl: Y.XmlElement | null = null;
    for (let i = 0; i < itemA.length; i++) {
      const child = itemA.get(i);
      if (child instanceof Y.XmlElement) {
        paraEl = child;
        break;
      }
    }
    expect(paraEl).not.toBeNull();
    const xmlText = getFirstXmlText(paraEl!);
    expect(xmlText).not.toBeNull();
    const anchor = Y.createRelativePositionFromTypeIndex(xmlText!, 2);

    // Update only Item B
    const newDoc = markdownToProsemirror('- Item A\n- Item B modified\n- Item C\n');
    applySurgicalContentUpdate(fragment, newDoc.content ?? []);

    const resolved = Y.createAbsolutePositionFromRelativePosition(anchor, doc);
    expect(resolved).not.toBeNull();
    expect(resolved!.index).toBe(2);
    expect(resolved!.type).toBe(xmlText);
  });
});

describe('applySurgicalContentUpdate — error handling', () => {
  it('throws when fragment is not part of a Y.Doc', () => {
    const fragment = new Y.XmlFragment();
    // fragment is not attached to a Y.Doc
    expect(() => applySurgicalContentUpdate(fragment, [])).toThrow(
      'Y.XmlFragment must be part of a Y.Doc'
    );
  });
});
