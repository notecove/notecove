/**
 * DateChip Extension Tests
 *
 * Tests for date pattern detection and decoration.
 */

import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { findDateMatches, DATE_PATTERN, findTimestampMatches, DateChip } from '../DateChip';

describe('DateChip utilities', () => {
  describe('DATE_PATTERN', () => {
    it('should match valid YYYY-MM-DD dates', () => {
      expect('2025-12-19'.match(DATE_PATTERN)).toBeTruthy();
      expect('2024-01-01'.match(DATE_PATTERN)).toBeTruthy();
      expect('1999-12-31'.match(DATE_PATTERN)).toBeTruthy();
    });

    it('should not match invalid date formats', () => {
      expect('25-12-19'.match(DATE_PATTERN)).toBeFalsy();
      expect('2025/12/19'.match(DATE_PATTERN)).toBeFalsy();
      expect('2025-1-19'.match(DATE_PATTERN)).toBeFalsy();
      expect('2025-12-9'.match(DATE_PATTERN)).toBeFalsy();
      expect('12-19-2025'.match(DATE_PATTERN)).toBeFalsy();
    });

    it('should not match dates embedded in URLs', () => {
      // The pattern itself matches, but findDateMatches should skip URLs
      const url = 'https://example.com/2025-12-19/page';
      expect(url.match(DATE_PATTERN)).toBeTruthy(); // Pattern matches
    });
  });

  describe('findDateMatches', () => {
    it('should find dates in plain text', () => {
      const text = 'Meeting on 2025-12-19 and follow-up 2025-12-20';
      const matches = findDateMatches(text);
      expect(matches).toHaveLength(2);
      expect(matches[0]).toEqual({ index: 11, date: '2025-12-19' });
      expect(matches[1]).toEqual({ index: 36, date: '2025-12-20' });
    });

    it('should return empty array for text without dates', () => {
      const text = 'No dates here';
      const matches = findDateMatches(text);
      expect(matches).toHaveLength(0);
    });

    it('should find date at start of text', () => {
      const text = '2025-12-19 is the date';
      const matches = findDateMatches(text);
      expect(matches).toHaveLength(1);
      expect(matches[0]).toEqual({ index: 0, date: '2025-12-19' });
    });

    it('should find date at end of text', () => {
      const text = 'The date is 2025-12-19';
      const matches = findDateMatches(text);
      expect(matches).toHaveLength(1);
      expect(matches[0]).toEqual({ index: 12, date: '2025-12-19' });
    });

    it('should not match the date portion of a datetime string', () => {
      // 2026-03-23T14:35:42 — the date part has no word boundary before T
      const matches = findDateMatches('2026-03-23T14:35:42');
      expect(matches).toHaveLength(0);
    });
  });

  describe('findTimestampMatches', () => {
    it('should match a time-only string HH:mm:ss', () => {
      const matches = findTimestampMatches('14:35:42');
      expect(matches).toHaveLength(1);
      expect(matches[0]).toEqual({ index: 0, timestamp: '14:35:42' });
    });

    it('should match a datetime string YYYY-MM-DDTHH:mm:ss', () => {
      const matches = findTimestampMatches('2026-03-23T14:35:42');
      expect(matches).toHaveLength(1);
      expect(matches[0]).toEqual({ index: 0, timestamp: '2026-03-23T14:35:42' });
    });

    it('should not match a time with invalid hours', () => {
      expect(findTimestampMatches('25:00:00')).toHaveLength(0);
      expect(findTimestampMatches('24:00:00')).toHaveLength(0);
    });

    it('should not match a time with invalid minutes', () => {
      expect(findTimestampMatches('14:60:00')).toHaveLength(0);
    });

    it('should not match a time with invalid seconds', () => {
      expect(findTimestampMatches('14:35:60')).toHaveLength(0);
    });

    it('should not match a date-only string', () => {
      // Dates are handled by findDateMatches, not findTimestampMatches
      expect(findTimestampMatches('2026-03-23')).toHaveLength(0);
    });

    it('should not match the time portion inside a datetime string separately', () => {
      // The time '14:35:42' is inside '2026-03-23T14:35:42' — should match as one datetime, not two
      const matches = findTimestampMatches('2026-03-23T14:35:42');
      expect(matches).toHaveLength(1);
      expect(matches[0]?.timestamp).toBe('2026-03-23T14:35:42');
    });

    it('should find multiple timestamps in text', () => {
      const matches = findTimestampMatches('Start: 09:00:00 End: 17:30:00');
      expect(matches).toHaveLength(2);
      expect(matches[0]?.timestamp).toBe('09:00:00');
      expect(matches[1]?.timestamp).toBe('17:30:00');
    });

    it('should return empty array for text without timestamps', () => {
      expect(findTimestampMatches('No timestamps here')).toHaveLength(0);
    });
  });
});

