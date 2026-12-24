/**
 * @jest-environment node
 *
 * Unit tests for comment-position utilities:
 * - resolveAnchorToCharOffset: Uint8Array anchor → char offset in plain text
 * - charOffsetToLineInfo: char offset → {line, col}
 * - lineColToCharOffset: {line, col} → char offset (inverse of charOffsetToLineInfo)
 * - charOffsetToRelativeAnchor: char offset → Uint8Array RelativePosition anchor
 * - buildCommentBlock: resolved threads → markdown comment block
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import * as Y from 'yjs';
import { markdownToProsemirror, prosemirrorJsonToYXmlFragment } from '@notecove/shared';
import {
  resolveAnchorToCharOffset,
  charOffsetToLineInfo,
  lineColToCharOffset,
  charOffsetToRelativeAnchor,
  buildCommentBlock,
  type ResolvedThread,
} from '../comment-position.js';

const RELATIVE_POSITION_MAGIC = 0xca;

function encodeRelativeAnchor(relPos: Y.RelativePosition): Uint8Array {
  const encoded = Y.encodeRelativePosition(relPos);
  const result = new Uint8Array(1 + encoded.length);
  result[0] = RELATIVE_POSITION_MAGIC;
  result.set(encoded, 1);
  return result;
}

function buildDoc(markdownContent: string): { doc: Y.Doc; fragment: Y.XmlFragment } {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('content');
  const json = markdownToProsemirror(markdownContent);
  prosemirrorJsonToYXmlFragment(json, fragment);
  return { doc, fragment };
}

/**
 * Build a Yjs document that matches TipTap's runtime structure:
 * each block element (heading, paragraph) has an XmlText child even when empty.
 * This is different from prosemirrorJsonToYXmlFragment which omits XmlText for
 * empty paragraphs — TipTap always maintains a cursor-bearing XmlText.
 */
function buildDocTipTapStyle(blocks: Array<{ type: string; text: string }>): {
  doc: Y.Doc;
  fragment: Y.XmlFragment;
} {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('content');

  doc.transact(() => {
    const elements = blocks.map(({ type, text }) => {
      const el = new Y.XmlElement(type);
      const xmlText = new Y.XmlText();
      if (text) {
        xmlText.insert(0, text);
      }
      el.insert(0, [xmlText]);
      return el;
    });
    fragment.insert(0, elements);
  });

  return { doc, fragment };
}

/**
 * Build a Yjs document with a top-level bulletList element.
 * Each item is a listItem > paragraph > XmlText chain (TipTap structure).
 */
function buildDocWithBulletList(items: string[]): { doc: Y.Doc; fragment: Y.XmlFragment } {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('content');

  doc.transact(() => {
    const bulletList = new Y.XmlElement('bulletList');
    for (const text of items) {
      const listItem = new Y.XmlElement('listItem');
      const para = new Y.XmlElement('paragraph');
      const xmlText = new Y.XmlText();
      xmlText.insert(0, text);
      para.insert(0, [xmlText]);
      listItem.insert(0, [para]);
      bulletList.insert(bulletList.length, [listItem]);
    }
    fragment.insert(0, [bulletList]);
  });

  return { doc, fragment };
}

/**
 * Build a Yjs document with a top-level blockquote containing multiple paragraphs.
 */
function buildDocWithBlockquote(paragraphs: string[]): { doc: Y.Doc; fragment: Y.XmlFragment } {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('content');

  doc.transact(() => {
    const blockquote = new Y.XmlElement('blockquote');
    for (const text of paragraphs) {
      const para = new Y.XmlElement('paragraph');
      const xmlText = new Y.XmlText();
      xmlText.insert(0, text);
      para.insert(0, [xmlText]);
      blockquote.insert(blockquote.length, [para]);
    }
    fragment.insert(0, [blockquote]);
  });

  return { doc, fragment };
}

/**
 * Build a Yjs document with an attachment atom followed by a paragraph.
 * The attachment is a top-level element with no XmlText children.
 */
