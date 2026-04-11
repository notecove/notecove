/**
 * Embedding Indexer Tests
 *
 * Tests for the background indexing pipeline that computes and stores
 * embeddings for note/task sections.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../../database/adapter';
import { SqliteDatabase } from '../../database/database';
import { EmbeddingIndexer } from '../embedding-indexer';
import { EMBEDDING_DIMENSIONS, MODEL_NAME } from '../embedding-service';
import type { NoteCache, EntityId } from '@notecove/shared';

// Mock embedding function that returns deterministic vectors
function mockEmbed(text: string): Float32Array {
  const vec = new Float32Array(EMBEDDING_DIMENSIONS);
  // Simple deterministic hash-based vector for testing
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    vec[i] = Math.sin(text.charCodeAt(i % text.length) + i) * 0.5;
  }
  return vec;
}

function createNote(overrides: Partial<NoteCache> = {}): NoteCache {
  return {
    id: 'note-1' as EntityId,
    title: 'Test Note',
    sdId: 'sd-1',
    folderId: 'folder-1' as EntityId,
    created: Date.now(),
    modified: Date.now(),
    deleted: false,
    pinned: false,
    contentPreview: 'Test content',
    contentText: 'Test content for embedding',
    listPosition: null,
    folderListPosition: null,
    headingsJson: null,
    ...overrides,
  };
}

describe('EmbeddingIndexer', () => {
  let adapter: BetterSqliteAdapter;
  let db: SqliteDatabase;
  let dbPath: string;
  let indexer: EmbeddingIndexer;

  beforeEach(async () => {
    dbPath = join(tmpdir(), `test-indexer-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    indexer = new EmbeddingIndexer(adapter, mockEmbed);
  });

  afterEach(async () => {
    await db.close();
    try {
      await rm(dbPath);
    } catch {
      // Ignore cleanup errors
    }
  });

  async function insertNote(note: NoteCache): Promise<void> {
    await adapter.exec(
      `INSERT OR REPLACE INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text, list_position, folder_list_position, headings_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        note.id,
        note.title,
        note.sdId,
        note.folderId,
        note.created,
        note.modified,
        note.deleted ? 1 : 0,
        note.pinned ? 1 : 0,
        note.contentPreview,
        note.contentText,
        note.listPosition,
        note.folderListPosition,
        note.headingsJson,
      ]
    );
  }

  describe('indexNote', () => {
    it('should create embeddings for a simple note', async () => {
      const note = createNote({ contentText: 'Simple note content' });
      await insertNote(note);

      await indexer.indexNote(note.id, note.sdId, note.contentText);

      const rows = await adapter.all<{ note_id: string; heading: string | null }>(
        'SELECT note_id, heading FROM note_section_embeddings WHERE note_id = ?',
        [note.id]
      );
      expect(rows.length).toBeGreaterThan(0);
      expect(rows[0]!.note_id).toBe(note.id);
    });

    it('should create multiple embeddings for note with headings', async () => {
      const content = `Introduction text.

## Section One

Content for section one.

## Section Two

Content for section two.`;

      const note = createNote({ contentText: content });
      await insertNote(note);

      await indexer.indexNote(note.id, note.sdId, content);

      const rows = await adapter.all<{ heading: string | null; section_index: number }>(
        'SELECT heading, section_index FROM note_section_embeddings WHERE note_id = ? ORDER BY section_index',
        [note.id]
      );
      expect(rows).toHaveLength(3);
      expect(rows[0]!.heading).toBeNull(); // intro
      expect(rows[1]!.heading).toBe('Section One');
      expect(rows[2]!.heading).toBe('Section Two');
    });

    it('should store embeddings with correct model_version', async () => {
      const note = createNote({ contentText: 'Test content' });
      await insertNote(note);

      await indexer.indexNote(note.id, note.sdId, note.contentText);

      const row = await adapter.get<{ model_version: string }>(
        'SELECT model_version FROM note_section_embeddings WHERE note_id = ?',
        [note.id]
      );
      expect(row).not.toBeNull();
      expect(row!.model_version).toBe(MODEL_NAME);
    });

    it('should store content_hash for each section', async () => {
      const note = createNote({ contentText: 'Test content' });
      await insertNote(note);

      await indexer.indexNote(note.id, note.sdId, note.contentText);

      const row = await adapter.get<{ content_hash: string }>(
        'SELECT content_hash FROM note_section_embeddings WHERE note_id = ?',
        [note.id]
      );
      expect(row).not.toBeNull();
      expect(row!.content_hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('should store embedding as BLOB of correct size', async () => {
      const note = createNote({ contentText: 'Test content' });
      await insertNote(note);

      await indexer.indexNote(note.id, note.sdId, note.contentText);

      const row = await adapter.get<{ embedding: Buffer }>(
        'SELECT embedding FROM note_section_embeddings WHERE note_id = ?',
        [note.id]
      );
      expect(row).not.toBeNull();
      // 384 floats * 4 bytes each = 1536 bytes
      expect(row!.embedding.length).toBe(EMBEDDING_DIMENSIONS * 4);
    });
  });

  describe('content hash skip logic', () => {
    it('should skip re-embedding when content hash has not changed', async () => {
      const note = createNote({ contentText: 'Stable content' });
      await insertNote(note);

      // Index first time
      let embedCount = 0;
      const countingEmbed = (text: string): Float32Array => {
        embedCount++;
        return mockEmbed(text);
      };
      const countingIndexer = new EmbeddingIndexer(adapter, countingEmbed);

      await countingIndexer.indexNote(note.id, note.sdId, note.contentText);
      const firstCount = embedCount;
      expect(firstCount).toBe(1);

      // Index again with same content — should skip
      await countingIndexer.indexNote(note.id, note.sdId, note.contentText);
      expect(embedCount).toBe(firstCount); // No new embeddings computed
    });

    it('should re-embed when content changes', async () => {
      const note = createNote({ contentText: 'Original content' });
      await insertNote(note);

      let embedCount = 0;
      const countingEmbed = (text: string): Float32Array => {
        embedCount++;
        return mockEmbed(text);
      };
      const countingIndexer = new EmbeddingIndexer(adapter, countingEmbed);

      await countingIndexer.indexNote(note.id, note.sdId, 'Original content');
      expect(embedCount).toBe(1);

      await countingIndexer.indexNote(note.id, note.sdId, 'Modified content');
      expect(embedCount).toBe(2); // Re-embedded with new content
    });
  });

  describe('deleteEmbeddings', () => {
    it('should remove all embeddings for a note', async () => {
      const note = createNote({ contentText: 'Content to delete' });
      await insertNote(note);

      await indexer.indexNote(note.id, note.sdId, note.contentText);

      let count = await adapter.get<{ cnt: number }>(
        'SELECT COUNT(*) as cnt FROM note_section_embeddings WHERE note_id = ?',
        [note.id]
      );
      expect(count!.cnt).toBeGreaterThan(0);

      await indexer.deleteEmbeddings(note.id);

      count = await adapter.get<{ cnt: number }>(
        'SELECT COUNT(*) as cnt FROM note_section_embeddings WHERE note_id = ?',
        [note.id]
      );
      expect(count!.cnt).toBe(0);
    });
  });

  describe('getEmbeddingStats', () => {
    it('should return correct stats', async () => {
      const note1 = createNote({ id: 'note-1' as EntityId, contentText: 'First note' });
      const note2 = createNote({ id: 'note-2' as EntityId, contentText: 'Second note' });
      await insertNote(note1);
      await insertNote(note2);

      await indexer.indexNote(note1.id, note1.sdId, note1.contentText);
      await indexer.indexNote(note2.id, note2.sdId, note2.contentText);

      const stats = await indexer.getEmbeddingStats();
      expect(stats.embeddedNoteCount).toBe(2);
      expect(stats.totalSectionCount).toBe(2);
      expect(stats.modelVersion).toBe(MODEL_NAME);
    });
  });
});
