/**
 * Chat channel/message response shaping, send-time link stamping, and
 * receiver-side delivery gating (gh#131 Phases 2-3).
 *
 * Shared between the CLI-server REST routes (cli-server.ts) and the desktop
 * IPC handlers (ipc/handlers/chat-channel-handlers.ts) so both surfaces stamp
 * and gate chat messages identically — this logic used to live only as
 * closures inside createCLIServer() in cli-server.ts, which worked while
 * chat channels had only one consumer (the CLI surface), but the desktop
 * renderer needs the exact same stamping/gating behavior, not a second
 * hand-written copy of it.
 */

import type { HandlerContext } from '../ipc/handlers/types';
import type { SqliteDatabase } from '../database';
import type { ChatChannelCache } from '@notecove/shared';
import {
  toSimpleVectorClock,
  evaluateMessageDeliveryStatus,
  type VectorClock,
} from '@notecove/shared';
import {
  chatMessageContentJsonFromInput,
  type EmbeddedLink,
  type ScannedLink,
} from '@notecove/shared/chat';

/** Default page size for keyset-paginated channel message listing, shared so the CLI REST route and the desktop IPC handler page identically. */
export const DEFAULT_CHANNEL_MESSAGE_PAGE_LIMIT = 50;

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
  const result: EmbeddedLink[] = [];

  for (const link of scannedLinks) {
    if (link.itemType === 'folder') {
      const state = await db.getFolderSyncState(channelSdId);
      if (!state) continue;
      result.push({
        itemType: 'folder',
        itemId: link.itemId,
        vectorClock: toSimpleVectorClock(JSON.parse(state.vectorClock)),
      });
      continue;
    }

    const resolved = await resolveHistoryItem(database, link.itemId);
    if (!resolved) continue;

    await crdtManager.loadNote(link.itemId, resolved.sdId, resolved.isTask);
    try {
      const richVc = crdtManager.getVectorClock(link.itemId);
      if (richVc) {
        result.push({
          itemType: resolved.isTask ? 'task' : 'note',
          itemId: link.itemId,
          vectorClock: toSimpleVectorClock(richVc),
        });
      }
    } finally {
      await crdtManager.unloadNote(link.itemId);
    }
  }

  return result;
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

/**
 * Whether a chat message's embedded links have all been delivered (gh#131
 * Phase 3): cheap by design, reading only cached per-item vector clocks from
 * SQL sync-state tables, never a live CRDT doc load. Once delivered, the
 * result is cached locally (not synced) and never re-evaluated.
 */
export async function resolveMessageDelivered(
  database: HandlerContext['database'],
  channelSdId: string,
  messageId: string,
  embeddedLinks: EmbeddedLink[]
): Promise<boolean> {
  if (embeddedLinks.length === 0) return true;

  const db = database as SqliteDatabase;
  const deliveryCache = db.getChatMessageDeliveryCacheRepository();
  if (await deliveryCache.isDelivered(messageId)) return true;

  const receiverVectorClocks: Record<string, VectorClock> = {};
  for (const link of embeddedLinks) {
    const vc = await getCachedVectorClockForItem(database, channelSdId, link);
    if (vc) receiverVectorClocks[`${link.itemType}:${link.itemId}`] = vc;
  }

  const status = evaluateMessageDeliveryStatus(embeddedLinks, receiverVectorClocks);
  if (status.status === 'delivered') {
    await deliveryCache.markDelivered(messageId, Date.now());
    return true;
  }
  return false;
}

export interface ChannelResponseInput {
  id: string;
  sdId: string;
  name: string;
  participants: string[];
  pinnedLinkId: string | null;
  deleted: boolean;
  created: number;
  modified: number;
}

export function toChannelResponse(input: ChannelResponseInput) {
  return {
    id: input.id,
    sdId: input.sdId,
    name: input.name,
    participants: input.participants,
    pinnedLinkId: input.pinnedLinkId,
    deleted: input.deleted,
    created: input.created,
    modified: input.modified,
  };
}

export function channelCacheToResponse(cache: ChatChannelCache) {
  return toChannelResponse({
    id: cache.id,
    sdId: cache.sdId,
    name: cache.name,
    participants: JSON.parse(cache.participantsJson) as string[],
    pinnedLinkId: cache.pinnedLinkId,
    deleted: cache.deleted,
    created: cache.created,
    modified: cache.modified,
  });
}

export interface MessageResponseInput {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  contentJson?: string | null;
  created: number;
  modified: number;
  editedAt?: number | null;
  deleted: boolean;
  deletedAt?: number | null;
  embeddedLinks: EmbeddedLink[];
}

export async function toMessageResponse(
  message: MessageResponseInput,
  database: SqliteDatabase,
  channelSdId: string,
  replies: unknown[],
  reactions: unknown[]
) {
  const delivered = await resolveMessageDelivered(
    database,
    channelSdId,
    message.id,
    message.embeddedLinks
  );
  const response: Record<string, unknown> = {
    id: message.id,
    channelId: message.channelId,
    authorId: message.authorId,
    authorName: message.authorName,
    authorHandle: message.authorHandle,
    content: message.content,
    contentJson: message.contentJson ?? null,
    created: message.created,
    modified: message.modified,
    deleted: message.deleted,
    deletedAt: message.deletedAt ?? null,
    delivered,
    replies,
    reactions,
  };
  if (message.editedAt !== undefined && message.editedAt !== null) {
    response['editedAt'] = message.editedAt;
  }
  return response;
}

export function parseChatMessageInput(
  content: string,
  format: string | undefined
): { ok: true; contentJson: string } | { ok: false; error: string } {
  if (format !== undefined && format !== 'markdown' && format !== 'prosemirror') {
    return { ok: false, error: 'format must be "markdown" or "prosemirror"' };
  }
  try {
    return { ok: true, contentJson: chatMessageContentJsonFromInput(content, format) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function encodeChannelMessageCursor(message: { created: number; id: string }): string {
  return `${message.created}:${message.id}`;
}

export function decodeChannelMessageCursor(cursor: string): { created: number; id: string } | null {
  const idx = cursor.indexOf(':');
  if (idx <= 0) {
    return null;
  }
  const created = Number(cursor.slice(0, idx));
  const id = cursor.slice(idx + 1);
  if (!Number.isFinite(created) || id.length === 0) {
    return null;
  }
  return { created, id };
}
