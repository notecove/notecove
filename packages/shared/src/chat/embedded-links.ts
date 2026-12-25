/**
 * Send-time link scanning for chat delivery gating (gh#131 Phase 3).
 *
 * Scans sanitized chat message plain text for inter-item links
 * (`[[T:id|..]]`, `[[F:id|..]]`, bare `[[id|..]]`/`[[N:id|..]]`) so the
 * linked item's current vector clock can be stamped onto the message at
 * send time. Reuses the existing link-pattern extractors rather than
 * reimplementing link syntax here.
 */

import { extractTaskLinks } from '../utils/task-link-patterns.js';
import { extractFolderLinks } from '../utils/folder-link-patterns.js';
import { extractLinks } from '../utils/link-extractor.js';
import type { VectorClock } from '../utils/vector-clock.js';

export type EmbeddedLinkItemType = 'note' | 'task' | 'folder';

export interface ScannedLink {
  itemType: EmbeddedLinkItemType;
  itemId: string;
}

/** A link's resolved, send-time-stamped vector clock, as stored on a chat message. */
export interface EmbeddedLink {
  itemType: EmbeddedLinkItemType;
  itemId: string;
  vectorClock: VectorClock;
}

/**
 * Scan plain-text chat message content for distinct linked items.
 * Order is task links, then folder links, then note links; duplicate
 * (itemType, itemId) pairs are collapsed to their first occurrence.
 */
export function scanEmbeddedLinks(plainText: string): ScannedLink[] {
  const seen = new Set<string>();
  const result: ScannedLink[] = [];

  const add = (itemType: EmbeddedLinkItemType, itemId: string): void => {
    const key = `${itemType}:${itemId}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ itemType, itemId });
  };

  for (const id of extractTaskLinks(plainText)) add('task', id);
  for (const id of extractFolderLinks(plainText)) add('folder', id);
  for (const id of extractLinks(plainText)) add('note', id);

  return result;
}
