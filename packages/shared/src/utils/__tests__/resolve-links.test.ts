/**
 * Link Resolution Tests
 *
 * Tests for resolving [[uuid]] links to [[title]] in text.
 */

import {
  resolveLinks,
  resolveLinksBatched,
  type NoteTitleResolver,
  type BatchNoteTitleResolver,
} from '../resolve-links.js';

describe('resolveLinks', () => {
  // Mock resolver that returns predictable titles
  const mockResolver: NoteTitleResolver = async (noteId: string) => {
    const titles: Record<string, string | null> = {
      '550e8400-e29b-41d4-a716-446655440000': 'My First Note',
      'a1b2c3d4-e5f6-7890-abcd-ef1234567890': 'Another Note',
      'd7fb06b1-8a33-44b8-bf4d-b067f4ed43c5': 'Welcome to NoteCove',
      'deadbeef-dead-beef-dead-beefdeadbeef': null, // Deleted/non-existent
    };
    return titles[noteId] ?? null;
  };

  it('should resolve a single link to note title', async () => {
    const text = 'Check out [[550e8400-e29b-41d4-a716-446655440000]]';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('Check out [[My First Note]]');
  });

  it('should resolve multiple links', async () => {
    const text =
      'See [[550e8400-e29b-41d4-a716-446655440000]] and [[a1b2c3d4-e5f6-7890-abcd-ef1234567890]]';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('See [[My First Note]] and [[Another Note]]');
  });

  it('should handle broken links (deleted/non-existent notes)', async () => {
    const text = 'This links to [[deadbeef-dead-beef-dead-beefdeadbeef]]';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('This links to [[deleted note]]');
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
    const text =
      '[[550e8400-e29b-41d4-a716-446655440000]] is linked again: [[550e8400-e29b-41d4-a716-446655440000]]';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('[[My First Note]] is linked again: [[My First Note]]');
  });

  it('should handle links at start and end of text', async () => {
    const text = '[[550e8400-e29b-41d4-a716-446655440000]]';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('[[My First Note]]');
  });

  it('should preserve surrounding text and punctuation', async () => {
    const text = 'Read "[[550e8400-e29b-41d4-a716-446655440000]]" for more info.';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('Read "[[My First Note]]" for more info.');
  });

  it('should handle multiline text with links', async () => {
    const text = 'First line [[550e8400-e29b-41d4-a716-446655440000]]\nSecond line';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('First line [[My First Note]]\nSecond line');
  });

  it('should not recurse into resolved titles (one level deep)', async () => {
    // Even if "My First Note" contains [[uuid]], we don't resolve it
    // This test verifies we only do one level of resolution
    const resolver: NoteTitleResolver = async (noteId: string) => {
      if (noteId === '550e8400-e29b-41d4-a716-446655440000') {
        // This title itself contains a link - we should NOT resolve it
        return 'Note with [[a1b2c3d4-e5f6-7890-abcd-ef1234567890]] inside';
      }
      return null;
    };

    const text = 'See [[550e8400-e29b-41d4-a716-446655440000]]';
    const result = await resolveLinks(text, resolver);
    // The inner link should remain as-is (one level deep)
    expect(result).toBe('See [[Note with [[a1b2c3d4-e5f6-7890-abcd-ef1234567890]] inside]]');
  });

  it('should handle case insensitive UUID matching', async () => {
    // UUIDs might be stored in different cases
    const text = 'Check [[550E8400-E29B-41D4-A716-446655440000]]';
    const result = await resolveLinks(text, mockResolver);
    expect(result).toBe('Check [[My First Note]]');
  });

  it('should handle null/undefined input', async () => {
    expect(await resolveLinks(null as unknown as string, mockResolver)).toBe('');
    expect(await resolveLinks(undefined as unknown as string, mockResolver)).toBe('');
  });

  it('should handle compact (base64url) UUIDs case-sensitively', async () => {
    // Compact UUIDs are case-sensitive and should not be lowercased
    const compactResolver: NoteTitleResolver = async (noteId: string) => {
      const titles: Record<string, string> = {
        VQ6EAOI5QdSnFkRmVUQAAA: 'Compact Note One', // Compact format (22 chars)
        obrWaxgzRLi_TbBn9O1DxQ: 'Compact Note Two', // Another compact UUID
      };
      return titles[noteId] ?? null;
    };

    // Test compact UUID (case-sensitive)
    const text1 = 'See [[VQ6EAOI5QdSnFkRmVUQAAA]]';
    const result1 = await resolveLinks(text1, compactResolver);
    expect(result1).toBe('See [[Compact Note One]]');

    // Test another compact UUID
    const text2 = 'Check [[obrWaxgzRLi_TbBn9O1DxQ]]';
    const result2 = await resolveLinks(text2, compactResolver);
    expect(result2).toBe('Check [[Compact Note Two]]');
  });

  it('should not lowercase compact UUIDs when resolving', async () => {
    // This tests that compact UUIDs (non-full UUIDs) maintain their case
    const caseSensitiveResolver: NoteTitleResolver = async (noteId: string) => {
      // Only matches the exact case
      if (noteId === 'VQ6EAOI5QdSnFkRmVUQAAA') {
        return 'Found It';
      }
      // Lowercased version should not match
      if (noteId === 'vq6eaoi5qdsnfkrmvuqaaa') {
        return 'Wrong Case';
      }
      return null;
    };

    const text = 'Link [[VQ6EAOI5QdSnFkRmVUQAAA]]';
    const result = await resolveLinks(text, caseSensitiveResolver);
    expect(result).toBe('Link [[Found It]]');
  });

  it('should handle links that cannot be resolved (return null from resolver)', async () => {
    const nullResolver: NoteTitleResolver = async () => null;

    // Use valid UUID formats that will be matched by LINK_PATTERN
    const text = 'Link to [[550e8400-e29b-41d4-a716-446655440000]] and [[VQ6EAOI5QdSnFkRmVUQAAA]]';
    const result = await resolveLinks(text, nullResolver);
    expect(result).toBe('Link to [[deleted note]] and [[deleted note]]');
  });
});

