/**
 * RevisionTagsDoc - Manages user-defined revision tags stored in the note CRDT doc
 *
 * Tags are stored in doc.getMap('revisionTags') as a Y.Map of Y.Maps.
 * They sync automatically via the normal CRDT update flow.
 *
 * Each tag: { id, name (mutable), stateVector (Uint8Array), createdAt (ms) }
 */

import * as Y from 'yjs';
import { generateBase32Id } from '../utils/id-generation.js';

export interface RevisionTag {
  id: string;
  name: string;
  stateVector: Uint8Array;
  createdAt: number;
  /** Timestamp (ms) of the historical point this tag was created at. */
  historyTimestamp?: number;
}

const MAP_KEY = 'revisionTags';

export class RevisionTagsDoc {
  private readonly tagsMap: Y.Map<Y.Map<unknown>>;

  /**
   * Takes any CRDT doc wrapper exposing `.doc` (NoteDoc, ChannelDoc, ...) —
   * tags are just a Y.Map on the underlying Y.Doc, so this has no reason to
   * be note-specific.
   */
  constructor(itemDoc: { doc: Y.Doc }) {
    this.tagsMap = itemDoc.doc.getMap(MAP_KEY);
  }

  createTag(name: string, stateVector: Uint8Array, historyTimestamp?: number): string {
    const id = generateBase32Id();
    const entry = new Y.Map<unknown>();
    entry.set('name', name);
    entry.set('stateVector', stateVector);
    entry.set('createdAt', Date.now());
    if (historyTimestamp !== undefined) {
      entry.set('historyTimestamp', historyTimestamp);
    }
    this.tagsMap.set(id, entry);
    return id;
  }

  getTags(): RevisionTag[] {
    const result: RevisionTag[] = [];
    this.tagsMap.forEach((entry, id) => {
      const historyTimestamp = entry.get('historyTimestamp') as number | undefined;
      result.push({
        id,
        name: entry.get('name') as string,
        stateVector: entry.get('stateVector') as Uint8Array,
        createdAt: entry.get('createdAt') as number,
        ...(historyTimestamp !== undefined ? { historyTimestamp } : {}),
      });
    });
    return result.sort((a, b) => a.createdAt - b.createdAt);
  }

  updateTagName(tagId: string, name: string): void {
    const entry = this.tagsMap.get(tagId);
    if (!entry) {
      throw new Error(`Revision tag not found: ${tagId}`);
    }
    entry.set('name', name);
  }

  deleteTag(tagId: string): void {
    if (!this.tagsMap.has(tagId)) {
      throw new Error(`Revision tag not found: ${tagId}`);
    }
    this.tagsMap.delete(tagId);
  }
}