function buildDocWithAttachmentThenParagraph(
  attachmentNodeName: string,
  paragraphText: string
): { doc: Y.Doc; fragment: Y.XmlFragment } {
  const doc = new Y.Doc();
  const fragment = doc.getXmlFragment('content');

  doc.transact(() => {
    const attachment = new Y.XmlElement(attachmentNodeName);
    const para = new Y.XmlElement('paragraph');
    const xmlText = new Y.XmlText();
    xmlText.insert(0, paragraphText);
    para.insert(0, [xmlText]);
    fragment.insert(0, [attachment, para]);
  });

  return { doc, fragment };
}

// ─── resolveAnchorToCharOffset ────────────────────────────────────────────────

describe('resolveAnchorToCharOffset', () => {
  it('returns null for empty anchor', () => {
    const { doc, fragment } = buildDoc('Hello');
    expect(resolveAnchorToCharOffset(new Uint8Array(0), fragment, doc)).toBeNull();
  });

  it('returns null for legacy 4-byte anchor (not supported for line numbers)', () => {
    const { doc, fragment } = buildDoc('Hello');
    const legacy = new Uint8Array(new Uint32Array([5]).buffer);
    expect(resolveAnchorToCharOffset(legacy, fragment, doc)).toBeNull();
  });

  it('returns 0 for RelativePosition at start of first paragraph', () => {
    const { doc, fragment } = buildDoc('Hello world');
    const firstPara = fragment.get(0) as Y.XmlElement;
    const xmlText = firstPara.get(0) as Y.XmlText;
    const anchor = encodeRelativeAnchor(Y.createRelativePositionFromTypeIndex(xmlText, 0));
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(0);
  });

  it('returns correct offset mid-word in first paragraph', () => {
    const { doc, fragment } = buildDoc('Hello world');
    const firstPara = fragment.get(0) as Y.XmlElement;
    const xmlText = firstPara.get(0) as Y.XmlText;
    // Offset 6 = after "Hello " → pointing to "world"
    const anchor = encodeRelativeAnchor(Y.createRelativePositionFromTypeIndex(xmlText, 6));
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(6);
  });

  it('accounts for \\n separator between top-level paragraphs', () => {
    // Two paragraphs: "First\nSecond" in plain text
    const { doc, fragment } = buildDoc('First\n\nSecond');
    const secondPara = fragment.get(1) as Y.XmlElement;
    const xmlText = secondPara.get(0) as Y.XmlText;
    // In plain text: "First\nSecond" → offset of "S" = 6
    const anchor = encodeRelativeAnchor(Y.createRelativePositionFromTypeIndex(xmlText, 0));
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(6); // "First\n".length = 6
  });

  it('returns null if anchor cannot be decoded (corrupt data)', () => {
    const { doc, fragment } = buildDoc('Hello');
    const corrupt = new Uint8Array([0xca, 0xff, 0xfe, 0x00]); // magic byte but bad payload
    expect(resolveAnchorToCharOffset(corrupt, fragment, doc)).toBeNull();
  });

  it('returns correct offset for anchor in second bullet list item (accounts for \\n separator)', () => {
    // Plain text: "item 1\nitem 2" — anchor at position 0 of second listItem's XmlText
    // should resolve to offset 7 (6 chars + 1 '\n')
    const { doc, fragment } = buildDocWithBulletList(['item 1', 'item 2']);
    const bulletList = fragment.get(0) as Y.XmlElement;
    const listItem2 = bulletList.get(1) as Y.XmlElement;
    const para = listItem2.get(0) as Y.XmlElement;
    const xmlText = para.get(0) as Y.XmlText;
    const anchor = encodeRelativeAnchor(Y.createRelativePositionFromTypeIndex(xmlText, 0));
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(7);
  });

  it('returns correct offset for anchor in second paragraph of a blockquote', () => {
    // Plain text: "para1\npara2" — anchor at position 0 of second paragraph's XmlText = offset 6
    const { doc, fragment } = buildDocWithBlockquote(['para1', 'para2']);
    const blockquote = fragment.get(0) as Y.XmlElement;
    const para2 = blockquote.get(1) as Y.XmlElement;
    const xmlText = para2.get(0) as Y.XmlText;
    const anchor = encodeRelativeAnchor(Y.createRelativePositionFromTypeIndex(xmlText, 0));
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(6);
  });
});

