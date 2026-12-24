/**
 * iOS Bridge Polling Operations
 *
 * Polling group operations for sync coordination.
 */

import type {
  PollingGroupAddInput,
  PollingItemType,
  PollingGroupReason,
} from '../storage/polling-group.js';
import { pollingGroup } from './state.js';

/**
 * Add an item to the polling group.
 */
export function pollingGroupAdd(inputJson: string): void {
  const parsed = JSON.parse(inputJson) as {
    itemId: string;
    itemType: string;
    sdId: string;
    expectedSequences?: Record<string, number>;
    reason: string;
  };
  const input: PollingGroupAddInput = {
    itemId: parsed.itemId,
    itemType: parsed.itemType as PollingItemType,
    sdId: parsed.sdId,
    expectedSequences: new Map(
      Object.entries(parsed.expectedSequences ?? {}).map(([k, v]) => [k, v])
    ),
    reason: parsed.reason as PollingGroupReason,
  };
  pollingGroup.add(input);
}

/**
 * Remove an item from the polling group.
 */
export function pollingGroupRemove(itemId: string, itemType: string, sdId: string): void {
  pollingGroup.remove(itemId, itemType as PollingItemType, sdId);
}

/**
 * Get the next batch of items to poll.
 */
export function pollingGroupGetNextBatch(maxCount: number): string {
  const batch = pollingGroup.getNextBatch(maxCount);
  const serialized = batch.map((entry) => ({
    itemId: entry.itemId,
    itemType: entry.itemType,
    sdId: entry.sdId,
    expectedSequences: Object.fromEntries(entry.expectedSequences),
    caughtUpSequences: entry.caughtUpSequences ? Array.from(entry.caughtUpSequences) : [],
    addedAt: entry.addedAt,
    lastPolledAt: entry.lastPolledAt,
    reason: entry.reason,
    priority: entry.priority,
    hasBeenPolled: entry.hasBeenPolled,
  }));
  return JSON.stringify(serialized);
}

/**
 * Mark an item as polled.
 */
export function pollingGroupMarkPolled(
  itemId: string,
  itemType: string,
  sdId: string,
  wasHit: boolean
): void {
  pollingGroup.markPolled(itemId, itemType as PollingItemType, sdId, wasHit);
}

/**
 * Check if an item should exit the polling group.
 */
export function pollingGroupCheckExitCriteria(
  itemId: string,
  itemType: string,
  sdId: string
): boolean {
  const shouldExit = pollingGroup.checkExitCriteria(itemId, itemType as PollingItemType, sdId);
  if (shouldExit) {
    pollingGroup.remove(itemId, itemType as PollingItemType, sdId);
  }
  return shouldExit;
}

/**
 * Set the open items for a storage directory.
 */
export function pollingGroupSetOpenItems(
  sdId: string,
  itemType: string,
  itemIdsJson: string
): void {
  const itemIds = JSON.parse(itemIdsJson) as string[];
  pollingGroup.setOpenItems(sdId, itemType as PollingItemType, new Set(itemIds));
}

/**
 * Set the items in lists for a storage directory.
 */
export function pollingGroupSetItemsInLists(
  sdId: string,
  itemType: string,
  itemIdsJson: string
): void {
  const itemIds = JSON.parse(itemIdsJson) as string[];
  pollingGroup.setItemsInLists(sdId, itemType as PollingItemType, new Set(itemIds));
}

/**
 * Get the status of the polling group.
 */
export function pollingGroupGetStatus(): string {
  return JSON.stringify(pollingGroup.getStatus());
}

/**
 * Clear the polling group.
 */
export function pollingGroupClear(): void {
  pollingGroup.clear();
}

/**
 * Run a full repoll for the given items.
 */
export function pollingGroupRunFullRepoll(itemsJson: string): void {
  const items = JSON.parse(itemsJson) as Array<{
    itemId: string;
    itemType: string;
    sdId: string;
  }>;
  for (const item of items) {
    pollingGroup.add({
      itemId: item.itemId,
      itemType: item.itemType as PollingItemType,
      sdId: item.sdId,
      expectedSequences: new Map(),
      reason: 'full-repoll',
    });
  }
}
