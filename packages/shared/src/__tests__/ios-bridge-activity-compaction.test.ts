/**
 * Tests for activity log compaction via iOS bridge.
 *
 * The compactActivityLogContent function is a pure function extracted from
 * ActivityLogger.compact() so it can be shared between desktop and iOS bridge.
 */

import { compactActivityLogContent } from '../storage/activity-logger.js';

describe('compactActivityLogContent', () => {
  it('should return null when content is under maxEntries', () => {
    const lines = Array.from({ length: 50 }, (_, i) => `note|note-${i}|${i}`);
    const content = lines.join('\n') + '\n';

    const result = compactActivityLogContent(content, 100);
    expect(result).toBeNull();
  });

  it('should return null for empty content', () => {
    expect(compactActivityLogContent('', 100)).toBeNull();
    expect(compactActivityLogContent('\n', 100)).toBeNull();
  });

  it('should deduplicate entries keeping last per (itemtype, itemid)', () => {
    const lines = [
      'note|note-1|1',
      'note|note-2|1',
      'note|note-1|5', // duplicate of note-1, should keep this one
      'note|note-3|1',
      'note|note-2|10', // duplicate of note-2, should keep this one
    ];
    const content = lines.join('\n') + '\n';

    // maxEntries=3 so it will compact (5 > 3)
    const result = compactActivityLogContent(content, 3);
    expect(result).not.toBeNull();

    const compactedLines = result!.compacted.split('\n').filter((l) => l.length > 0);

    // 3 unique items, all fit in maxEntries=3
    expect(compactedLines).toHaveLength(3);

    // Chronological order by original line number of the kept entry:
    // note-1 last at line 2, note-3 at line 3, note-2 last at line 4
    expect(compactedLines[0]).toBe('note|note-1|5');
    expect(compactedLines[1]).toBe('note|note-3|1');
    expect(compactedLines[2]).toBe('note|note-2|10');

    expect(result!.lineCount).toBe(3);
  });

  it('should preserve chronological order after deduplication', () => {
    // Items interleaved with updates
    const lines = [
      'note|a|1',
      'task|b|1',
      'note|c|1',
      'note|a|2', // update a
      'task|d|1',
      'task|b|2', // update b
    ];
    const content = lines.join('\n') + '\n';

    const result = compactActivityLogContent(content, 3);
    expect(result).not.toBeNull();

    const compactedLines = result!.compacted.split('\n').filter((l) => l.length > 0);

    // 4 unique items trimmed to 3 (last 3 by line number):
    // note|c at line 2, note|a at line 3, task|d at line 4, task|b at line 5
    // Keep last 3: note|a at line 3, task|d at line 4, task|b at line 5
    expect(compactedLines).toHaveLength(3);
    expect(compactedLines[0]).toBe('note|a|2');
    expect(compactedLines[1]).toBe('task|d|1');
    expect(compactedLines[2]).toBe('task|b|2');
  });

  it('should trim to maxEntries after deduplication', () => {
    // 200 entries for 150 unique items, trim to 100
    const lines: string[] = [];
    for (let i = 0; i < 150; i++) {
      lines.push(`note|note-${i}|${i}`);
    }
    // 50 duplicates of first 50 items
    for (let i = 0; i < 50; i++) {
      lines.push(`note|note-${i}|${200 + i}`);
    }
    const content = lines.join('\n') + '\n';

    const result = compactActivityLogContent(content, 100);
    expect(result).not.toBeNull();
    expect(result!.lineCount).toBe(100);

    const compactedLines = result!.compacted.split('\n').filter((l) => l.length > 0);
    expect(compactedLines).toHaveLength(100);
  });

  it('should handle mixed old and new format entries', () => {
    const lines = [
      'note-old-1|some-profile|1', // old format
      'note-old-2|some-profile|2', // old format
      'note|note-new-1|1', // new format
      'task|task-1|1', // new format
      'note-old-1|some-profile|5', // old format duplicate
    ];
    const content = lines.join('\n') + '\n';

    const result = compactActivityLogContent(content, 3);
    expect(result).not.toBeNull();

    const compactedLines = result!.compacted.split('\n').filter((l) => l.length > 0);

    // 4 unique items, trimmed to 3:
    // note-old-2 at line 1, note-new-1 at line 2, task-1 at line 3, note-old-1 at line 4
    // Keep last 3: note-new-1, task-1, note-old-1
    expect(compactedLines).toHaveLength(3);
    expect(compactedLines[0]).toBe('note|note-new-1|1');
    expect(compactedLines[1]).toBe('task|task-1|1');
    expect(compactedLines[2]).toBe('note-old-1|some-profile|5');
  });

  it('should handle all item types', () => {
    const lines = [
      'note|n1|1',
      'task|t1|1',
      'folder|0|1',
      'project|0|1',
      'media-note|n1|1',
      'media-task|t1|1',
      // Duplicates
      'note|n1|2',
      'task|t1|2',
    ];
    const content = lines.join('\n') + '\n';

    const result = compactActivityLogContent(content, 5);
    expect(result).not.toBeNull();

    const compactedLines = result!.compacted.split('\n').filter((l) => l.length > 0);

    // 6 unique (itemtype, itemid) pairs: note|n1, task|t1, folder|0, project|0, media-note|n1, media-task|t1
    // After dedup: 6 unique items, trimmed to 5
    expect(compactedLines).toHaveLength(5);
  });

  it('should skip malformed lines', () => {
    const lines = [
      'note|n1|1',
      'malformed_line', // only 1 part
      'two|parts', // only 2 parts
      'note|n2|2',
      'note|n3|3',
      'note|n4|4',
    ];
    const content = lines.join('\n') + '\n';

    const result = compactActivityLogContent(content, 3);
    expect(result).not.toBeNull();

    const compactedLines = result!.compacted.split('\n').filter((l) => l.length > 0);

    // 4 valid entries (malformed skipped), trimmed to 3
    expect(compactedLines).toHaveLength(3);
    // Last 3 valid entries: n2, n3, n4
    expect(compactedLines[0]).toBe('note|n2|2');
    expect(compactedLines[1]).toBe('note|n3|3');
    expect(compactedLines[2]).toBe('note|n4|4');
  });

  it('should handle content without trailing newline', () => {
    const content = 'note|n1|1\nnote|n2|2\nnote|n3|3\nnote|n4|4';

    const result = compactActivityLogContent(content, 2);
    expect(result).not.toBeNull();
    expect(result!.lineCount).toBe(2);
  });
});