// ─── charOffsetToLineInfo ─────────────────────────────────────────────────────

describe('charOffsetToLineInfo', () => {
  it('returns line 1, col 1 for offset 0', () => {
    expect(charOffsetToLineInfo('Hello', 0)).toEqual({ line: 1, col: 1 });
  });

  it('returns correct col within first line', () => {
    expect(charOffsetToLineInfo('Hello world', 6)).toEqual({ line: 1, col: 7 });
  });

  it('returns line 2 for position after first newline', () => {
    const text = 'First\nSecond';
    expect(charOffsetToLineInfo(text, 6)).toEqual({ line: 2, col: 1 });
  });

  it('returns correct col within second line', () => {
    const text = 'First\nSecond';
    expect(charOffsetToLineInfo(text, 9)).toEqual({ line: 2, col: 4 });
  });

  it('handles multiple newlines', () => {
    const text = 'Line1\nLine2\nLine3';
    expect(charOffsetToLineInfo(text, 12)).toEqual({ line: 3, col: 1 });
  });
});

// ─── buildCommentBlock ────────────────────────────────────────────────────────

describe('buildCommentBlock', () => {
  it('returns empty string when no threads', () => {
    expect(buildCommentBlock([])).toBe('');
  });

  it('includes thread ID prefix, author, and content', () => {
    const thread: ResolvedThread = {
      id: 'abcdef1234567890',
      authorName: 'Drew',
      content: 'This needs revisiting',
      originalText: 'some text',
      resolved: false,
      line: 3,
      col: 5,
      endCol: 14,
      replies: [],
    };
    const block = buildCommentBlock([thread]);
    expect(block).toContain('**Thread abcdef1234567890**');
    expect(block).toContain('line 3');
    expect(block).toContain('"some text"');
    expect(block).toContain('- Drew: This needs revisiting');
  });

  it('indents continuation lines of multi-line markdown so they stay in the bullet', () => {
    const thread: ResolvedThread = {
      id: 'abcdef1234567890',
      authorName: 'Drew',
      content: 'First line\n\n- item one\n- item two',
      originalText: '',
      resolved: false,
      line: null,
      col: null,
      endCol: null,
      replies: [
        {
          id: 'r1',
          threadId: 'abcdef1234567890',
          authorId: 'a',
          authorName: 'Bot',
          authorHandle: 'bot',
          content: 'Reply\nmore',
          contentJson: null,
          created: 1,
          modified: 1,
        },
      ],
    };
    const block = buildCommentBlock([thread]);
    expect(block).toContain('- Drew: First line\n  \n  - item one\n  - item two');
    expect(block).toContain('  - Bot: Reply\n    more');
  });

  it('marks resolved threads with [Resolved]', () => {
    const thread: ResolvedThread = {
      id: 'abcdef1234567890',
      authorName: 'Drew',
      content: 'Done',
      originalText: 'text',
      resolved: true,
      line: 1,
      col: 1,
      endCol: 5,
      replies: [],
    };
    const block = buildCommentBlock([thread]);
    expect(block).toContain('[Resolved]');
  });

  it('shows originalText when line number is null (unanchored)', () => {
    const thread: ResolvedThread = {
      id: 'abcdef1234567890',
      authorName: 'Drew',
      content: 'Comment',
      originalText: 'orphaned text',
      resolved: false,
      line: null,
      col: null,
      endCol: null,
      replies: [],
    };
    const block = buildCommentBlock([thread]);
    expect(block).toContain('(on: "orphaned text")');
    expect(block).not.toContain('line');
  });

  it('indents replies under thread', () => {
    const thread: ResolvedThread = {
      id: 'abcdef1234567890',
      authorName: 'Drew',
      content: 'Question',
      originalText: 'text',
      resolved: false,
      line: 5,
      col: 1,
      endCol: 5,
      replies: [
        {
          id: 'reply-1',
          threadId: 'abcdef1234567890',
          authorName: 'Claude',
          authorHandle: 'claude',
          authorId: 'claude-id',
          content: 'Answer',
          contentJson: null,
          created: 0,
          modified: 0,
        },
      ],
    };
    const block = buildCommentBlock([thread]);
    expect(block).toContain('  - Claude: Answer');
  });

  it('starts with separator and ## Comments heading', () => {
    const thread: ResolvedThread = {
      id: 'abcdef1234567890',
      authorName: 'Drew',
      content: 'X',
      originalText: '',
      resolved: false,
      line: 1,
      col: 1,
      endCol: 1,
      replies: [],
    };
    const block = buildCommentBlock([thread]);
    expect(block.startsWith('---\n## Comments')).toBe(true);
  });
});

