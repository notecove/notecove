import { addToRecentlyOpened, parseRecentlyOpened, type RecentItem } from '../recentlyOpened';

describe('addToRecentlyOpened', () => {
  it('should add an item to an empty list', () => {
    const result = addToRecentlyOpened([], { id: 'note-1', type: 'note' });
    expect(result).toEqual([{ id: 'note-1', type: 'note' }]);
  });

  it('should add an item to the front of the list', () => {
    const existing: RecentItem[] = [{ id: 'note-1', type: 'note' }];
    const result = addToRecentlyOpened(existing, { id: 'note-2', type: 'note' });
    expect(result).toEqual([
      { id: 'note-2', type: 'note' },
      { id: 'note-1', type: 'note' },
    ]);
  });

  it('should deduplicate — move existing item to front', () => {
    const existing: RecentItem[] = [
      { id: 'note-1', type: 'note' },
      { id: 'note-2', type: 'note' },
      { id: 'note-3', type: 'note' },
    ];
    const result = addToRecentlyOpened(existing, { id: 'note-2', type: 'note' });
    expect(result).toEqual([
      { id: 'note-2', type: 'note' },
      { id: 'note-1', type: 'note' },
      { id: 'note-3', type: 'note' },
    ]);
  });

  it('should cap at 20 items', () => {
    const existing: RecentItem[] = Array.from({ length: 20 }, (_, i) => ({
      id: `note-${i}`,
      type: 'note' as const,
    }));
    const result = addToRecentlyOpened(existing, { id: 'new-note', type: 'note' });
    expect(result).toHaveLength(20);
    expect(result[0]).toEqual({ id: 'new-note', type: 'note' });
    expect(result[19]).toEqual({ id: 'note-18', type: 'note' });
  });

  it('should handle mixed note and task types', () => {
    const existing: RecentItem[] = [{ id: 'note-1', type: 'note' }];
    const result = addToRecentlyOpened(existing, { id: 'task-1', type: 'task' });
    expect(result).toEqual([
      { id: 'task-1', type: 'task' },
      { id: 'note-1', type: 'note' },
    ]);
  });

  it('should update type when re-adding same ID with different type', () => {
    const existing: RecentItem[] = [{ id: 'item-1', type: 'note' }];
    const result = addToRecentlyOpened(existing, { id: 'item-1', type: 'task' });
    expect(result).toEqual([{ id: 'item-1', type: 'task' }]);
  });
});

describe('parseRecentlyOpened', () => {
  it('should return empty array for null input', () => {
    expect(parseRecentlyOpened(null)).toEqual([]);
  });

  it('should return empty array for empty string', () => {
    expect(parseRecentlyOpened('')).toEqual([]);
  });

  it('should return empty array for invalid JSON', () => {
    expect(parseRecentlyOpened('not-json')).toEqual([]);
  });

  it('should return empty array for non-array JSON', () => {
    expect(parseRecentlyOpened('{"id": "note-1"}')).toEqual([]);
  });

  it('should parse valid items', () => {
    const json = JSON.stringify([
      { id: 'note-1', type: 'note' },
      { id: 'task-1', type: 'task' },
    ]);
    expect(parseRecentlyOpened(json)).toEqual([
      { id: 'note-1', type: 'note' },
      { id: 'task-1', type: 'task' },
    ]);
  });

  it('should filter out items with invalid type', () => {
    const json = JSON.stringify([
      { id: 'note-1', type: 'note' },
      { id: 'bad-1', type: 'folder' },
      { id: 'task-1', type: 'task' },
    ]);
    expect(parseRecentlyOpened(json)).toEqual([
      { id: 'note-1', type: 'note' },
      { id: 'task-1', type: 'task' },
    ]);
  });

  it('should filter out items missing required fields', () => {
    const json = JSON.stringify([
      { id: 'note-1', type: 'note' },
      { type: 'note' },
      { id: 'task-1' },
      null,
      'string',
    ]);
    expect(parseRecentlyOpened(json)).toEqual([{ id: 'note-1', type: 'note' }]);
  });
});
