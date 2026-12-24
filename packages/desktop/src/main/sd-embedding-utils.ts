/**
 * SD Embedding Utilities
 *
 * Background indexing helpers that trigger embedding indexing for notes in a storage
 * directory. Used when an SD is added, at startup, and when the semantic search
 * feature flag is enabled.
 *
 * All functions respect the SemanticSearchEnabled app state flag.
 */

import type { SqliteDatabase } from './database';
import type { EmbeddingIndexer } from './services/embedding-indexer';

/**
 * Index all non-deleted notes in a specific storage directory.
 * Called after a new SD is added and note discovery completes.
 *
 * EmbeddingIndexer.indexNote is idempotent — it uses content hashes to skip
 * sections that haven't changed, so re-indexing already-indexed notes is cheap.
 */
export async function indexAllNotesForSD(
  sdId: string,
  database: SqliteDatabase,
  embeddingIndexer: EmbeddingIndexer
): Promise<void> {
  const enabled = await database.getState('semanticSearchEnabled');
  if (enabled === 'false') return;

  const adapter = database.getAdapter();
  const rows = await adapter.all<{ id: string; sd_id: string; content_text: string | null }>(
    `SELECT id, sd_id, content_text FROM notes WHERE deleted = 0 AND sd_id = ?`,
    [sdId]
  );

  console.log(`[Embedding] indexAllNotesForSD: ${rows.length} note(s) in SD ${sdId}`);

  for (const row of rows) {
    if (!row.content_text?.trim()) continue;
    try {
      await embeddingIndexer.indexNote(row.id, row.sd_id, row.content_text);
    } catch (err) {
      console.error(`[Embedding] Failed to index ${row.id}:`, err);
    }
  }
}

/**
 * Index all non-deleted notes that have no existing embedding rows.
 * Called at startup (after discovery) and when semantic search is first enabled.
 *
 * Uses a LEFT JOIN to find notes with no rows in note_section_embeddings.
 */
export async function indexNotesWithMissingEmbeddings(
  database: SqliteDatabase,
  embeddingIndexer: EmbeddingIndexer
): Promise<void> {
  const enabled = await database.getState('semanticSearchEnabled');
  if (enabled === 'false') return;

  const adapter = database.getAdapter();
  const rows = await adapter.all<{ id: string; sd_id: string; content_text: string | null }>(
    `SELECT n.id, n.sd_id, n.content_text
     FROM notes n
     LEFT JOIN note_section_embeddings nse ON n.id = nse.note_id
     WHERE n.deleted = 0 AND n.content_text IS NOT NULL AND nse.note_id IS NULL`
  );

  if (rows.length === 0) return;

  console.log(`[Embedding] indexNotesWithMissingEmbeddings: ${rows.length} note(s) to index`);

  for (const row of rows) {
    if (!row.content_text?.trim()) continue;
    try {
      await embeddingIndexer.indexNote(row.id, row.sd_id, row.content_text);
    } catch (err) {
      console.error(`[Embedding] Failed to index ${row.id}:`, err);
    }
  }
}
