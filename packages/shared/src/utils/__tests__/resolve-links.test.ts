/**
 * Link Resolution Tests
 *
 * Tests for resolving [[id|embedded_title]] links for display.
 * Prefers DB title, falls back to embedded title when item not found.
 */

import {
  resolveLinks,
  resolveLinksBatched,
  type NoteTitleResolver,
  type BatchNoteTitleResolver,
} from '../resolve-links.js';

const UUID_A = '550e8400-e29b-41d4-a716-446655440000';
const UUID_B = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
const UUID_DELETED = 'deadbeef-dead-beef-dead-beefdeadbeef';
const COMPACT_UUID = 'VQ6EAOI5QdSnFkRmVUQAAA';

describe('resolveLinks', () => {
  // Mock resolver that returns predictable titles
  const mockResolver: NoteTitleResolver = async (noteId: string) => {
    const titles: Record<string, string | null> = {
      [UUID_A]: 'My First Note',
      [UUID_B]: 'Another Note',
      [UUID_DELETED]: null, // Deleted/non-existent
    };
    return titles[noteId] ?? null;
  };

  it('should resolve a single link using DB title', async () => {
    const text = `Check out [[${UUID_A}|Old Title]]`;
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('Check out [[My First Note]]');
  });

  it('should resolve multiple links', async () => {
    const text = `See [[${UUID_A}|Note A]] and [[${UUID_B}|Note B]]`;
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('See [[My First Note]] and [[Another Note]]');
  });

  it('should fall back to embedded title for deleted notes', async () => {
    const text = `This links to [[${UUID_DELETED}|Was Called This]]`;
    const result = await resolveLinks(text, mockResolver);
    // Falls back to embedded title, NOT "deleted note"
    expect(result).toBe('This links to [[Was Called This]]');
  });

  it('should handle text with no links', async () => {
    const text = 'Plain text with no links';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('Plain text with no links');
  });

  it('should handle empty text', async () => {
    const text = '';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('');
  });

  it('should handle same link appearing multiple times', async () => {
    const text = `[[${UUID_A}|Title]] is linked again: [[${UUID_A}|Title]]`;
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('[[My First Note]] is linked again: [[My First Note]]');
  });

  it('should handle links at start and end of text', async () => {
    const text = `[[${UUID_A}|Title]]`;
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('[[My First Note]]');
  });

  it('should preserve surrounding text and punctuation', async () => {
    const text = `Read "[[${UUID_A}|Title]]" for more info.`;
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('Read "[[My First Note]]" for more info.');
  });

  it('should handle multiline text with links', async () => {
    const text = `First line [[${UUID_A}|Title]]\nSecond line`;
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('First line [[My First Note]]\nSecond line');
  });

  it('should handle case insensitive EntityId matching', async () => {
    const text = '[[550E8400-E29B-41D4-A716-446655440000|Title]]';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('[[My First Note]]');
  });

  it('should handle null/undefined input', async () => {
    expect(await resolveLinks(null as unknown as string, mockResolver)).toBe('');
    expect(await resolveLinks(undefined as unknown as string, mockResolver)).toBe('');
  });

  it('should handle compact (base64url) UUIDs case-sensitively', async () => {
    const compactResolver: NoteTitleResolver = async (noteId: string) => {
      const titles: Record<string, string> = {
        [COMPACT_UUID]: 'Compact Note One',
      };
      return titles[noteId] ?? null;
    };

    const text = `See [[${COMPACT_UUID}|Old Compact Title]]`;
    const result = await resolveLinks(text, compactResolver);
    expect(result).toBe('See [[Compact Note One]]');
  });

  it('should fall back to embedded title when resolver returns null for all', async () => {
    const nullResolver: NoteTitleResolver = async () => null;

    const text = `Link to [[${UUID_A}|Embedded A]] and [[${COMPACT_UUID}|Embedded B]]`;
    const result = await resolveLinks(text, nullResolver);
    // Falls back to embedded titles
    expect(result).toBe('Link to [[Embedded A]] and [[Embedded B]]');
  });

  it('should prefer DB title over embedded title (handles renames)', async () => {
    // Note was renamed from "Old Name" to "My First Note"
    const text = `See [[${UUID_A}|Old Name]]`;
    const result = await resolveLinks(text, mockResolver);
    // Should show current DB title, not old embedded title
    expect(result).toBe('See [[My First Note]]');
  });
});

