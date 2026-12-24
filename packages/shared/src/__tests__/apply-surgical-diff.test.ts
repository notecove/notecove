/**
 * Tests for applySurgicalDiff:
 * - Unchanged top-level blocks keep their original Y.XmlElement identity
 * - Changed blocks get new Y.XmlElement nodes
 * - Unchanged list items within a modified list keep their identity
 * - Y.RelativePosition anchors on unchanged content survive
 */

import * as Y from 'yjs';
import { markdownToProsemirror } from '../markdown/markdown-to-prosemirror.js';
import { prosemirrorJsonToYXmlFragment } from '../markdown/prosemirror-to-yjs.js';
import { applySurgicalDiff } from '../diff/apply-surgical-diff.js';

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

describe('applySurgicalDiff — top-level blocks', () => {
  it('leaves unchanged paragraphs as the same Y.XmlElement', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Para A\n\nPara B\n\nPara C\n'), fragment);

    const [paraA, paraB, paraC] = getTopLevelNodes(fragment);

    const diff =
      ['--- a/note', '+++ b/note', '@@ -2,3 +2,3 @@', ' ', '-Para B', '+Para B modified', ' '].join(
        '\n'
      ) + '\n';

    applySurgicalDiff(fragment, diff);

    const [newA, , newC] = getTopLevelNodes(fragment);
    expect(newA).toBe(paraA);
    expect(newC).toBe(paraC);
    // paraB should be replaced
    void paraB; // used for identity check below
  });

  it('replaces the changed paragraph with a new Y.XmlElement', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Para A\n\nPara B\n\nPara C\n'), fragment);

    const [, paraB] = getTopLevelNodes(fragment);

    const diff =
      ['--- a/note', '+++ b/note', '@@ -2,3 +2,3 @@', ' ', '-Para B', '+Para B modified', ' '].join(
        '\n'
      ) + '\n';

    applySurgicalDiff(fragment, diff);

    const [, newB] = getTopLevelNodes(fragment);
    expect(newB).not.toBe(paraB);
  });

  it('handles inserting a new paragraph', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Para A\n\nPara B\n'), fragment);

    const [paraA, paraB] = getTopLevelNodes(fragment);

    const diff =
      [
        '--- a/note',
        '+++ b/note',
        '@@ -1,2 +1,3 @@',
        ' Para A',
        ' ',
        '+Para inserted',
        '+',
        ' Para B',
      ].join('\n') + '\n';

    applySurgicalDiff(fragment, diff);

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

    const diff =
      [
        '--- a/note',
        '+++ b/note',
        '@@ -1,5 +1,3 @@',
        ' Para A',
        ' ',
        '-Para B',
        '-',
        ' Para C',
      ].join('\n') + '\n';

    applySurgicalDiff(fragment, diff);

    const nodes = getTopLevelNodes(fragment);
    expect(nodes).toHaveLength(2);
    expect(nodes[0]).toBe(paraA);
    expect(nodes[1]).toBe(paraC);
  });
});

describe('applySurgicalDiff — list items', () => {
  it('leaves unchanged list items as the same Y.XmlElement', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(
      markdownToProsemirror('- Item A\n- Item B\n- Item C\n'),
      fragment
    );

    const [list] = getTopLevelNodes(fragment);
    const [itemA, itemB, itemC] = getListItems(list);

    const diff =
      ['--- a/note', '+++ b/note', '@@ -2,1 +2,1 @@', '-- Item B', '+- Item B modified'].join(
        '\n'
      ) + '\n';

    applySurgicalDiff(fragment, diff);

    const [newList] = getTopLevelNodes(fragment);
    const [newA, , newC] = getListItems(newList);
    expect(newA).toBe(itemA);
    expect(newC).toBe(itemC);
    void itemB;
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

    const diff =
      ['--- a/note', '+++ b/note', '@@ -2,1 +2,1 @@', '-- Item B', '+- Item B modified'].join(
        '\n'
      ) + '\n';

    applySurgicalDiff(fragment, diff);

    const [newList] = getTopLevelNodes(fragment);
    const [, newB] = getListItems(newList);
    expect(newB).not.toBe(itemB);
  });
});

