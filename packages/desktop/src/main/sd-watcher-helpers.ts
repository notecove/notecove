/**
 * SD Watcher Helper Functions
 *
 * Shared utility functions for SD watcher operations
 */

import type { Database } from '@notecove/shared';
import { extractTextFromFragment } from '@notecove/shared';
import type { CRDTManager } from './crdt';
import { syncNoteIndexes } from './sync-note-indexes.js';

/**
 * Reindex tags, links, and task links for a set of notes after external sync
 */
export async function reindexTagsForNotes(
  noteIds: Set<string>,
  crdtManager: CRDTManager,
  database: Database
): Promise<void> {
  if (noteIds.size === 0) {
    return;
  }

  console.log(`[TagSync] Reindexing indexes for ${noteIds.size} notes after external sync`);

  for (const noteId of noteIds) {
    try {
      // Get the note from database to verify it exists
      const note = await database.getNote(noteId);
      if (!note || note.deleted) {
        console.log(`[TagSync] Skipping deleted or non-existent note: ${noteId}`);
        continue;
      }

      // Get the CRDT document
      const doc = crdtManager.getDocument(noteId);
      if (!doc) {
        console.warn(`[TagSync] No CRDT document found for note ${noteId}`);
        continue;
      }

      // Extract plain text from the document
      const content = doc.getXmlFragment('content');
      const contentText = extractTextFromFragment(content);

      // Sync all indexes (tags, links, task links) to DB
      await syncNoteIndexes(database, noteId, contentText);
    } catch (err) {
      console.error(`[TagSync] Failed to reindex indexes for note ${noteId}:`, err);
      // Continue with other notes even if one fails
    }
  }

  console.log(`[TagSync] Completed index reindexing for ${noteIds.size} notes`);
}