// ─── lineColToCharOffset ──────────────────────────────────────────────────────

describe('lineColToCharOffset', () => {
  it('returns 0 for line 1, col 1', () => {
    expect(lineColToCharOffset('Hello world', 1, 1)).toBe(0);
  });

  it('returns correct offset within first line', () => {
    // col 7 = 1-indexed position 7 = 0-indexed offset 6
    expect(lineColToCharOffset('Hello world', 1, 7)).toBe(6);
  });

  it('returns correct offset at start of second line', () => {
    // "First\n" = 6 chars, so start of line 2 = offset 6
    expect(lineColToCharOffset('First\nSecond', 2, 1)).toBe(6);
  });

  it('returns correct offset mid second line', () => {
    // line 2, col 4 = offset 6 + 3 = 9
    expect(lineColToCharOffset('First\nSecond', 2, 4)).toBe(9);
  });

  it('is the inverse of charOffsetToLineInfo', () => {
    const text = 'Line1\nLine2\nLine3';
    for (const offset of [0, 3, 5, 6, 9, 11, 12, 16]) {
      const { line, col } = charOffsetToLineInfo(text, offset);
      expect(lineColToCharOffset(text, line, col)).toBe(offset);
    }
  });

  it('handles single-line document', () => {
    expect(lineColToCharOffset('Hello', 1, 3)).toBe(2);
  });
});

// ─── charOffsetToRelativeAnchor ───────────────────────────────────────────────

