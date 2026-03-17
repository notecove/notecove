import { applyUnifiedDiff } from '../diff/apply-unified-diff.js';

describe('applyUnifiedDiff', () => {
  describe('happy path', () => {
    it('applies a simple single-line replacement', () => {
      const original = 'line one\nold line\nlast line\n';
      const diff =
        [
          '--- a/note',
          '+++ b/note',
          '@@ -1,3 +1,3 @@',
          ' line one',
          '-old line',
          '+new line',
          ' last line',
        ].join('\n') + '\n';

      expect(applyUnifiedDiff(original, diff)).toBe('line one\nnew line\nlast line\n');
    });

    it('inserts new lines', () => {
      const original = 'line one\nlast line\n';
      const diff =
        [
          '--- a/note',
          '+++ b/note',
          '@@ -1,2 +1,3 @@',
          ' line one',
          '+inserted line',
          ' last line',
        ].join('\n') + '\n';

      expect(applyUnifiedDiff(original, diff)).toBe('line one\ninserted line\nlast line\n');
    });

    it('deletes lines', () => {
      const original = 'line one\ndelete me\nlast line\n';
      const diff =
        [
          '--- a/note',
          '+++ b/note',
          '@@ -1,3 +1,2 @@',
          ' line one',
          '-delete me',
          ' last line',
        ].join('\n') + '\n';

      expect(applyUnifiedDiff(original, diff)).toBe('line one\nlast line\n');
    });

    it('appends to end of file (no context)', () => {
      const original = 'existing content\n';
      const diff =
        ['--- a/note', '+++ b/note', '@@ -1,1 +1,2 @@', ' existing content', '+new section'].join(
          '\n'
        ) + '\n';

      expect(applyUnifiedDiff(original, diff)).toBe('existing content\nnew section\n');
    });

    it('applies multiple hunks', () => {
      const original = 'line 1\nold A\nline 3\nline 4\nold B\nline 6\n';
      const diff =
        [
          '--- a/note',
          '+++ b/note',
          '@@ -1,3 +1,3 @@',
          ' line 1',
          '-old A',
          '+new A',
          ' line 3',
          '@@ -4,3 +4,3 @@',
          ' line 4',
          '-old B',
          '+new B',
          ' line 6',
        ].join('\n') + '\n';

      expect(applyUnifiedDiff(original, diff)).toBe(
        'line 1\nnew A\nline 3\nline 4\nnew B\nline 6\n'
      );
    });

    it('returns original unchanged when diff is empty (no hunks)', () => {
      const original = 'some content\n';
      const diff = '--- a/note\n+++ b/note\n';

      expect(applyUnifiedDiff(original, diff)).toBe('some content\n');
    });

    it('applies diff to empty file (creating content)', () => {
      const original = '';
      const diff =
        ['--- a/note', '+++ b/note', '@@ -0,0 +1,2 @@', '+line one', '+line two'].join('\n') + '\n';

      expect(applyUnifiedDiff(original, diff)).toBe('line one\nline two\n');
    });

    it('handles file without trailing newline', () => {
      const original = 'line one\nold line';
      const diff =
        ['--- a/note', '+++ b/note', '@@ -1,2 +1,2 @@', ' line one', '-old line', '+new line'].join(
          '\n'
        ) + '\n';

      expect(applyUnifiedDiff(original, diff)).toBe('line one\nnew line');
    });
  });

  describe('failure cases', () => {
    it('throws when context lines do not match', () => {
      const original = 'line one\nactual content\nlast line\n';
      const diff =
        [
          '--- a/note',
          '+++ b/note',
          '@@ -1,3 +1,3 @@',
          ' line one',
          '-wrong context', // context line that doesn't match
          '+new line',
          ' last line',
        ].join('\n') + '\n';

      expect(() => applyUnifiedDiff(original, diff)).toThrow();
    });

    it('throws when deleted lines do not match', () => {
      const original = 'line one\nactual content\nlast line\n';
      const diff =
        [
          '--- a/note',
          '+++ b/note',
          '@@ -1,3 +1,3 @@',
          ' line one',
          '-wrong content', // line doesn't exist as shown
          '+new line',
          ' last line',
        ].join('\n') + '\n';

      expect(() => applyUnifiedDiff(original, diff)).toThrow();
    });

    it('throws when hunk start position is out of range', () => {
      const original = 'only one line\n';
      const diff =
        ['--- a/note', '+++ b/note', '@@ -10,1 +10,1 @@', '-some line', '+new line'].join('\n') +
        '\n';

      expect(() => applyUnifiedDiff(original, diff)).toThrow();
    });
  });
});
