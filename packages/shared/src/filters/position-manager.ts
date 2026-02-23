/**
 * Position Manager for Manual Ordering
 *
 * Uses fractional indexing to manage manual item ordering for both
 * real folders (via NoteDoc listPosition) and smart folders
 * (via SmartFolderDoc itemPositions).
 *
 * @see plans/virtual-folders/plan-final.md Phase 2.4
 */

import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

/**
 * Calculate a position string that sorts before the current first item.
 * Used when inserting a new item at the top of a manually-ordered list.
 *
 * @param currentFirstPosition - Position of the current first item, or null if list is empty
 * @returns A position string that sorts before currentFirstPosition
 */
export function calculatePositionAtTop(currentFirstPosition: string | null): string {
  return generateKeyBetween(null, currentFirstPosition);
}

/**
 * Calculate a position string that sorts after the current last item.
 * Used when inserting a new item at the bottom of a manually-ordered list.
 *
 * @param currentLastPosition - Position of the current last item, or null if list is empty
 * @returns A position string that sorts after currentLastPosition
 */
export function calculatePositionAtBottom(currentLastPosition: string | null): string {
  return generateKeyBetween(currentLastPosition, null);
}

/**
 * Calculate a position string between two adjacent items.
 * Used when drag-reordering an item between two others.
 *
 * @param before - Position of the item above, or null if moving to top
 * @param after - Position of the item below, or null if moving to bottom
 * @returns A position string that sorts between before and after
 */
export function calculatePositionBetween(before: string | null, after: string | null): string {
  return generateKeyBetween(before, after);
}

/**
 * Assign positions at the top of the list for multiple new items.
 * New items are placed before all existing items, maintaining their
 * relative order (first in the array = highest position).
 *
 * @param newItemIds - IDs of items needing positions
 * @param existingPositions - Current position map (itemId -> position string)
 * @returns Map of new itemId -> assigned position string
 */
export function assignNewItemPositions(
  newItemIds: string[],
  existingPositions: Record<string, string>
): Record<string, string> {
  if (newItemIds.length === 0) return {};

  // Find the minimum existing position
  const existingValues = Object.values(existingPositions);
  const minExisting = existingValues.length > 0 ? existingValues.sort()[0] : null;

  // Generate N keys before the minimum existing position
  const positions = generateNKeysBetween(null, minExisting, newItemIds.length);

  const result: Record<string, string> = {};
  for (let i = 0; i < newItemIds.length; i++) {
    result[newItemIds[i]] = positions[i];
  }
  return result;
}

/**
 * Detect positions for items that are no longer in the current result set.
 * These orphaned positions should be cleaned up lazily.
 *
 * @param positions - Current position map (itemId -> position string)
 * @param currentItemIds - Set of item IDs currently matching the filter/folder
 * @returns Array of orphaned item IDs that should have their positions removed
 */
export function detectOrphanedPositions(
  positions: Record<string, string>,
  currentItemIds: Set<string>
): string[] {
  return Object.keys(positions).filter((id) => !currentItemIds.has(id));
}
