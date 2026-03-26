/**
 * Utilities for word-level inline diff highlighting.
 *
 * Given two markdown strings, produces enriched diff segments that include
 * word-level tokens for modified lines (adjacent delete→insert pairs).
 */

import { diffWords } from 'diff';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface LineDiffSegment {
  type: 'equal' | 'delete' | 'insert';
  lines: string[];
}

export interface WordDiffToken {
  type: 'equal' | 'delete' | 'insert';
  text: string;
}

/**
 * An enriched diff segment that may contain word-level tokens for modifications.
 * - For 'equal', 'delete', and 'insert' segments: same as LineDiffSegment
 * - For 'modified' segments: contains word-level diff tokens
 */
export type EnrichedDiffSegment =
  | { kind: 'equal'; lines: string[] }
  | { kind: 'delete'; lines: string[] }
  | { kind: 'insert'; lines: string[] }
  | { kind: 'modified'; tokens: WordDiffToken[] };

// ---------------------------------------------------------------------------
// Line-level LCS diff
// ---------------------------------------------------------------------------

/**
 * Compute a line-level LCS diff between two sets of lines.
 * Returns segments of equal, deleted, and inserted lines.
 */
export function computeLineDiff(linesA: string[], linesB: string[]): LineDiffSegment[] {
  const m = linesA.length;
  const n = linesB.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (linesA[i] === linesB[j]) {
        dp[i]![j] = (dp[i + 1]?.[j + 1] ?? 0) + 1;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]?.[j] ?? 0, dp[i]?.[j + 1] ?? 0);
      }
    }
  }

  const segments: LineDiffSegment[] = [];
  const push = (type: LineDiffSegment['type'], line: string): void => {
    const last = segments[segments.length - 1];
    if (last?.type === type) {
      last.lines.push(line);
    } else {
      segments.push({ type, lines: [line] });
    }
  };

  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && linesA[i] === linesB[j]) {
      push('equal', linesA[i]!);
      i++;
      j++;
    } else if (i < m && (j >= n || (dp[i]?.[j + 1] ?? 0) <= (dp[i + 1]?.[j] ?? 0))) {
      push('delete', linesA[i]!);
      i++;
    } else {
      push('insert', linesB[j]!);
      j++;
    }
  }
  return segments;
}

// ---------------------------------------------------------------------------
// Word-level diff
// ---------------------------------------------------------------------------

/**
 * Compute word-level diff between two strings.
 */
export function computeWordDiff(oldText: string, newText: string): WordDiffToken[] {
  const changes = diffWords(oldText, newText);
  return changes.map((change) => ({
    type: change.added ? 'insert' : change.removed ? 'delete' : 'equal',
    text: change.value,
  }));
}

// ---------------------------------------------------------------------------
// Enriched segments
// ---------------------------------------------------------------------------

/**
 * Take line-level diff segments and enrich adjacent delete→insert pairs
 * with word-level diff tokens ("modified" segments).
 */
export function enrichDiffSegments(lineSegments: LineDiffSegment[]): EnrichedDiffSegment[] {
  const result: EnrichedDiffSegment[] = [];
  let i = 0;

  while (i < lineSegments.length) {
    const seg = lineSegments[i]!;

    if (
      seg.type === 'delete' &&
      i + 1 < lineSegments.length &&
      lineSegments[i + 1]!.type === 'insert'
    ) {
      const deleteSeg = seg;
      const insertSeg = lineSegments[i + 1]!;
      const oldText = deleteSeg.lines.join('\n');
      const newText = insertSeg.lines.join('\n');
      const tokens = computeWordDiff(oldText, newText);
      result.push({ kind: 'modified', tokens });
      i += 2;
    } else {
      result.push({ kind: seg.type, lines: seg.lines });
      i++;
    }
  }

  return result;
}
