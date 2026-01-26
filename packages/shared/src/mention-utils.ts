/**
 * Shared utilities for @mention functionality
 *
 * Used by both desktop and iOS for:
 * - Date keyword resolution (@today, @yesterday, @tomorrow, @date)
 * - Date pattern matching (YYYY-MM-DD)
 */

import { format, subDays, addDays } from 'date-fns';

/**
 * Date keyword item for suggestions
 */
export interface DateKeywordItem {
  id: string;
  type: 'date';
  label: string;
  description: string;
}

/**
 * Date keywords available for autocomplete
 */
export const DATE_KEYWORDS: DateKeywordItem[] = [
  { id: 'today', type: 'date', label: 'Today', description: "Insert today's date" },
  { id: 'yesterday', type: 'date', label: 'Yesterday', description: "Insert yesterday's date" },
  { id: 'tomorrow', type: 'date', label: 'Tomorrow', description: "Insert tomorrow's date" },
  { id: 'date', type: 'date', label: 'Date...', description: 'Pick a date from calendar' },
];

/**
 * Get date keywords filtered by query
 */
export function getDateKeywords(query: string): DateKeywordItem[] {
  const q = query.toLowerCase();
  return DATE_KEYWORDS.filter((k) => k.id.toLowerCase().startsWith(q));
}

/**
 * Resolve a date keyword to a formatted date string (YYYY-MM-DD)
 * Returns null for 'date' keyword (requires picker) or unknown keywords
 */
export function resolveDateKeyword(keyword: string): string | null {
  const today = new Date();

  switch (keyword.toLowerCase()) {
    case 'today':
      return format(today, 'yyyy-MM-dd');
    case 'yesterday':
      return format(subDays(today, 1), 'yyyy-MM-dd');
    case 'tomorrow':
      return format(addDays(today, 1), 'yyyy-MM-dd');
    case 'date':
      // Requires date picker - return null to signal this
      return null;
    default:
      return null;
  }
}

/**
 * Pattern for YYYY-MM-DD dates
 */
export const DATE_PATTERN = /\b\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/g;

/**
 * Find all date matches in a string
 */
export function findDateMatches(text: string): { index: number; date: string }[] {
  const matches: { index: number; date: string }[] = [];
  const regex = new RegExp(DATE_PATTERN.source, DATE_PATTERN.flags);
  let match;

  while ((match = regex.exec(text)) !== null) {
    matches.push({
      index: match.index,
      date: match[0],
    });
  }

  return matches;
}
