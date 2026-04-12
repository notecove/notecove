import { collectCitekeys } from '../collect-citekeys';
import type { JSONContent } from '@tiptap/core';

function doc(...paragraphs: string[]): JSONContent {
  return {
    type: 'doc',
    content: paragraphs.map((text) => ({
      type: 'paragraph',
      content: [{ type: 'text', text }],
    })),
  };
}

describe('collectCitekeys', () => {
  it('returns empty array for doc with no citekeys', () => {
    expect(collectCitekeys(doc('Hello world'))).toEqual([]);
  });

  it('finds a single citekey', () => {
    expect(collectCitekeys(doc('See @smith2024 for details.'))).toEqual(['smith2024']);
  });

  it('finds multiple citekeys in one paragraph', () => {
    expect(collectCitekeys(doc('See @smith2024 and @jones2023.'))).toEqual([
      'smith2024',
      'jones2023',
    ]);
  });

  it('finds citekeys across multiple paragraphs', () => {
    expect(collectCitekeys(doc('First @a2024.', 'Second @b2023.'))).toEqual(['a2024', 'b2023']);
  });

  it('deduplicates repeated citekeys, preserving first occurrence', () => {
    expect(collectCitekeys(doc('@smith2024 is cited again as @smith2024.'))).toEqual(['smith2024']);
  });

  it('deduplicates across paragraphs', () => {
    expect(collectCitekeys(doc('@smith2024 here.', '@smith2024 again.'))).toEqual(['smith2024']);
  });

  it('handles citekeys with underscores, colons, and hyphens', () => {
    expect(collectCitekeys(doc('@russo_2026 @doe:2023 @bar-baz2022'))).toEqual([
      'russo_2026',
      'doe:2023',
      'bar-baz2022',
    ]);
  });

  it('does not match @ that starts with a digit', () => {
    expect(collectCitekeys(doc('email@2024user.com'))).toEqual([]);
  });

  it('returns empty array for empty doc', () => {
    expect(collectCitekeys({ type: 'doc', content: [] })).toEqual([]);
  });

  it('handles nested nodes (e.g. bold marks still contain text)', () => {
    const docWithBold: JSONContent = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'See ' },
            {
              type: 'text',
              marks: [{ type: 'bold' }],
              text: '@smith2024',
            },
          ],
        },
      ],
    };
    expect(collectCitekeys(docWithBold)).toEqual(['smith2024']);
  });
});
