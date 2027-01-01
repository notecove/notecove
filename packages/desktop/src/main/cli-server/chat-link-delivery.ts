/**
 * Send-time embedded-link stamping and receiver-side delivery gating for
 * chat messages (gh#131 Phases 2-3).
 *
 * Shared between the CLI-server REST routes (cli-server.ts) and the desktop
 * IPC handlers (ipc/handlers/chat-channel-handlers.ts) so both surfaces stamp
 * and gate chat messages identically (gh#131 code review Finding - Code
 * Smells / Structural: this used to be one of 5 unrelated concerns grouped
 * into a single chat-message-helpers.ts grab-bag file; split out here as its
 * own module).
 */

import type { HandlerContext } from '../ipc/handlers/types';
import type { SqliteDatabase } from '../database';
import {
  toSimpleVectorClock,
  evaluateMessageDeliveryStatus,
  type VectorClock,
} from '@notecove/shared';
import { makeItemKey, type EmbeddedLink, type ScannedLink } from '@notecove/shared/chat';

export async function resolveHistoryItem(
  database: HandlerContext['database'],
  id: string
): Promise<{ sdId: string; isTask: boolean } | null> {
  const task = await (database as SqliteDatabase).getTaskRepository().getTask(id);
  if (task) return { sdId: task.sdId, isTask: true };
  const note = await (database as SqliteDatabase).getNoteRepository().getNote(id);
  if (note) return { sdId: note.sdId, isTask: false };
  return null;
}

/**
 * Resolve each scanned link's current vector clock at send time, for chat
 * delivery gating (gh#131 Phase 3). Notes/tasks resolve via the live CRDT doc
 * (load -> getVectorClock -> unload, same idiom used for revision tags); a
 * link whose target no longer exists is silently skipped (nothing to stamp).
 *
 * Folders have no per-item CRDT doc (one folder tree per SD) and no live-doc
 * vector-clock accessor on CrdtManager, so folder links are stamped from the
 * same cached folder_sync_state row that receiver-side gating reads -
 * consistent stamping/gating sources, and acceptable staleness for a
 * best-effort delivery indicator on infrequently-restructured folder trees.
 */
export async function resolveEmbeddedLinks(
  database: HandlerContext['database'],
  crdtManager: HandlerContext['crdtManager'],
  channelSdId: string,
  scannedLinks: ScannedLink[]
): Promise<EmbeddedLink[]> {
  const db = database as SqliteDatabase;

  // Every scanned link's folder-sync-state lookup (when present) is for the
  // same channelSdId, so fetch it once instead of once per folder link.
  let folderStatePromise: ReturnType<SqliteDatabase['getFolderSyncState']> | undefined;
  const getFolderState = (): ReturnType<SqliteDatabase['getFolderSyncState']> => {
    folderStatePromise ??= db.getFolderSyncState(channelSdId);
    return folderStatePromise;
  };

  // Resolve every scanned link concurrently instead of one at a time
  // (gh#131 code review Finding - Performance): a message with several
  // embedded links previously replayed each link's CRDT log tail
  // sequentially (await load -> getVectorClock -> unload per link) instead
  // of overlapping the disk I/O. Promise.all preserves scannedLinks' order
  // in the result.
  const resolved = await Promise.all(
    scannedLinks.map(async (link): Promise<EmbeddedLink | null> => {
      if (link.itemType === 'folder') {
        const state = await getFolderState();
        if (!state) return null;
        return {
          itemType: 'folder',
          itemId: link.itemId,
          vectorClock: toSimpleVectorClock(JSON.parse(state.vectorClock)),
          label: link.label,
        };
      }

      const item = await resolveHistoryItem(database, link.itemId);
      if (!item) return null;

      await crdtManager.loadNote(link.itemId, item.sdId, item.isTask);
      try {
        const richVc = crdtManager.getVectorClock(link.itemId);
        if (!richVc) return null;
        return {
          itemType: item.isTask ? 'task' : 'note',
          itemId: link.itemId,
          vectorClock: toSimpleVectorClock(richVc),
          label: link.label,
        };
      } finally {
        await crdtManager.unloadNote(link.itemId);
      }
    })
  );

  return resolved.filter((link): link is EmbeddedLink => link !== null);
}

/** The receiver's current cached vector clock for one embedded link's item, read from the appropriate per-item sync-state table (never a live doc load - see resolveMessageDelivered). */
export async function getCachedVectorClockForItem(
  database: HandlerContext['database'],
  channelSdId: string,
  link: Pick<EmbeddedLink, 'itemType' | 'itemId'>
): Promise<VectorClock | undefined> {
  const db = database as SqliteDatabase;

  if (link.itemType === 'folder') {
    const state = await db.getFolderSyncState(channelSdId);
    return state ? toSimpleVectorClock(JSON.parse(state.vectorClock)) : undefined;
  }
  if (link.itemType === 'task') {
    const state = await db.getTaskSyncStateRepository().getTaskSyncState(link.itemId, channelSdId);
    return state ? toSimpleVectorClock(JSON.parse(state.vectorClock)) : undefined;
  }
  const state = await db.getNoteSyncState(link.itemId, channelSdId);
  return state ? toSimpleVectorClock(JSON.parse(state.vectorClock)) : undefined;
}

