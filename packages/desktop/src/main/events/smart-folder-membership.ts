/**
 * Smart Folder Membership Helpers
 *
 * After a task/note mutation, compute which smart folders the item has joined or left
 * and emit smart_folder.item_matched / smart_folder.item_unmatched events.
 *
 * Design: re-evaluate all SFs in the same SD (typically ≤ 20).
 * Each check is a targeted `SELECT 1 FROM (query) WHERE id = ? LIMIT 1`, which is fast.
 */

import { randomUUID } from 'crypto';
import type { FilterConfig, SortConfig } from '@notecove/shared';
import { buildSmartFolderQuery } from '@notecove/shared';
import type { SmartFolderCache } from '../database/smart-folder-repository';
import type { HandlerContext } from '../ipc/handlers/types';
import type { SqliteDatabase } from '../database';

/**
 * Returns a map of SF ID → SmartFolderCache for all smart folders in `sdId` that
 * currently contain `itemId` in their query results.
 */
export async function getSmartFolderMembership(
  db: SqliteDatabase,
  itemId: string,
  sdId: string
): Promise<Map<string, SmartFolderCache>> {
  const sfRepo = db.getSmartFolderRepository();
  const smartFolders = await sfRepo.getSmartFoldersBySd(sdId);

  const membership = new Map<string, SmartFolderCache>();

  for (const sf of smartFolders) {
    try {
      const filter = JSON.parse(sf.filterJson) as FilterConfig;
      const sort = JSON.parse(sf.sortJson) as SortConfig;
      const { sql, params } = buildSmartFolderQuery(sf.id, filter, sort);
      const inFolder = await sfRepo.isItemInResults(sql, params, itemId);
      if (inFolder) {
        membership.set(sf.id, sf);
      }
    } catch {
      // Skip SFs with invalid filter/sort JSON
    }
  }

  return membership;
}

/**
 * Compute the delta between prevMembership and nextMembership, and emit
 * smart_folder.item_matched / smart_folder.item_unmatched events via the event bus.
 */
export function emitSmartFolderMembershipDelta(
  ctx: HandlerContext,
  itemId: string,
  itemType: 'task' | 'note',
  _sdId: string,
  prevMembership: Map<string, SmartFolderCache>,
  nextMembership: Map<string, SmartFolderCache>
): void {
  if (!ctx.eventBus) return;

  const now = new Date().toISOString();

  // Emit item_matched for SFs newly entered
  for (const [sfId, sf] of nextMembership) {
    if (!prevMembership.has(sfId)) {
      ctx.eventBus.emit({
        id: randomUUID(),
        type: 'smart_folder.item_matched',
        timestamp: now,
        source: 'local',
        item: { type: 'smart_folder', id: sfId },
        payload: {
          smart_folder: { id: sfId, name: sf.name },
          item: { type: itemType, id: itemId },
        },
      });
    }
  }

  // Emit item_unmatched for SFs newly left
  for (const [sfId, sf] of prevMembership) {
    if (!nextMembership.has(sfId)) {
      ctx.eventBus.emit({
        id: randomUUID(),
        type: 'smart_folder.item_unmatched',
        timestamp: now,
        source: 'local',
        item: { type: 'smart_folder', id: sfId },
        payload: {
          smart_folder: { id: sfId, name: sf.name },
          item: { type: itemType, id: itemId },
        },
      });
    }
  }
}
