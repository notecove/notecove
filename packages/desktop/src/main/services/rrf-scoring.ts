/**
 * Reciprocal Rank Fusion (RRF)
 *
 * Combines multiple ranked result lists into a single merged ranking.
 * Formula: RRF_score(d) = Σ 1 / (k + rank_i(d))
 * where k is a smoothing constant (default 60, per the original paper).
 */

export interface RankedItem {
  id: string;
  rank: number;
}

export interface FusedResult {
  id: string;
  score: number;
}

/**
 * Fuse two ranked lists using Reciprocal Rank Fusion.
 *
 * @param listA - First ranked list (e.g., BM25 results)
 * @param listB - Second ranked list (e.g., semantic results)
 * @param limit - Maximum number of results to return
 * @param k - Smoothing constant (default 60)
 */
export function fuseResults(
  listA: RankedItem[],
  listB: RankedItem[],
  limit?: number,
  k = 60
): FusedResult[] {
  const scores = new Map<string, number>();

  for (const list of [listA, listB]) {
    const seen = new Set<string>();
    for (const item of list) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      scores.set(item.id, (scores.get(item.id) ?? 0) + 1 / (k + item.rank));
    }
  }

  const results: FusedResult[] = Array.from(scores.entries()).map(([id, score]) => ({
    id,
    score,
  }));

  results.sort((a, b) => b.score - a.score);

  if (limit !== undefined) {
    return results.slice(0, limit);
  }
  return results;
}