export interface MessageDeliveryResolution {
  delivered: boolean;
  /** Links not yet delivered, for surfacing "what it's waiting on" in the UI. Empty when delivered. */
  pending: EmbeddedLink[];
}

/**
 * Resolves a chat message's delivery status from its embedded links (gh#131
 * Phase 3): cheap by design, reading only cached per-item vector clocks from
 * SQL sync-state tables, never a live CRDT doc load. Once delivered, the
 * result is cached locally (not synced) and never re-evaluated.
 */
export async function resolveMessageDeliveryStatus(
  database: HandlerContext['database'],
  channelSdId: string,
  messageId: string,
  embeddedLinks: EmbeddedLink[]
): Promise<MessageDeliveryResolution> {
  if (embeddedLinks.length === 0) return { delivered: true, pending: [] };

  const db = database as SqliteDatabase;
  const deliveryCache = db.getChatMessageDeliveryCacheRepository();
  if (await deliveryCache.isDelivered(messageId)) return { delivered: true, pending: [] };

  const receiverVectorClocks: Record<string, VectorClock> = {};
  for (const link of embeddedLinks) {
    const vc = await getCachedVectorClockForItem(database, channelSdId, link);
    if (vc) receiverVectorClocks[makeItemKey(link.itemType, link.itemId)] = vc;
  }

  const status = evaluateMessageDeliveryStatus(embeddedLinks, receiverVectorClocks);
  if (status.status === 'delivered') {
    await deliveryCache.markDelivered(messageId, Date.now());
    return { delivered: true, pending: [] };
  }
  return { delivered: false, pending: status.pending };
}

/**
 * The title to show for what a "catching up" message is waiting on.
 * Prefers the send-time label embedded in the link (`[[id|label]]`) over a
 * live title lookup: by definition the receiver's local copy of a pending
 * item is stale or (for a never-before-synced item, the common case for
 * "catching up") entirely absent, so a live title read could show a title
 * from state the receiver cannot otherwise see yet, or nothing at all. Only
 * falls back to a live lookup for an old message whose embedded link
 * predates this label field.
 *
 * The live lookup is scoped to the channel's own SD: an embedded link's
 * itemId is attacker/sender-controlled (it comes from a remote message), and
 * this profile's local cache may hold rows for other SDs it's also a member
 * of, so the lookup must verify the resolved item's sdId matches channelSdId
 * before returning its title - otherwise a crafted itemId collision could
 * leak a title from an unrelated SD (IDOR).
 */
export async function resolvePendingLinkTitle(
  database: HandlerContext['database'],
  channelSdId: string,
  link: Pick<EmbeddedLink, 'itemType' | 'itemId' | 'label'>
): Promise<string | null> {
  if (link.label) return link.label;

  const db = database as SqliteDatabase;
  if (link.itemType === 'folder') {
    const folder = await db.getFolder(link.itemId);
    return folder && folder.sdId === channelSdId ? folder.name : null;
  }
  if (link.itemType === 'task') {
    const task = await db.getTaskRepository().getTask(link.itemId);
    return task && task.sdId === channelSdId ? task.title : null;
  }
  const note = await db.getNoteRepository().getNote(link.itemId);
  return note && note.sdId === channelSdId ? note.title : null;
}

/**
 * Forces a fresh check of one embedded link's delivery state, for the
 * "catching up" indicator's explicit refresh action (gh#131 Phase 4): nothing
 * in the gating path above re-checks a stale cached vector clock on its own
 * (see the Plan note's Phase 4 Outcomes & Deviations for the full
 * investigation), so the refresh button needs a real, separate mechanism that
 * forces one. Reuses CRDTManager.syncFromOtherInstances, the same primitive
 * the SD file-watcher uses to pick up remote changes to an already-loaded
 * doc - it unconditionally re-reads from storage, merges in anything new, and
 * persists the merged vector clock to the sync-state cache regardless of the
 * snapshot manager's adaptive edit-count threshold. Folders have no such
 * live-doc sync primitive (see resolveEmbeddedLinks' comment on folder
 * stamping), so there's nothing to force for a folder link; it's a no-op.
 */
export async function refreshPendingLinkSyncState(
  crdtManager: HandlerContext['crdtManager'],
  link: Pick<EmbeddedLink, 'itemType' | 'itemId'>,
  sdId: string
): Promise<void> {
  if (link.itemType === 'folder') return;

  const isTask = link.itemType === 'task';
  await crdtManager.loadNote(link.itemId, sdId, isTask);
  try {
    await crdtManager.syncFromOtherInstances(link.itemId, sdId);
  } finally {
    await crdtManager.unloadNote(link.itemId);
  }
}
