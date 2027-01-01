/**
 * Send-time link scanning for chat delivery gating (gh#131 Phase 3).
 *
 * Scans sanitized chat message plain text for inter-item links
 * (`[[T:id|..]]`, `[[F:id|..]]`, bare `[[id|..]]`/`[[N:id|..]]`) so the
 * linked item's current vector clock can be stamped onto the message at
 * send time. Reuses the existing link-pattern extractors rather than
 * reimplementing link syntax here.
 */

import { extractTaskLinks, TASK_LINK_PATTERN } from '../utils/task-link-patterns.js';
import { extractFolderLinks, FOLDER_LINK_PATTERN } from '../utils/folder-link-patterns.js';
import { extractLinks, LINK_PATTERN, NOTE_LINK_PATTERN } from '../utils/link-extractor.js';
import type { VectorClock } from '../utils/vector-clock.js';

export type EmbeddedLinkItemType = 'note' | 'task' | 'folder';

export interface ScannedLink {
  itemType: EmbeddedLinkItemType;
  itemId: string;
  /**
   * The link's display label as written in the message, e.g. "My Note" from
   * `[[id|My Note]]` - a send-time snapshot, not a live title lookup. Used as
   * the "catching up" indicator's display text for a pending link, since by
   * definition the receiver doesn't yet have a synced copy of the item to
   * look a live title up from.
   */
  label: string | null;
}

/** A link's resolved, send-time-stamped vector clock, as stored on a chat message. */
export interface EmbeddedLink {
  itemType: EmbeddedLinkItemType;
  itemId: string;
  vectorClock: VectorClock;
  label: string | null;
}

/**
 * Canonical (itemType, itemId) string key for an embedded link, used to
 * dedupe scanned links and to key per-item vector-clock lookups/caches
 * (gh#131 code review Finding - Code Smells / Data, Medium: this ad hoc
 * `${itemType}:${itemId}` template was previously hand-duplicated in
 * chat-delivery-gate.ts and chat-message-helpers.ts as well as here).
 */
export function makeItemKey(itemType: EmbeddedLinkItemType, itemId: string): string {
  return `${itemType}:${itemId}`;
}

/** Maps itemId -> its send-time link label, first occurrence wins, for one link pattern. */
function scanLabels(plainText: string, pattern: RegExp): Map<string, string> {
  const labels = new Map<string, string>();
  const regex = new RegExp(pattern.source, pattern.flags);
  let match: RegExpExecArray | null;
  while ((match = regex.exec(plainText)) !== null) {
    const id = match[1];
    const label = match[match.length - 1];
    if (id && label && !labels.has(id)) labels.set(id, label);
  }
  return labels;
}

/**
 * Scan plain-text chat message content for distinct linked items.
 * Order is task links, then folder links, then note links; duplicate
 * (itemType, itemId) pairs are collapsed to their first occurrence.
 */
export function scanEmbeddedLinks(plainText: string): ScannedLink[] {
  const seen = new Set<string>();
  const result: ScannedLink[] = [];

  const taskLabels = scanLabels(plainText, TASK_LINK_PATTERN);
  const folderLabels = scanLabels(plainText, FOLDER_LINK_PATTERN);
  const noteLabels = new Map([
    ...scanLabels(plainText, LINK_PATTERN),
    ...scanLabels(plainText, NOTE_LINK_PATTERN),
  ]);

  const add = (itemType: EmbeddedLinkItemType, itemId: string, label: string | null): void => {
    const key = makeItemKey(itemType, itemId);
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ itemType, itemId, label });
  };

  for (const id of extractTaskLinks(plainText)) add('task', id, taskLabels.get(id) ?? null);
  for (const id of extractFolderLinks(plainText)) add('folder', id, folderLabels.get(id) ?? null);
  for (const id of extractLinks(plainText)) add('note', id, noteLabels.get(id) ?? null);

  return result;
}
