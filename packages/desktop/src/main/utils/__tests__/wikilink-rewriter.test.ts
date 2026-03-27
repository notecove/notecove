import * as Y from 'yjs';
import { replaceWikilinkId, rewriteWikilinksInFragment } from '../wikilink-rewriter';

// 26-char base32 IDs used in tests
const A_ID = '01arb3trfkh4ey5tzm2g00000a'; // 26-char base32
const B_ID = '01arb3trfkh4ey5tzm2g00000b'; // 26-char base32 (same length)

describe('replaceWikilinkId', () => {
  it('replaces standard [[id|title]] link', () => {
    const text = `See [[${A_ID}|My Note]] for details`;
    expect(replaceWikilinkId(text, A_ID, B_ID)).toBe(`See [[${B_ID}|My Note]] for details`);
  });

  it('replaces heading link [[id#headingId|title]]', () => {
    const text = `[[${A_ID}#h_abcdefgh|Section]]`;
    expect(replaceWikilinkId(text, A_ID, B_ID)).toBe(`[[${B_ID}#h_abcdefgh|Section]]`);
  });

  it('replaces N: prefix link [[N:id|title]]', () => {
    const text = `[[N:${A_ID}|My Note]]`;
    expect(replaceWikilinkId(text, A_ID, B_ID)).toBe(`[[N:${B_ID}|My Note]]`);
  });

  it('replaces n: prefix link [[n:id|title]]', () => {
    const text = `[[n:${A_ID}|My Note]]`;
    expect(replaceWikilinkId(text, A_ID, B_ID)).toBe(`[[n:${B_ID}|My Note]]`);
  });

  it('replaces multiple occurrences in one pass', () => {
    const text = `[[${A_ID}|Note A]] and [[${A_ID}|Note A again]]`;
    const result = replaceWikilinkId(text, A_ID, B_ID);
    expect(result).toBe(`[[${B_ID}|Note A]] and [[${B_ID}|Note A again]]`);
  });

  it('does NOT replace task links [[T:id|title]]', () => {
    const text = `[[T:${A_ID}|My Task]]`;
    expect(replaceWikilinkId(text, A_ID, B_ID)).toBe(`[[T:${A_ID}|My Task]]`);
  });

  it('does NOT replace task links [[t:id|title]] (lowercase)', () => {
    const text = `[[t:${A_ID}|My Task]]`;
    expect(replaceWikilinkId(text, A_ID, B_ID)).toBe(`[[t:${A_ID}|My Task]]`);
  });

  it('does not modify text without the ID', () => {
    const text = 'No links here';
    expect(replaceWikilinkId(text, A_ID, B_ID)).toBe('No links here');
  });

  it('does not modify bare ID occurrence outside of wikilink context', () => {
    // ID appears in text but NOT inside [[...]], so it should not be replaced
    const text = `The note ID is ${A_ID} in plain text`;
    expect(replaceWikilinkId(text, A_ID, B_ID)).toBe(text);
  });

  it('handles mixed standard and N: prefix links in same text', () => {
    const text = `[[${A_ID}|Note]] and [[N:${A_ID}|Note2]]`;
    expect(replaceWikilinkId(text, A_ID, B_ID)).toBe(`[[${B_ID}|Note]] and [[N:${B_ID}|Note2]]`);
  });
});

describe('rewriteWikilinksInFragment', () => {
  function makeFragment(text: string): { doc: Y.Doc; fragment: Y.XmlFragment } {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    doc.transact(() => {
      const paragraph = new Y.XmlElement('paragraph');
      const textNode = new Y.XmlText();
      textNode.insert(0, text);
      paragraph.insert(0, [textNode]);
      fragment.insert(0, [paragraph]);
    });
    return { doc, fragment };
  }

  function getTextContent(fragment: Y.XmlFragment): string {
    const para = fragment.get(0) as Y.XmlElement;
    const textNode = para.get(0) as Y.XmlText;
    return textNode.toString();
  }

  it('rewrites standard link in a text node', () => {
    const { doc, fragment } = makeFragment(`[[${A_ID}|My Note]]`);
    doc.transact(() => rewriteWikilinksInFragment(fragment, A_ID, B_ID));
    expect(getTextContent(fragment)).toBe(`[[${B_ID}|My Note]]`);
  });

  it('rewrites heading link in a text node', () => {
    const { doc, fragment } = makeFragment(`[[${A_ID}#h_abcdefgh|Section]]`);
    doc.transact(() => rewriteWikilinksInFragment(fragment, A_ID, B_ID));
    expect(getTextContent(fragment)).toBe(`[[${B_ID}#h_abcdefgh|Section]]`);
  });

  it('rewrites N: prefix link in a text node', () => {
    const { doc, fragment } = makeFragment(`[[N:${A_ID}|My Note]]`);
    doc.transact(() => rewriteWikilinksInFragment(fragment, A_ID, B_ID));
    expect(getTextContent(fragment)).toBe(`[[N:${B_ID}|My Note]]`);
  });

  it('does not rewrite task links', () => {
    const original = `[[T:${A_ID}|My Task]]`;
    const { doc, fragment } = makeFragment(original);
    doc.transact(() => rewriteWikilinksInFragment(fragment, A_ID, B_ID));
    expect(getTextContent(fragment)).toBe(original);
  });

  it('rewrites multiple links in a single text node', () => {
    const { doc, fragment } = makeFragment(`See [[${A_ID}|Note1]] and [[${A_ID}|Note1 again]].`);
    doc.transact(() => rewriteWikilinksInFragment(fragment, A_ID, B_ID));
    expect(getTextContent(fragment)).toBe(`See [[${B_ID}|Note1]] and [[${B_ID}|Note1 again]].`);
  });

  it('leaves text without links unchanged', () => {
    const original = 'Just plain text, no links here.';
    const { doc, fragment } = makeFragment(original);
    doc.transact(() => rewriteWikilinksInFragment(fragment, A_ID, B_ID));
    expect(getTextContent(fragment)).toBe(original);
  });

  it('traverses nested elements to find text nodes', () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    doc.transact(() => {
      // Simulate: paragraph > bulletList > listItem > paragraph > textNode
      const outer = new Y.XmlElement('paragraph');
      const inner = new Y.XmlElement('bulletList');
      const item = new Y.XmlElement('listItem');
      const para = new Y.XmlElement('paragraph');
      const textNode = new Y.XmlText();
      textNode.insert(0, `[[${A_ID}|Nested Link]]`);
      para.insert(0, [textNode]);
      item.insert(0, [para]);
      inner.insert(0, [item]);
      outer.insert(0, [inner]);
      fragment.insert(0, [outer]);
    });

    doc.transact(() => rewriteWikilinksInFragment(fragment, A_ID, B_ID));

    const outer = fragment.get(0) as Y.XmlElement;
    const inner = outer.get(0) as Y.XmlElement;
    const item = inner.get(0) as Y.XmlElement;
    const para = item.get(0) as Y.XmlElement;
    const textNode = para.get(0) as Y.XmlText;
    expect(textNode.toString()).toBe(`[[${B_ID}|Nested Link]]`);
  });
});
