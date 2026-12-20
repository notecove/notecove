import {
  findTicketSlugCandidates,
  decideTicketAutolink,
  autolinkTicketSlugsInMarkdown,
} from '../ticket-autolink.js';
import type { SlugResolutionResult } from '../task-slug.js';

describe('ticket-autolink', () => {
  describe('findTicketSlugCandidates', () => {
    const knownPrefixes = new Set(['foo', 'bar', 'clau', 'note']);

    it('finds a candidate with a known project prefix and 3+ char partial id', () => {
      const results = findTicketSlugCandidates('see FOO-abc for details', knownPrefixes);
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        raw: 'FOO-abc',
        projectSlugPrefix: 'foo',
        partialId: 'abc',
        from: 4,
        to: 11,
      });
    });

    it('matches the project prefix case-insensitively', () => {
      const results = findTicketSlugCandidates('ping foo-abc123 now', knownPrefixes);
      expect(results).toHaveLength(1);
      expect(results[0]?.projectSlugPrefix).toBe('foo');
    });

    it('ignores unknown project prefixes', () => {
      const results = findTicketSlugCandidates('see ZZZ-abc for details', knownPrefixes);
      expect(results).toHaveLength(0);
    });

    it('requires at least 3 chars after the hyphen to become a candidate', () => {
      const results = findTicketSlugCandidates('see FOO-ab for details', knownPrefixes);
      expect(results).toHaveLength(0);
    });

    it('accepts exactly 3 chars after the hyphen', () => {
      const results = findTicketSlugCandidates('see FOO-abc for details', knownPrefixes);
      expect(results).toHaveLength(1);
    });

    it('excludes ambiguous Crockford base32 letters i, l, o, u from the partial id', () => {
      // "abi" contains 'i', which is not a valid Crockford base32 char - it should not
      // be picked up past the point the invalid character appears. Since 'ab' alone is
      // too short (<3 chars), no candidate should be found at all here.
      const results = findTicketSlugCandidates('see FOO-abi for details', knownPrefixes);
      expect(results).toHaveLength(0);
    });

    it('does not match ordinary hyphenated prose words', () => {
      const results = findTicketSlugCandidates(
        'this is a well-formed state-of-the-art plan',
        knownPrefixes
      );
      expect(results).toHaveLength(0);
    });

    it('does not match text already inside [[...]] bracket syntax', () => {
      const results = findTicketSlugCandidates('[[T:someid|FOO-abc fix bug]]', knownPrefixes);
      expect(results).toHaveLength(0);
    });

    it('finds multiple candidates in the same text', () => {
      const results = findTicketSlugCandidates('FOO-abc and BAR-xyz999 are related', knownPrefixes);
      expect(results).toHaveLength(2);
      expect(results.map((r) => r.raw)).toEqual(['FOO-abc', 'BAR-xyz999']);
    });

    it('requires a word boundary before the project prefix', () => {
      const results = findTicketSlugCandidates('xFOO-abc should not match', knownPrefixes);
      expect(results).toHaveLength(0);
    });

    it('requires a word boundary after the partial id', () => {
      const results = findTicketSlugCandidates(
        'FOO-abcdef123 is fine but FOO-abcZZZ is one token',
        knownPrefixes
      );
      // FOO-abcZZZ: ZZZ contains only valid base32 chars too, so the whole run "abczzz" is
      // the partial id - this is still a single valid candidate, just a longer one.
      expect(results).toHaveLength(2);
    });

    it('returns no candidates for empty text', () => {
      expect(findTicketSlugCandidates('', knownPrefixes)).toEqual([]);
    });

    it('returns no candidates when there are no known prefixes', () => {
      expect(findTicketSlugCandidates('FOO-abc', new Set())).toEqual([]);
    });
  });

  describe('decideTicketAutolink', () => {
    it('returns none for zero matches', () => {
      expect(decideTicketAutolink(0)).toBe('none');
    });

    it('returns auto-link for exactly one match', () => {
      expect(decideTicketAutolink(1)).toBe('auto-link');
    });

    it('returns ambiguous for two or more matches', () => {
      expect(decideTicketAutolink(2)).toBe('ambiguous');
      expect(decideTicketAutolink(5)).toBe('ambiguous');
    });
  });

  describe('autolinkTicketSlugsInMarkdown', () => {
    const knownPrefixes = new Set(['foo']);

    function exactMatch(taskId: string, title: string): SlugResolutionResult {
      return {
        type: 'exact',
        matches: [{ taskId, title, slug: `FOO-${taskId}` as never }],
      };
    }

    const ambiguous: SlugResolutionResult = {
      type: 'ambiguous',
      matches: [
        { taskId: 'task-1', title: 'One', slug: 'FOO-abc1' as never },
        { taskId: 'task-2', title: 'Two', slug: 'FOO-abc2' as never },
      ],
    };

    const notFound: SlugResolutionResult = { type: 'not_found', matches: [] };

    it('replaces a candidate with exactly one match with [[T:id|title]] syntax', async () => {
      const resolve = jest.fn().mockResolvedValue(exactMatch('task-123', 'Fix the bug'));
      const result = await autolinkTicketSlugsInMarkdown(
        'please see FOO-abc for details',
        knownPrefixes,
        resolve
      );
      expect(result).toBe('please see [[T:task-123|Fix the bug]] for details');
      expect(resolve).toHaveBeenCalledWith('foo', 'abc');
    });

    it('leaves ambiguous candidates untouched', async () => {
      const resolve = jest.fn().mockResolvedValue(ambiguous);
      const result = await autolinkTicketSlugsInMarkdown(
        'please see FOO-abc for details',
        knownPrefixes,
        resolve
      );
      expect(result).toBe('please see FOO-abc for details');
    });

    it('leaves not-found candidates untouched', async () => {
      const resolve = jest.fn().mockResolvedValue(notFound);
      const result = await autolinkTicketSlugsInMarkdown(
        'please see FOO-abc for details',
        knownPrefixes,
        resolve
      );
      expect(result).toBe('please see FOO-abc for details');
    });

    it('converts multiple candidates without corrupting offsets', async () => {
      const resolve = jest
        .fn()
        .mockImplementation((_prefix: string, partialId: string) =>
          Promise.resolve(exactMatch(`task-${partialId}`, `Title ${partialId}`))
        );
      const result = await autolinkTicketSlugsInMarkdown(
        'FOO-aaa and then FOO-bbbbbb later',
        knownPrefixes,
        resolve
      );
      expect(result).toBe('[[T:task-aaa|Title aaa]] and then [[T:task-bbbbbb|Title bbbbbb]] later');
    });

    it('does not scan inside inline code spans', async () => {
      const resolve = jest.fn();
      const result = await autolinkTicketSlugsInMarkdown(
        'see `FOO-abc` in code',
        knownPrefixes,
        resolve
      );
      expect(result).toBe('see `FOO-abc` in code');
      expect(resolve).not.toHaveBeenCalled();
    });

    it('does not scan inside fenced code blocks', async () => {
      const resolve = jest.fn();
      const text = 'intro\n\n```\nFOO-abc\n```\n\noutro';
      const result = await autolinkTicketSlugsInMarkdown(text, knownPrefixes, resolve);
      expect(result).toBe(text);
      expect(resolve).not.toHaveBeenCalled();
    });

    it('returns the original text unchanged when there are no candidates', async () => {
      const resolve = jest.fn();
      const result = await autolinkTicketSlugsInMarkdown(
        'nothing to see here',
        knownPrefixes,
        resolve
      );
      expect(result).toBe('nothing to see here');
      expect(resolve).not.toHaveBeenCalled();
    });
  });
});
