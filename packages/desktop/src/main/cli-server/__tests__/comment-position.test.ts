/**
 * @jest-environment node
 *
 * Unit tests for comment-position utilities:
 * - resolveAnchorToCharOffset: Uint8Array anchor → char offset in plain text
 * - charOffsetToLineInfo: char offset → {line, col}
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