describe('resolveLinksBatched', () => {
  const mockBatchResolver: BatchNoteTitleResolver = async (noteIds: string[]) => {
    const titles: Record<string, string | null> = {
      [UUID_A]: 'My First Note',
      [UUID_B]: 'Another Note',
      [UUID_DELETED]: null,
    };
    const result = new Map<string, string | null>();
    for (const id of noteIds) {
      result.set(id, titles[id] ?? null);
    }
    return result;
  };

  it('should return empty array for empty input', async () => {
    const result = await resolveLinksBatched([], mockBatchResolver);
    expect(result).toEqual([]);
  });

  it('should resolve links in title and snippet fields', async () => {
    const items = [
      {
        title: `See [[${UUID_A}|Title A]]`,
        snippet: `Also [[${UUID_B}|Title B]]`,
      },
    ];
    const result = await resolveLinksBatched(items, mockBatchResolver);
    expect(result[0].title).toBe('See [[My First Note]]');
    expect(result[0].snippet).toBe('Also [[Another Note]]');
  });

  it('should handle items with no links', async () => {
    const items = [{ title: 'Plain title', snippet: 'Plain snippet' }];
    const result = await resolveLinksBatched(items, mockBatchResolver);
    expect(result[0].title).toBe('Plain title');
    expect(result[0].snippet).toBe('Plain snippet');
  });

  it('should fall back to embedded title for deleted notes', async () => {
    const items = [
      {
        title: `Link to [[${UUID_DELETED}|Was Called This]]`,
        snippet: 'some text',
      },
    ];
    const result = await resolveLinksBatched(items, mockBatchResolver);
    expect(result[0].title).toBe('Link to [[Was Called This]]');
  });

  it('should handle multiple items with shared link IDs', async () => {
    const spy = jest.fn(mockBatchResolver);
    const items = [{ title: `First [[${UUID_A}|Title]]` }, { title: `Second [[${UUID_A}|Title]]` }];
    const result = await resolveLinksBatched(items, spy);
    expect(result[0].title).toBe('First [[My First Note]]');
    expect(result[1].title).toBe('Second [[My First Note]]');
    // Should batch-resolve, calling resolver only once
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('should preserve other fields on items', async () => {
    const items = [
      {
        title: `[[${UUID_A}|Title]]`,
        snippet: 'text',
        rank: 0.95,
        folderId: 'abc',
      },
    ];
    const result = await resolveLinksBatched(items, mockBatchResolver);
    expect(result[0].rank).toBe(0.95);
    expect(result[0].folderId).toBe('abc');
    expect(result[0].title).toBe('[[My First Note]]');
  });

  it('should handle items with undefined title or snippet', async () => {
    const items = [
      { title: undefined, snippet: `[[${UUID_A}|Title A]]` },
      { title: `[[${UUID_B}|Title B]]`, snippet: undefined },
    ];
    const result = await resolveLinksBatched(items, mockBatchResolver);
    expect(result[0].title).toBeUndefined();
    expect(result[0].snippet).toBe('[[My First Note]]');
    expect(result[1].title).toBe('[[Another Note]]');
    expect(result[1].snippet).toBeUndefined();
  });

  it('should handle compact (base64url) UUIDs case-sensitively', async () => {
    const compactResolver: BatchNoteTitleResolver = async (noteIds: string[]) => {
      const titles: Record<string, string> = {
        [COMPACT_UUID]: 'Compact Note',
      };
      const result = new Map<string, string | null>();
      for (const id of noteIds) {
        result.set(id, titles[id] ?? null);
      }
      return result;
    };

    const items = [{ title: `See [[${COMPACT_UUID}|Old Title]]` }];
    const result = await resolveLinksBatched(items, compactResolver);
    expect(result[0].title).toBe('See [[Compact Note]]');
  });

  it('should collect link IDs from both title and snippet', async () => {
    const spy = jest.fn(mockBatchResolver);
    const items = [
      {
        title: `[[${UUID_A}|Title A]]`,
        snippet: `[[${UUID_B}|Title B]]`,
      },
    ];
    await resolveLinksBatched(items, spy);
    // Should have both IDs in a single call
    expect(spy).toHaveBeenCalledTimes(1);
    const calledWith = spy.mock.calls[0][0] as string[];
    expect(calledWith).toContain(UUID_A);
    expect(calledWith).toContain(UUID_B);
  });
});
