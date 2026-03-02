/**
 * NotesListPanel Utility Functions and Types
 *
 * Extracted from NotesListPanel.tsx for modularity.
 */

// ============================================================================
// Types
// ============================================================================

export interface Note {
  id: string;
  title: string;
  sdId: string;
  folderId: string | null;
  created: number;
  modified: number;
  deleted: boolean;
  pinned: boolean;
  contentPreview: string;
  contentText: string;
  listPosition?: string | null;
  folderListPosition?: string | null;
}

/** View filter for showing notes, tasks, or both */
export type ViewFilter = 'all' | 'notes' | 'tasks';

/** Date filter presets for filtering by modified timestamp */
export type DateFilter = 'any' | 'today' | 'week' | 'month' | 'quarter';

// ============================================================================
// Date Filter Functions
// ============================================================================

/** Get the cutoff timestamp for a date filter */
export function getDateFilterCutoff(filter: DateFilter): number | null {
  if (filter === 'any') return null;

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  switch (filter) {
    case 'today':
      // Start of today
      return now - (now % day);
    case 'week':
      return now - 7 * day;
    case 'month':
      return now - 30 * day;
    case 'quarter':
      return now - 90 * day;
    default:
      return null;
  }
}

// ============================================================================
// Folder Path Functions
// ============================================================================

/** Build folder path string from folder ID by traversing parent folders */
export function buildFolderPath(
  folderId: string,
  folders: { id: string; name: string; parentId: string | null }[]
): string {
  const folder = folders.find((f) => f.id === folderId);
  if (!folder) return '';

  const pathParts: string[] = [folder.name];
  let currentParentId = folder.parentId;

  while (currentParentId) {
    const parentFolder = folders.find((f) => f.id === currentParentId);
    if (!parentFolder) break;
    pathParts.unshift(parentFolder.name);
    currentParentId = parentFolder.parentId;
  }

  return pathParts.join(' / ');
}

// ============================================================================
// Display Helper Functions
// ============================================================================

/** Truncate note preview text to a reasonable length */
export function truncatePreview(text: string, maxLength: number = 100): string {
  if (text.length <= maxLength) return text;
  return text.substring(0, maxLength) + '...';
}

/** Format a timestamp for display - locale-based timestamps */
export function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();

  // Check if the date is today
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isToday) {
    // Today: show time only
    return date.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  // Not today: show full date and time
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

// ============================================================================
// Folder Type Detection
// ============================================================================

/** Check if a folder ID represents the "All Notes" special folder */
export function isAllNotesFolder(folderId: string | null): boolean {
  return folderId === 'all-notes' || (folderId?.startsWith('all-notes:') ?? false);
}

/** Check if a folder ID represents the "Recently Deleted" special folder */
export function isRecentlyDeletedFolder(folderId: string | null): boolean {
  return folderId === 'recently-deleted' || (folderId?.startsWith('recently-deleted:') ?? false);
}

/** Check if a folder ID represents a smart folder (saved search/filter view) */
export function isSmartFolder(folderId: string | null): boolean {
  return folderId?.startsWith('smart-folder:') ?? false;
}

/** Check if a folder ID represents a special folder (null means no folder selected) */
export function isSpecialFolder(folderId: string | null): boolean {
  return folderId === null;
}

// ============================================================================
// Default Values
// ============================================================================

/** Default empty object for tagFilters - defined outside component for referential equality */
export const DEFAULT_TAG_FILTERS: Record<string, 'include' | 'exclude'> = {};

// ============================================================================
// Sort Types
// ============================================================================

/** Sort option for folder view items */
export type SortOption =
  | 'modified-desc'
  | 'modified-asc'
  | 'created-desc'
  | 'created-asc'
  | 'title-asc'
  | 'title-desc'
  | 'manual';

/** Default sort option */
export const DEFAULT_SORT_OPTION: SortOption = 'modified-desc';

/** Display labels for sort options */
export const SORT_OPTION_LABELS: Record<SortOption, string> = {
  'modified-desc': 'Modified (newest)',
  'modified-asc': 'Modified (oldest)',
  'created-desc': 'Created (newest)',
  'created-asc': 'Created (oldest)',
  'title-asc': 'Title (A-Z)',
  'title-desc': 'Title (Z-A)',
  manual: 'Manual',
};
