/**
 * Chat message input parsing and keyset-pagination cursor (de)serialization
 * (gh#131 Phases 1-4), shared between the CLI REST routes and the desktop
 * IPC handlers (gh#131 code review Finding - Code Smells / Structural: this
 * used to be one of 5 unrelated concerns grouped into a single
 * chat-message-helpers.ts grab-bag file; split out here as its own module).
 */

import { chatMessageContentJsonFromInput } from '@notecove/shared/chat';

/** Default page size for keyset-paginated channel message listing, shared so the CLI REST route and the desktop IPC handler page identically. */
export const DEFAULT_CHANNEL_MESSAGE_PAGE_LIMIT = 50;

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
