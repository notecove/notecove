/**
 * Tests for headingUtils — extractHeadingsFromDoc
 */

import { extractHeadingsFromDoc } from '../headingUtils';
import type { JSONContent } from '@tiptap/core';

function makeDoc(nodes: JSONContent[]): JSONContent {
  return { type: 'doc', content: nodes };
}

// Use valid heading IDs: h_ + 8 base64url chars
function heading(level: number, id: string, text: string, collapsed = false): JSONContent {
  return {
    type: 'heading',
    attrs: { level, id, collapsed },
    content: [{ type: 'text', text }],
  };
}

describe('extractHeadingsFromDoc', () => {
  it('returns empty array for doc with no headings', () => {
    const doc = makeDoc([{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }]);
    expect(extractHeadingsFromDoc(doc)).toEqual([]);
  });

  it('returns empty array for empty doc', () => {
    expect(extractHeadingsFromDoc(makeDoc([]))).toEqual([]);
  });

  it('extracts a single heading', () => {
    const doc = makeDoc([heading(1, 'h_abcdefgh', 'Introduction')]);
    expect(extractHeadingsFromDoc(doc)).toEqual([
      { id: 'h_abcdefgh', text: 'Introduction', level: 1 },
    ]);
  });

  it('extracts multiple headings in document order', () => {
    const doc = makeDoc([
      heading(1, 'h_chap0001', 'Chapter 1'),
      { type: 'paragraph', content: [{ type: 'text', text: 'body' }] },
      heading(2, 'h_sect0001', 'Section 1.1'),
      heading(3, 'h_subs0001', 'Subsection'),
      heading(1, 'h_chap0002', 'Chapter 2'),
    ]);
    expect(extractHeadingsFromDoc(doc)).toEqual([
      { id: 'h_chap0001', text: 'Chapter 1', level: 1 },
      { id: 'h_sect0001', text: 'Section 1.1', level: 2 },
      { id: 'h_subs0001', text: 'Subsection', level: 3 },
      { id: 'h_chap0002', text: 'Chapter 2', level: 1 },
    ]);
  });

  it('concatenates multiple text nodes in a heading', () => {
    const doc = makeDoc([
      {
        type: 'heading',
        attrs: { level: 2, id: 'h_multi001', collapsed: false },
        content: [
          { type: 'text', text: 'Hello ' },
          { type: 'text', text: 'World' },
        ],
      },
    ]);
    expect(extractHeadingsFromDoc(doc)).toEqual([
      { id: 'h_multi001', text: 'Hello World', level: 2 },
    ]);
  });

  it('skips headings with no id', () => {
    const doc = makeDoc([
      {
        type: 'heading',
        attrs: { level: 1, id: null, collapsed: false },
        content: [{ type: 'text', text: 'No ID' }],
      },
      heading(2, 'h_goodid01', 'Has ID'),
    ]);
    expect(extractHeadingsFromDoc(doc)).toEqual([{ id: 'h_goodid01', text: 'Has ID', level: 2 }]);
  });

  it('includes collapsed headings', () => {
    const doc = makeDoc([heading(1, 'h_collaps1', 'Collapsed Section', true)]);
    expect(extractHeadingsFromDoc(doc)).toEqual([
      { id: 'h_collaps1', text: 'Collapsed Section', level: 1 },
    ]);
  });

  it('skips headings with empty text (e.g. blank title placeholder)', () => {
    const doc = makeDoc([
      {
        type: 'heading',
        attrs: { level: 1, id: 'h_empty001', collapsed: false },
        content: [],
      },
    ]);
    expect(extractHeadingsFromDoc(doc)).toEqual([]);
  });

  it('skips headings with whitespace-only text', () => {
    const doc = makeDoc([
      {
        type: 'heading',
        attrs: { level: 1, id: 'h_space001', collapsed: false },
        content: [{ type: 'text', text: '   ' }],
      },
    ]);
    expect(extractHeadingsFromDoc(doc)).toEqual([]);
  });

  it('handles doc with no content property', () => {
    expect(extractHeadingsFromDoc({ type: 'doc' })).toEqual([]);
  });
});
