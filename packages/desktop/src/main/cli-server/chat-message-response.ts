/**
 * Chat message response shaping (gh#131 Phases 2-3): the CLI REST routes and
 * the desktop IPC handlers must return the exact same message JSON shape
 * (including delivery status and pending-link titles), so both surfaces
 * build it through this one function (gh#131 code review Finding - Code
 * Smells / Structural: this used to be one of 5 unrelated concerns grouped
 * into a single chat-message-helpers.ts grab-bag file; split out here as its
 * own module).
 */

import type { SqliteDatabase } from '../database';
import type { PendingLink } from '@notecove/shared/schemas';
import type { EmbeddedLink } from '@notecove/shared/chat';
import { resolveMessageDeliveryStatus, resolvePendingLinkTitle } from './chat-link-delivery';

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
  const { delivered, pending: pendingLinks } = await resolveMessageDeliveryStatus(
    database,
    channelSdId,
    message.id,
    message.embeddedLinks
  );
  const pending: PendingLink[] = await Promise.all(
    pendingLinks.map(async (link) => ({
      itemType: link.itemType,
      itemId: link.itemId,
      title: await resolvePendingLinkTitle(database, channelSdId, link),
    }))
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
    pending,
    replies,
    reactions,
  };
  if (message.editedAt !== undefined && message.editedAt !== null) {
    response['editedAt'] = message.editedAt;
  }
  return response;
}
