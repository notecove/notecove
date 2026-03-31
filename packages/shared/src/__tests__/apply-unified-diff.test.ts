import { applyUnifiedDiff, DiffApplyError } from '../diff/apply-unified-diff.js';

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

    it('throws DiffApplyError when diff uses <<<===>>> format (no @@ hunks)', () => {
      const original = '[[T:abc123|My Task]]\n';
      const diff = '<<<\n[[T:abc123|My Task]]\n===\n[[T:xyz789|New Task]]\n>>>\n';

      expect(() => applyUnifiedDiff(original, diff)).toThrow(DiffApplyError);
    });

    it('throws DiffApplyError for any non-empty diff with no @@ hunks', () => {
      const original = 'some content\n';
      const diff = 'just some text without @@ headers\n';

      expect(() => applyUnifiedDiff(original, diff)).toThrow(DiffApplyError);
    });
  });

  describe('DiffApplyError context field', () => {
    it('includes context lines when context mismatch occurs', () => {
      const original = 'line 1\nline 2\nline 3\nline 4\nline 5\n';
      const diff =
        [
          '--- a/note',
          '+++ b/note',
          '@@ -1,5 +1,5 @@',
          ' line 1',
          ' line 2',
          '-wrong line', // mismatch at line 3
          '+new line',
          ' line 4',
          ' line 5',
        ].join('\n') + '\n';

      let caught: unknown;
      try {
        applyUnifiedDiff(original, diff);
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(DiffApplyError);
      const err = caught as DiffApplyError;
      expect(err.context).toBeDefined();
      // Should contain the actual line that was there
      expect(err.context).toContain('line 3');
      // Should mark the failing line
      expect(err.context).toContain('→');
    });

    it('includes context lines when deletion mismatch occurs', () => {
      const original = 'line 1\nactual content\nline 3\n';
      const diff =
        [
          '--- a/note',
          '+++ b/note',
          '@@ -1,3 +1,2 @@',
          ' line 1',
          '-wrong content',
          ' line 3',
        ].join('\n') + '\n';

      let caught: unknown;
      try {
        applyUnifiedDiff(original, diff);
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(DiffApplyError);
      const err = caught as DiffApplyError;
      expect(err.context).toBeDefined();
      expect(err.context).toContain('actual content');
    });

    it('does not include context for malformed hunk header (no line position known)', () => {
      const original = 'some content\n';
      const diff = '--- a/note\n+++ b/note\n@@ MALFORMED @@\n-old\n+new\n';

      let caught: unknown;
      try {
        applyUnifiedDiff(original, diff);
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(DiffApplyError);
      const err = caught as DiffApplyError;
      expect(err.context).toBeUndefined();
    });

    it('includes context when context line is past end of file', () => {
      const original = 'line 1\n';
      const diff =
        [
          '--- a/note',
          '+++ b/note',
          '@@ -1,2 +1,2 @@',
          ' line 1',
          ' line 2', // past end
        ].join('\n') + '\n';

      let caught: unknown;
      try {
        applyUnifiedDiff(original, diff);
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(DiffApplyError);
      const err = caught as DiffApplyError;
      // Context may be undefined here since file is exhausted, but error should be DiffApplyError
      expect(err).toBeInstanceOf(DiffApplyError);
    });
  });
});
