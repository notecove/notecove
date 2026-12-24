/**
 * Shared utilities for @mention functionality
 *
 * Used by both desktop and iOS for:
 * - Date keyword resolution (@today, @yesterday, @tomorrow, @date)
 * - Timestamp keyword resolution (@ts, @dt, @uts, @udt)
 * - Date/timestamp pattern matching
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
  { id: 'ts', type: 'date', label: 'Timestamp', description: 'Insert current time (HH:mm:ss)' },
  {
    id: 'dt',
    type: 'date',
    label: 'Date & Time',
    description: 'Insert current date and time (ISO 8601)',
  },
  {
    id: 'uts',
    type: 'date',
    label: 'UTC Timestamp',
    description: 'Insert current UTC time (HH:mm:ss)',
  },
  {
    id: 'udt',
    type: 'date',
    label: 'UTC Date & Time',
    description: 'Insert current UTC date and time (ISO 8601)',
  },
];

/**
 * Get date keywords filtered by query
 */
export function getDateKeywords(query: string): DateKeywordItem[] {
  const q = query.toLowerCase();
  return DATE_KEYWORDS.filter((k) => k.id.toLowerCase().startsWith(q));
}

/**
 * Resolve a date keyword to a formatted string.
 * Returns null for 'date' keyword (requires picker) or unknown keywords.
 */
export function resolveDateKeyword(keyword: string): string | null {
  const now = new Date();

  switch (keyword.toLowerCase()) {
    case 'today':
      return format(now, 'yyyy-MM-dd');
    case 'yesterday':
      return format(subDays(now, 1), 'yyyy-MM-dd');
    case 'tomorrow':
      return format(addDays(now, 1), 'yyyy-MM-dd');
    case 'date':
      // Requires date picker - return null to signal this
      return null;
    case 'ts':
      // Local time HH:mm:ss
      return format(now, 'HH:mm:ss');
    case 'dt':
      // Local datetime ISO 8601 (no timezone suffix)
      return format(now, "yyyy-MM-dd'T'HH:mm:ss");
    case 'uts':
      // UTC time HH:mm:ss
      return now.toISOString().slice(11, 19);
    case 'udt':
      // UTC datetime ISO 8601 (no timezone suffix — matches local dt format)
      return now.toISOString().slice(0, 19);
    default:
      return null;
  }
}

/**
 * Pattern for YYYY-MM-DD dates.
 * The trailing \b does NOT match when date is followed by 'T' (both are word chars),
 * so datetime strings like 2026-03-23T14:35:42 are not decorated as plain dates.
 */
export const DATE_PATTERN = /\b\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/g;

/**
 * Pattern for timestamps: YYYY-MM-DDTHH:mm:ss (datetime) or HH:mm:ss (time only).
 * Datetime is matched first so the time portion inside is not matched separately.
 */
export const TIMESTAMP_PATTERN =
  /\b(?:\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T)?(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\b/g;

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

/**
 * Find all timestamp matches (HH:mm:ss or YYYY-MM-DDTHH:mm:ss) in a string.
 * Does not match plain YYYY-MM-DD dates (those are handled by findDateMatches).
 */
export function findTimestampMatches(text: string): { index: number; timestamp: string }[] {
  const matches: { index: number; timestamp: string }[] = [];
  const regex = new RegExp(TIMESTAMP_PATTERN.source, TIMESTAMP_PATTERN.flags);
  let match;

  while ((match = regex.exec(text)) !== null) {
    matches.push({
      index: match.index,
      timestamp: match[0],
    });
  }

  return matches;
}
