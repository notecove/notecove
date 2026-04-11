/**
 * Reciprocal Rank Fusion (RRF) Tests
 *
 * Tests for the hybrid scoring function that combines BM25 and semantic
 * search results into a single ranked list.
 */

import { fuseResults, type RankedItem } from '../rrf-scoring';

describe('fuseResults (Reciprocal Rank Fusion)', () => {
  it('should combine two disjoint lists into one ranked list', () => {
    const bm25: RankedItem[] = [
      { id: 'a', rank: 1 },
      { id: 'b', rank: 2 },
    ];
    const semantic: RankedItem[] = [
      { id: 'c', rank: 1 },
      { id: 'd', rank: 2 },
    ];

    const result = fuseResults(bm25, semantic);

    // All four items should appear
    expect(result).toHaveLength(4);
    const ids = result.map((r) => r.id);
    expect(ids).toContain('a');
    expect(ids).toContain('b');
    expect(ids).toContain('c');
    expect(ids).toContain('d');
  });

  it('should rank items appearing in both lists higher than single-list items', () => {
    const bm25: RankedItem[] = [
      { id: 'both', rank: 1 },
      { id: 'bm25-only', rank: 2 },
    ];
    const semantic: RankedItem[] = [
      { id: 'both', rank: 1 },
      { id: 'semantic-only', rank: 2 },
    ];

    const result = fuseResults(bm25, semantic);

    // 'both' should be ranked first since it appears in both lists
    expect(result[0]!.id).toBe('both');
  });

  it('should produce higher scores for lower rank positions', () => {
    const bm25: RankedItem[] = [
      { id: 'first', rank: 1 },
      { id: 'second', rank: 2 },
      { id: 'third', rank: 3 },
    ];
    const semantic: RankedItem[] = [];

    const result = fuseResults(bm25, semantic);

    expect(result[0]!.id).toBe('first');
    expect(result[1]!.id).toBe('second');
    expect(result[2]!.id).toBe('third');
    expect(result[0]!.score).toBeGreaterThan(result[1]!.score);
    expect(result[1]!.score).toBeGreaterThan(result[2]!.score);
  });

  it('should handle empty inputs', () => {
    expect(fuseResults([], [])).toHaveLength(0);
    expect(fuseResults([{ id: 'a', rank: 1 }], [])).toHaveLength(1);
    expect(fuseResults([], [{ id: 'a', rank: 1 }])).toHaveLength(1);
  });

  it('should respect the limit parameter', () => {
    const bm25: RankedItem[] = Array.from({ length: 20 }, (_, i) => ({
      id: `bm25-${i}`,
      rank: i + 1,
    }));
    const semantic: RankedItem[] = Array.from({ length: 20 }, (_, i) => ({
      id: `sem-${i}`,
      rank: i + 1,
    }));

    const result = fuseResults(bm25, semantic, 10);
    expect(result).toHaveLength(10);
  });

  it('should use custom k parameter for rank smoothing', () => {
    const bm25: RankedItem[] = [{ id: 'a', rank: 1 }];
    const semantic: RankedItem[] = [];

    // With default k=60: score = 1/(60+1) ≈ 0.01639
    const resultDefault = fuseResults(bm25, semantic);
    // With k=1: score = 1/(1+1) = 0.5
    const resultSmallK = fuseResults(bm25, semantic, undefined, 1);

    expect(resultSmallK[0]!.score).toBeGreaterThan(resultDefault[0]!.score);
  });

  it('should handle duplicate IDs within a single list gracefully', () => {
    // If somehow the same ID appears twice in one list, it should still work
    const bm25: RankedItem[] = [
      { id: 'a', rank: 1 },
      { id: 'a', rank: 2 }, // duplicate
    ];
    const semantic: RankedItem[] = [];

    const result = fuseResults(bm25, semantic);
    // Should use the best (first/lowest) rank for the duplicate
    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe('a');
  });
});
