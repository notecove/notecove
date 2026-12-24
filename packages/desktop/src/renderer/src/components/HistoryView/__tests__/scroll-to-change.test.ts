/**
 * Tests for scroll-to-change paragraph diff detection.
 */

import { findFirstChangedParagraph } from '../scroll-to-change-utils';
import type { JSONContent } from '../HistoryDocRenderer';

function doc(content: JSONContent[]): JSONContent {
  return { type: 'doc', content };
}

function para(text: string): JSONContent {
  return { type: 'paragraph', content: [{ type: 'text', text }] };
}

describe('findFirstChangedParagraph', () => {
  it('returns -1 when both docs are identical', () => {
    const a = doc([para('hello'), para('world')]);
    const b = doc([para('hello'), para('world')]);
    expect(findFirstChangedParagraph(a, b)).toBe(-1);
  });

  it('returns the index of the first modified paragraph', () => {
    const a = doc([para('hello'), para('world'), para('foo')]);
    const b = doc([para('hello'), para('changed'), para('foo')]);
    expect(findFirstChangedParagraph(a, b)).toBe(1);
  });

  it('detects an inserted paragraph', () => {
    const a = doc([para('hello'), para('world')]);
    const b = doc([para('hello'), para('new'), para('world')]);
    expect(findFirstChangedParagraph(a, b)).toBe(1);
  });

  it('detects a removed paragraph', () => {
    const a = doc([para('hello'), para('middle'), para('world')]);
    const b = doc([para('hello'), para('world')]);
    expect(findFirstChangedParagraph(a, b)).toBe(1);
  });

  it('returns 0 when the first paragraph changes', () => {
    const a = doc([para('hello'), para('world')]);
    const b = doc([para('changed'), para('world')]);
    expect(findFirstChangedParagraph(a, b)).toBe(0);
  });

  it('handles null/undefined previous doc', () => {
    const b = doc([para('hello')]);
    expect(findFirstChangedParagraph(null, b)).toBe(0);
  });

  it('handles empty docs', () => {
    expect(findFirstChangedParagraph(doc([]), doc([]))).toBe(-1);
    expect(findFirstChangedParagraph(doc([]), doc([para('hello')]))).toBe(0);
  });
});
