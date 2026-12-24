/**
 * Recently-opened items tracking for the quick search dialog.
 *
 * Pure utility functions for managing the recently-opened list.
 * The list is persisted to appState as a JSON string.
 */

export interface RecentItem {
  id: string;
  type: 'note' | 'task';
}

const MAX_RECENT_ITEMS = 20;

/**
 * Add an item to the front of the recently-opened list, deduplicating
 * and capping at MAX_RECENT_ITEMS.
 */
export function addToRecentlyOpened(list: RecentItem[], item: RecentItem): RecentItem[] {
  const filtered = list.filter((existing) => existing.id !== item.id);
  const updated = [item, ...filtered];
  return updated.slice(0, MAX_RECENT_ITEMS);
}

/**
 * Parse a JSON string from appState into a RecentItem array.
 * Returns empty array on invalid input.
 */
export function parseRecentlyOpened(json: string | null): RecentItem[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item: unknown): item is RecentItem =>
        typeof item === 'object' &&
        item !== null &&
        'id' in item &&
        'type' in item &&
        typeof (item as RecentItem).id === 'string' &&
        ((item as RecentItem).type === 'note' || (item as RecentItem).type === 'task')
    );
  } catch {
    return [];
  }
}