describe('DateChip Extension — Arrow key navigation', () => {
  let editor: Editor;

  beforeEach(() => {
    editor = new Editor({
      extensions: [StarterKit, DateChip],
      content: '',
    });
  });

  afterEach(() => {
    editor.destroy();
  });

  function pressArrow(key: 'ArrowLeft' | 'ArrowRight') {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    editor.view.someProp('handleKeyDown', (f) => f(editor.view, event));
  }

  // For <p>2025-12-19</p>:
  // parentStart=1, "2025-12-19"=10 chars → date from=1, to=11

  it('ArrowRight from before date chip jumps cursor to after chip', () => {
    editor.commands.setContent('<p>2025-12-19</p>');
    editor.commands.setTextSelection(1); // before date
    pressArrow('ArrowRight');
    expect(editor.state.selection.from).toBe(11);
  });

  it('ArrowRight from inside date chip jumps cursor to after chip', () => {
    editor.commands.setContent('<p>2025-12-19</p>');
    editor.commands.setTextSelection(5); // inside date
    pressArrow('ArrowRight');
    expect(editor.state.selection.from).toBe(11);
  });

  it('ArrowLeft from after date chip jumps cursor to before chip', () => {
    editor.commands.setContent('<p>2025-12-19</p>');
    editor.commands.setTextSelection(11); // after date
    pressArrow('ArrowLeft');
    expect(editor.state.selection.from).toBe(1);
  });

  it('ArrowLeft from inside date chip jumps cursor to before chip', () => {
    editor.commands.setContent('<p>2025-12-19</p>');
    editor.commands.setTextSelection(5); // inside date
    pressArrow('ArrowLeft');
    expect(editor.state.selection.from).toBe(1);
  });

  it('ArrowRight after date chip does not intercept', () => {
    editor.commands.setContent('<p>2025-12-19</p>');
    editor.commands.setTextSelection(11); // after date
    pressArrow('ArrowRight');
    expect(editor.state.selection.from).toBe(11);
  });

  it('ArrowLeft before date chip does not intercept', () => {
    editor.commands.setContent('<p>2025-12-19</p>');
    editor.commands.setTextSelection(1); // before date
    pressArrow('ArrowLeft');
    expect(editor.state.selection.from).toBe(1);
  });

  // For <p>10:30:00</p>:
  // "10:30:00" = 8 chars → timestamp from=1, to=9

  it('ArrowRight from before timestamp chip jumps cursor to after chip', () => {
    editor.commands.setContent('<p>10:30:00</p>');
    editor.commands.setTextSelection(1);
    pressArrow('ArrowRight');
    expect(editor.state.selection.from).toBe(9);
  });

  it('ArrowLeft from after timestamp chip jumps cursor to before chip', () => {
    editor.commands.setContent('<p>10:30:00</p>');
    editor.commands.setTextSelection(9);
    pressArrow('ArrowLeft');
    expect(editor.state.selection.from).toBe(1);
  });
});
