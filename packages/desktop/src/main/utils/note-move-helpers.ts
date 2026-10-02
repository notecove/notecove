import type { SqliteDatabase } from '../database';
import type { CRDTManager } from '../crdt/types';
import { syncNoteIndexes } from '../sync-note-indexes.js';
import { replaceWikilinkId, rewriteWikilinksInFragment } from './wikilink-rewriter.js';

type BroadcastToAll = (channel: string, ...args: unknown[]) => void;

/**
 * Rewrite [[fromId|...]] wikilinks in all notes that link to fromId,
 * replacing the ID with toId. Updates CRDT documents, DB contentText,
 * and the note_links index.
 *
 * Called after a cross-SD note migration so backlinks remain functional.
 */
export async function rewriteWikilinksForMove(
  fromId: string,
  toId: string,
  database: SqliteDatabase,
  crdtManager: CRDTManager,
  broadcastToAll: BroadcastToAll
): Promise<void> {
  const linkingNoteIds = await database.getLinksToNote(fromId);
  if (linkingNoteIds.length === 0) return;

  for (const linkingNoteId of linkingNoteIds) {
    try {
      const linkingNote = await database.getNote(linkingNoteId);
      if (!linkingNote) continue;

      const wasLoaded = crdtManager.getDocument(linkingNoteId) != null;
      await crdtManager.loadNote(linkingNoteId, linkingNote.sdId);
      const noteDoc = crdtManager.getNoteDoc(linkingNoteId);

      if (noteDoc) {
        noteDoc.doc.transact(() => {
          rewriteWikilinksInFragment(noteDoc.content, fromId, toId);
        });
        crdtManager.markDirty(linkingNoteId);
      }

      if (!wasLoaded) {
        await crdtManager.unloadNote(linkingNoteId);
      }

      const newContentText = replaceWikilinkId(linkingNote.contentText, fromId, toId);
      await database.upsertNote({ ...linkingNote, contentText: newContentText });
      await syncNoteIndexes(database, linkingNoteId, newContentText);

      broadcastToAll('note:title-updated', {
        noteId: linkingNote.id,
        title: linkingNote.title,
        modified: linkingNote.modified,
        contentPreview: linkingNote.contentPreview,
      });
    } catch (err) {
      console.error(`[Migration] Failed to rewrite wikilinks in note ${linkingNoteId}:`, err);
    }
  }
}
