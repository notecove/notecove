/**
 * One-time headings_json backfill.
 *
 * Notes cached before the Phase 1 extraction fix may have headings_json
 * contaminated with literal formatting tags (e.g. "<bold>Summary</bold>"
 * instead of "Summary"). This re-extracts headings from each note's CRDT
 * document using the fixed extractor and corrects the cache.
 *
 * This can't run as a normal schema-repository.ts migration because those
 * run before the CRDT manager exists. Instead it runs once, after the CRDT
 * manager and all SDs are ready at startup, and uses the schema_version
 * table purely as a completion marker: recordVersion() is only called after
 * a full, uninterrupted pass over every note succeeds, so a failure mid-run
 * leaves the version unrecorded and the whole pass retries next startup.
 */

import { extractHeadingsFromFragment } from '@notecove/shared';
import type { CRDTManager } from './crdt';
import type { SqliteDatabase } from './database';

export const HEADINGS_BACKFILL_SCHEMA_VERSION = 51;

export async function runHeadingsBackfill(
  database: SqliteDatabase,
  crdtManager: CRDTManager
): Promise<void> {
  const currentVersion = await database.getCurrentVersion();
  if (currentVersion !== null && currentVersion >= HEADINGS_BACKFILL_SCHEMA_VERSION) {
    return;
  }

  const noteRepo = database.getNoteRepository();
  const notes = await noteRepo.getNotesForHeadingsBackfill();

  for (const note of notes) {
    try {
      await crdtManager.loadNote(note.id, note.sdId);
      try {
        const fragment = crdtManager.getDocument(note.id)?.getXmlFragment('content');
        if (fragment) {
          const headings = extractHeadingsFromFragment(fragment);
          const headingsJson = headings.length > 0 ? JSON.stringify(headings) : null;
          if (headingsJson !== note.headingsJson) {
            await noteRepo.updateNoteHeadingsCache(note.id, headingsJson);
          }
        }
      } finally {
        await crdtManager.unloadNote(note.id);
      }
    } catch (err) {
      // A single corrupted/missing note must not block the rest of the pass —
      // otherwise recordVersion() below never runs and the whole backfill
      // retries from scratch (and re-fails on the same note) every startup.
      console.error(`[HeadingsBackfill] Failed to backfill note ${note.id}:`, err);
    }
  }

  await database.recordVersion(
    HEADINGS_BACKFILL_SCHEMA_VERSION,
    'Backfilled headings_json to remove formatting-tag contamination'
  );
}
