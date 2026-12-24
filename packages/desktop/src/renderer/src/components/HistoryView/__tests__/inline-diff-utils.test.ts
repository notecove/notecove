/**
 * Tests for word-level inline diff utilities.
 *
 * Covers:
 * - computeLineDiff: line-level LCS (regression)
 * - computeWordDiff: word-level diffing
 * - enrichDiffSegments: pairing adjacent delete+insert into modified segments
 */

import {
  computeLineDiff,
  computeWordDiff,
  enrichDiffSegments,
  type LineDiffSegment,
  type EnrichedDiffSegment,
} from '../inline-diff-utils';

// ---------------------------------------------------------------------------
// computeLineDiff
// ---------------------------------------------------------------------------

describe('computeLineDiff', () => {
  it('returns a single equal segment for identical inputs', () => {
    const result = computeLineDiff(['a', 'b', 'c'], ['a', 'b', 'c']);
    expect(result).toEqual([{ type: 'equal', lines: ['a', 'b', 'c'] }]);
  });

  it('detects a pure insertion', () => {
    const result = computeLineDiff(['a', 'c'], ['a', 'b', 'c']);
    expect(result).toEqual([
      { type: 'equal', lines: ['a'] },
      { type: 'insert', lines: ['b'] },
      { type: 'equal', lines: ['c'] },
    ]);
  });

  it('detects a pure deletion', () => {
    const result = computeLineDiff(['a', 'b', 'c'], ['a', 'c']);
    expect(result).toEqual([
      { type: 'equal', lines: ['a'] },
      { type: 'delete', lines: ['b'] },
      { type: 'equal', lines: ['c'] },
    ]);
  });

  it('detects a replacement (delete followed by insert)', () => {
    const result = computeLineDiff(['a', 'old', 'c'], ['a', 'new', 'c']);
    expect(result).toEqual([
      { type: 'equal', lines: ['a'] },
      { type: 'delete', lines: ['old'] },
      { type: 'insert', lines: ['new'] },
      { type: 'equal', lines: ['c'] },
    ]);
  });

  it('handles empty inputs', () => {
    expect(computeLineDiff([], [])).toEqual([]);
    expect(computeLineDiff([], ['a'])).toEqual([{ type: 'insert', lines: ['a'] }]);
    expect(computeLineDiff(['a'], [])).toEqual([{ type: 'delete', lines: ['a'] }]);
  });
});

// ---------------------------------------------------------------------------
// computeWordDiff
// ---------------------------------------------------------------------------

describe('computeWordDiff', () => {
  it('returns a single equal token for identical strings', () => {
    const result = computeWordDiff('hello world', 'hello world');
    expect(result).toEqual([{ type: 'equal', text: 'hello world' }]);
  });

  it('detects a word insertion', () => {
    const result = computeWordDiff('hello world', 'hello beautiful world');
    const types = result.map((t) => t.type);
    expect(types).toContain('insert');
    const inserted = result.filter((t) => t.type === 'insert').map((t) => t.text);
    expect(inserted.join('')).toContain('beautiful');
  });

  it('detects a word deletion', () => {
    const result = computeWordDiff('hello beautiful world', 'hello world');
    const deleted = result.filter((t) => t.type === 'delete').map((t) => t.text);
    expect(deleted.join('')).toContain('beautiful');
  });

  it('detects a word replacement', () => {
    const result = computeWordDiff('the quick brown fox', 'the slow red fox');
    const types = result.map((t) => t.type);
    expect(types).toContain('delete');
    expect(types).toContain('insert');
  });

  it('handles empty strings', () => {
    const result = computeWordDiff('', 'hello');
    expect(result).toEqual([{ type: 'insert', text: 'hello' }]);
  });
});

// ---------------------------------------------------------------------------
// enrichDiffSegments
// ---------------------------------------------------------------------------