describe('applySurgicalDiff — Y.RelativePosition anchor survival', () => {
  it('anchor on unchanged paragraph resolves after diff modifying a different paragraph', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Para A\n\nPara B\n\nPara C\n'), fragment);

    // Create a relative position anchor in Para A (the unchanged node)
    const [paraA] = getTopLevelNodes(fragment);
    const xmlText = getFirstXmlText(paraA);
    expect(xmlText).not.toBeNull();
    const anchor = Y.createRelativePositionFromTypeIndex(xmlText!, 3);

    const diff =
      ['--- a/note', '+++ b/note', '@@ -2,3 +2,3 @@', ' ', '-Para B', '+Para B modified', ' '].join(
        '\n'
      ) + '\n';

    applySurgicalDiff(fragment, diff);

    // Anchor should still resolve to the same position
    const resolved = Y.createAbsolutePositionFromRelativePosition(anchor, doc);
    expect(resolved).not.toBeNull();
    expect(resolved!.index).toBe(3);
    // The Y.XmlText should be the same object (same CRDT identity)
    expect(resolved!.type).toBe(xmlText);
  });

  it('anchor on unchanged list item resolves after diff modifying a different item', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(
      markdownToProsemirror('- Item A\n- Item B\n- Item C\n'),
      fragment
    );

    // Create anchor in Item A (inside listItem > paragraph > XmlText)
    const [list] = getTopLevelNodes(fragment);
    const [itemA] = getListItems(list);
    // listItem contains a paragraph, paragraph contains XmlText
    const [para] = getListItems(itemA); // actually get child elements of listItem
    // Get the paragraph (first child element of listItem)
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

    const diff =
      ['--- a/note', '+++ b/note', '@@ -2,1 +2,1 @@', '-- Item B', '+- Item B modified'].join(
        '\n'
      ) + '\n';

    applySurgicalDiff(fragment, diff);

    const resolved = Y.createAbsolutePositionFromRelativePosition(anchor, doc);
    expect(resolved).not.toBeNull();
    expect(resolved!.index).toBe(2);
    expect(resolved!.type).toBe(xmlText);

    void para;
  });
});

describe('applySurgicalDiff — error handling', () => {
  it('throws DiffApplyError when diff does not apply cleanly', async () => {
    const { DiffApplyError } = await import('../diff/apply-unified-diff.js');
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('Some content\n'), fragment);

    const badDiff =
      [
        '--- a/note',
        '+++ b/note',
        '@@ -1,1 +1,1 @@',
        '-This line does not exist',
        '+replacement',
      ].join('\n') + '\n';

    expect(() => applySurgicalDiff(fragment, badDiff)).toThrow(DiffApplyError);
  });

  it('throws DiffApplyError when diff uses <<<===>>> format instead of unified diff', async () => {
    const { DiffApplyError } = await import('../diff/apply-unified-diff.js');
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('[[T:abc123|My Task]]\n'), fragment);

    const conflictDiff = '<<<\n[[T:abc123|My Task]]\n===\n[[T:xyz789|New Task]]\n>>>\n';

    expect(() => applySurgicalDiff(fragment, conflictDiff)).toThrow(DiffApplyError);
  });

  it('correctly replaces a task link using a properly formatted unified diff', async () => {
    const { prosemirrorToMarkdown } = await import('../utils/prosemirror-to-markdown.js');
    const { xmlFragmentToJson } = await import('../utils/xml-fragment-to-json.js');
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('[[T:abc123|Old Task]]\n'), fragment);

    const diff =
      [
        '--- a/note',
        '+++ b/note',
        '@@ -1,1 +1,1 @@',
        '-[[T:abc123|Old Task]]',
        '+[[T:xyz789|New Task]]',
      ].join('\n') + '\n';

    applySurgicalDiff(fragment, diff);

    const result = prosemirrorToMarkdown(xmlFragmentToJson(fragment));
    expect(result.trim()).toBe('[[T:xyz789|New Task]]');
  });
});

describe('applySurgicalDiff — tables', () => {
  it('keeps the table node and markdown intact when editing a paragraph after it', async () => {
    const { prosemirrorToMarkdown } = await import('../utils/prosemirror-to-markdown.js');
    const { xmlFragmentToJson } = await import('../utils/xml-fragment-to-json.js');
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(
      markdownToProsemirror('Intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nTail\n'),
      fragment
    );
    const [, table] = getTopLevelNodes(fragment);

    const diff =
      ['--- a/note', '+++ b/note', '@@ -6,2 +6,2 @@', ' ', '-Tail', '+Tail changed'].join('\n') +
      '\n';

    applySurgicalDiff(fragment, diff);

    expect(getTopLevelNodes(fragment)[1]).toBe(table);
    expect(prosemirrorToMarkdown(xmlFragmentToJson(fragment)).trim()).toBe(
      'Intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nTail changed'
    );
  });
});