describe('resolveLinksBatched', () => {
  const mockBatchResolver: BatchNoteTitleResolver = async (noteIds: string[]) => {
    const titles: Record<string, string | null> = {
      '550e8400-e29b-41d4-a716-446655440000': 'My First Note',
      'a1b2c3d4-e5f6-7890-abcd-ef1234567890': 'Another Note',
      'd7fb06b1-8a33-44b8-bf4d-b067f4ed43c5': 'Welcome to NoteCove',
      'deadbeef-dead-beef-dead-beefdeadbeef': null,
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
        title: 'See [[550e8400-e29b-41d4-a716-446655440000]]',
        snippet: 'Also [[a1b2c3d4-e5f6-7890-abcd-ef1234567890]]',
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

  it('should handle deleted notes as broken links', async () => {
    const items = [
      {
        title: 'Link to [[deadbeef-dead-beef-dead-beefdeadbeef]]',
        snippet: 'some text',
      },
    ];
    const result = await resolveLinksBatched(items, mockBatchResolver);
    expect(result[0].title).toBe('Link to [[deleted note]]');
  });

  it('should handle multiple items with shared link IDs', async () => {
    const spy = jest.fn(mockBatchResolver);
    const items = [
      { title: 'First [[550e8400-e29b-41d4-a716-446655440000]]' },
      { title: 'Second [[550e8400-e29b-41d4-a716-446655440000]]' },
    ];
    const result = await resolveLinksBatched(items, spy);
    expect(result[0].title).toBe('First [[My First Note]]');
    expect(result[1].title).toBe('Second [[My First Note]]');
    // Should batch-resolve, calling resolver only once
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('should preserve other fields on items', async () => {
    const items = [
      {
        title: '[[550e8400-e29b-41d4-a716-446655440000]]',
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
      { title: undefined, snippet: '[[550e8400-e29b-41d4-a716-446655440000]]' },
      { title: '[[a1b2c3d4-e5f6-7890-abcd-ef1234567890]]', snippet: undefined },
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
        VQ6EAOI5QdSnFkRmVUQAAA: 'Compact Note',
      };
      const result = new Map<string, string | null>();
      for (const id of noteIds) {
        result.set(id, titles[id] ?? null);
      }
      return result;
    };

    const items = [{ title: 'See [[VQ6EAOI5QdSnFkRmVUQAAA]]' }];
    const result = await resolveLinksBatched(items, compactResolver);
    expect(result[0].title).toBe('See [[Compact Note]]');
  });

  it('should collect link IDs from both title and snippet', async () => {
    const spy = jest.fn(mockBatchResolver);
    const items = [
      {
        title: '[[550e8400-e29b-41d4-a716-446655440000]]',
        snippet: '[[a1b2c3d4-e5f6-7890-abcd-ef1234567890]]',
      },
    ];
    await resolveLinksBatched(items, spy);
    // Should have both IDs in a single call
    expect(spy).toHaveBeenCalledTimes(1);
    const calledWith = spy.mock.calls[0][0] as string[];
    expect(calledWith).toContain('550e8400-e29b-41d4-a716-446655440000');
    expect(calledWith).toContain('a1b2c3d4-e5f6-7890-abcd-ef1234567890');
  });
});