describe('full pipeline: computeLineDiff → enrichDiffSegments', () => {
  it('produces modified segments for realistic ProseMirror markdown', () => {
    // ProseMirror markdown typically has blank lines between paragraphs
    const mdA = 'First paragraph\n\nThe quick brown fox jumps over the lazy dog\n\nThird paragraph';
    const mdB = 'First paragraph\n\nThe slow red fox jumps over the lazy dog\n\nThird paragraph';

    const lineSegs = computeLineDiff(mdA.split('\n'), mdB.split('\n'));
    const enriched = enrichDiffSegments(lineSegs);

    // Should have at least one 'modified' segment
    const modified = enriched.filter((s) => s.kind === 'modified');
    expect(modified.length).toBeGreaterThan(0);

    // The modified segment should have word-level tokens
    const mod = modified[0] as Extract<EnrichedDiffSegment, { kind: 'modified' }>;
    const deleteTokens = mod.tokens.filter((t) => t.type === 'delete');
    const insertTokens = mod.tokens.filter((t) => t.type === 'insert');
    expect(deleteTokens.length).toBeGreaterThan(0);
    expect(insertTokens.length).toBeGreaterThan(0);
  });

  it('produces modified segments for single-line changes without blank lines', () => {
    const mdA = 'hello world';
    const mdB = 'hello beautiful world';

    const lineSegs = computeLineDiff(mdA.split('\n'), mdB.split('\n'));
    const enriched = enrichDiffSegments(lineSegs);

    const modified = enriched.filter((s) => s.kind === 'modified');
    expect(modified.length).toBeGreaterThan(0);
  });
});

describe('enrichDiffSegments', () => {
  it('passes through equal segments unchanged', () => {
    const input: LineDiffSegment[] = [{ type: 'equal', lines: ['a', 'b'] }];
    const result = enrichDiffSegments(input);
    expect(result).toEqual([{ kind: 'equal', lines: ['a', 'b'] }]);
  });

  it('passes through standalone delete segments', () => {
    const input: LineDiffSegment[] = [{ type: 'delete', lines: ['removed'] }];
    const result = enrichDiffSegments(input);
    expect(result).toEqual([{ kind: 'delete', lines: ['removed'] }]);
  });

  it('passes through standalone insert segments', () => {
    const input: LineDiffSegment[] = [{ type: 'insert', lines: ['added'] }];
    const result = enrichDiffSegments(input);
    expect(result).toEqual([{ kind: 'insert', lines: ['added'] }]);
  });

  it('pairs adjacent delete+insert into a modified segment with word tokens', () => {
    const input: LineDiffSegment[] = [
      { type: 'delete', lines: ['the quick brown fox'] },
      { type: 'insert', lines: ['the slow red fox'] },
    ];
    const result = enrichDiffSegments(input);

    expect(result).toHaveLength(1);
    expect(result[0]).toHaveProperty('kind', 'modified');
    const modified = result[0] as Extract<EnrichedDiffSegment, { kind: 'modified' }>;
    const types = modified.tokens.map((t) => t.type);
    expect(types).toContain('equal');
    expect(types).toContain('delete');
    expect(types).toContain('insert');

    // "the " should be equal, "quick brown" deleted, "slow red" inserted, " fox" equal
    const equalText = modified.tokens
      .filter((t) => t.type === 'equal')
      .map((t) => t.text)
      .join('');
    expect(equalText).toContain('the');
    expect(equalText).toContain('fox');
  });

  it('does NOT pair insert+delete (only delete+insert)', () => {
    const input: LineDiffSegment[] = [
      { type: 'insert', lines: ['added'] },
      { type: 'delete', lines: ['removed'] },
    ];
    const result = enrichDiffSegments(input);
    expect(result).toEqual([
      { kind: 'insert', lines: ['added'] },
      { kind: 'delete', lines: ['removed'] },
    ]);
  });

  it('handles mixed segments with modification in the middle', () => {
    const input: LineDiffSegment[] = [
      { type: 'equal', lines: ['header'] },
      { type: 'delete', lines: ['old line'] },
      { type: 'insert', lines: ['new line'] },
      { type: 'equal', lines: ['footer'] },
    ];
    const result = enrichDiffSegments(input);

    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ kind: 'equal', lines: ['header'] });
    expect(result[1]).toHaveProperty('kind', 'modified');
    expect(result[2]).toEqual({ kind: 'equal', lines: ['footer'] });
  });

  it('handles multi-line modification pairs', () => {
    const input: LineDiffSegment[] = [
      { type: 'delete', lines: ['line one old', 'line two old'] },
      { type: 'insert', lines: ['line one new', 'line two new'] },
    ];
    const result = enrichDiffSegments(input);

    expect(result).toHaveLength(1);
    const modified = result[0] as Extract<EnrichedDiffSegment, { kind: 'modified' }>;
    expect(modified.kind).toBe('modified');
    // The joined text should have been diffed
    const allText = modified.tokens.map((t) => t.text).join('');
    expect(allText).toContain('line one');
    expect(allText).toContain('line two');
  });
});