describe('charOffsetToRelativeAnchor', () => {
  it('returns non-empty Uint8Array with magic byte prefix for valid offset', () => {
    const { doc, fragment } = buildDoc('Hello world');
    const anchor = charOffsetToRelativeAnchor(0, fragment, doc);
    expect(anchor.length).toBeGreaterThan(1);
    expect(anchor[0]).toBe(0xca);
  });

  it('round-trips with resolveAnchorToCharOffset — start of paragraph', () => {
    const { doc, fragment } = buildDoc('Hello world');
    const anchor = charOffsetToRelativeAnchor(0, fragment, doc);
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(0);
  });

  it('round-trips with resolveAnchorToCharOffset — mid-word', () => {
    const { doc, fragment } = buildDoc('Hello world');
    const anchor = charOffsetToRelativeAnchor(6, fragment, doc);
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(6);
  });

  it('round-trips across paragraph boundary (multi-paragraph doc)', () => {
    const { doc, fragment } = buildDoc('First\n\nSecond');
    // "First\nSecond" in plain text — offset 6 = start of "Second"
    const anchor = charOffsetToRelativeAnchor(6, fragment, doc);
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(6);
  });

  it('round-trips for last character in first paragraph', () => {
    const { doc, fragment } = buildDoc('First\n\nSecond');
    // "First" has length 5, so last char is at offset 4
    const anchor = charOffsetToRelativeAnchor(4, fragment, doc);
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(4);
  });

  it('round-trips for mid-second-paragraph offset', () => {
    const { doc, fragment } = buildDoc('First\n\nSecond');
    // "First\nSecond" → offset 9 = "con" start in "Second"
    const anchor = charOffsetToRelativeAnchor(9, fragment, doc);
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(9);
  });

  it('handles document with empty paragraph', () => {
    // Markdown with empty paragraph between text
    const { doc, fragment } = buildDoc('Before\n\n\n\nAfter');
    // "Before\nAfter" in plain text (empty paragraphs render as empty lines)
    // offset 7 = start of "After"
    const anchor = charOffsetToRelativeAnchor(7, fragment, doc);
    expect(anchor.length).toBeGreaterThan(0);
  });

  it('returns empty Uint8Array for offset beyond end of document', () => {
    const { doc, fragment } = buildDoc('Hello');
    const anchor = charOffsetToRelativeAnchor(9999, fragment, doc);
    expect(anchor.length).toBe(0);
  });

  it('round-trips into second item of a bullet list (accounts for \\n between list items)', () => {
    // Plain text: "item 1\nitem 2" — offset 7 = start of "item 2"
    const { doc, fragment } = buildDocWithBulletList(['item 1', 'item 2']);
    const anchor = charOffsetToRelativeAnchor(7, fragment, doc);
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(7);
  });

  it('round-trips into third item of a bullet list (cumulative \\n separators)', () => {
    // Plain text: "a\nb\nc" — offset 4 = start of "c"
    const { doc, fragment } = buildDocWithBulletList(['a', 'b', 'c']);
    const anchor = charOffsetToRelativeAnchor(4, fragment, doc);
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(4);
  });

  it('round-trips into second paragraph of a blockquote (\\n between block children)', () => {
    // Plain text: "para1\npara2" — offset 6 = start of "para2"
    const { doc, fragment } = buildDocWithBlockquote(['para1', 'para2']);
    const anchor = charOffsetToRelativeAnchor(6, fragment, doc);
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(6);
  });

  it('round-trips into paragraph that follows a top-level image attachment', () => {
    // Plain text: "[image]\nHello" — offset 8 = start of "Hello"
    const { doc, fragment } = buildDocWithAttachmentThenParagraph('notecoveImage', 'Hello');
    const anchor = charOffsetToRelativeAnchor(8, fragment, doc);
    expect(resolveAnchorToCharOffset(anchor, fragment, doc)).toBe(8);
  });

  it('round-trips for heading + 4 empty paragraphs + content (TipTap document structure)', () => {
    // Replicates the user scenario: a note with heading, 4 empty paragraphs, and content.
    // In TipTap, empty paragraphs always have an XmlText child (for cursor positioning).
    const { doc, fragment } = buildDocTipTapStyle([
      { type: 'heading', text: 'Lets try this again' },
      { type: 'paragraph', text: '' },
      { type: 'paragraph', text: '' },
      { type: 'paragraph', text: '' },
      { type: 'paragraph', text: '' },
      { type: 'paragraph', text: 'hopefully -> this <- should be marked' },
    ]);

    // Plain text: "Lets try this again\n\n\n\n\nhopefully -> this <- should be marked"
    // Line 6, col 6 = char offset 29 within the content paragraph ('u' of "hopefully")
    // Line 6, col 11 = char offset 34 ('-' of first ' -> ')
    const startOffset = lineColToCharOffset(
      'Lets try this again\n\n\n\n\nhopefully -> this <- should be marked',
      6,
      6
    );
    const endOffset = lineColToCharOffset(
      'Lets try this again\n\n\n\n\nhopefully -> this <- should be marked',
      6,
      11
    );
    expect(startOffset).toBe(29);
    expect(endOffset).toBe(34);

    const anchorStart = charOffsetToRelativeAnchor(startOffset, fragment, doc);
    const anchorEnd = charOffsetToRelativeAnchor(endOffset, fragment, doc);

    // Anchors must be non-empty and have the magic byte prefix
    expect(anchorStart.length).toBeGreaterThan(1);
    expect(anchorStart[0]).toBe(0xca);
    expect(anchorEnd.length).toBeGreaterThan(1);
    expect(anchorEnd[0]).toBe(0xca);

    // Both anchors must pass isValidAnchor's >= 4 byte check (used by CommentPanel)
    expect(anchorStart.length).toBeGreaterThanOrEqual(4);
    expect(anchorEnd.length).toBeGreaterThanOrEqual(4);

    // Round-trip check
    expect(resolveAnchorToCharOffset(anchorStart, fragment, doc)).toBe(29);
    expect(resolveAnchorToCharOffset(anchorEnd, fragment, doc)).toBe(34);
  });
});
