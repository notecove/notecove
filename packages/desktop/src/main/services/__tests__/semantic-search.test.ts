/**
 * Semantic Search Tests
 *
 * Tests for vector-based semantic search over note/task section embeddings.
 * Uses a mock embed function with known vectors to verify ranking behavior.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../../database/adapter';
import { SqliteDatabase } from '../../database/database';
import { EmbeddingIndexer } from '../embedding-indexer';
import { SemanticSearchService } from '../semantic-search';
import { EMBEDDING_DIMENSIONS } from '../embedding-service';
import type { NoteCache, EntityId } from '@notecove/shared';

/**
 * Create a unit vector pointing primarily along dimension `dim`.
 * This gives us deterministic, geometrically predictable vectors:
 * vectors with the same `dim` are identical (distance ≈ 0),
 * vectors with different `dim` are nearly orthogonal (distance ≈ 1).
 */
function makeVector(dim: number): Float32Array {
  const vec = new Float32Array(EMBEDDING_DIMENSIONS);
  vec[dim % EMBEDDING_DIMENSIONS] = 1.0;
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

describe('SemanticSearchService', () => {
  let adapter: BetterSqliteAdapter;
  let db: SqliteDatabase;
  let dbPath: string;
  let searchService: SemanticSearchService;

  // Track which vector each "document" maps to so we can control query→result similarity
  let embedMap: Map<string, Float32Array>;

  function mockEmbed(text: string): Float32Array {
    const vec = embedMap.get(text);
    if (vec) return vec;
    // Fallback: deterministic but arbitrary vector
    const fallback = new Float32Array(EMBEDDING_DIMENSIONS);
    for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
      fallback[i] = Math.sin(text.charCodeAt(i % text.length) + i) * 0.5;
    }
    return fallback;
  }

  beforeEach(async () => {
    dbPath = join(tmpdir(), `test-semantic-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    embedMap = new Map();
    searchService = new SemanticSearchService(adapter, mockEmbed);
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

  async function indexNote(noteId: string, sdId: string, contentText: string): Promise<void> {
    const indexer = new EmbeddingIndexer(adapter, mockEmbed);
    await indexer.indexNote(noteId, sdId, contentText);
  }

  describe('searchSemantic', () => {
    it('should return notes ranked by cosine similarity', async () => {
      // Setup: note-close gets vector similar to query, note-far gets orthogonal vector
      const closeContent = 'Close to query';
      const farContent = 'Far from query';
      const queryText = 'my search query';

      embedMap.set(closeContent, makeVector(0)); // dim 0
      embedMap.set(farContent, makeVector(1)); // dim 1 (orthogonal)
      embedMap.set(queryText, makeVector(0)); // query also dim 0

      const noteClose = createNote({
        id: 'note-close' as EntityId,
        title: 'Close Note',
        contentText: closeContent,
      });
      const noteFar = createNote({
        id: 'note-far' as EntityId,
        title: 'Far Note',
        contentText: farContent,
      });
      await insertNote(noteClose);
      await insertNote(noteFar);
      await indexNote(noteClose.id, noteClose.sdId, closeContent);
      await indexNote(noteFar.id, noteFar.sdId, farContent);

      const results = await searchService.searchSemantic(queryText, 10);

      expect(results.length).toBe(2);
      expect(results[0]!.noteId).toBe('note-close');
      expect(results[1]!.noteId).toBe('note-far');
      // First result should have lower distance (more similar)
      expect(results[0]!.distance).toBeLessThan(results[1]!.distance);
    });

    it('should respect the limit parameter', async () => {
      // Create 5 notes
      for (let i = 0; i < 5; i++) {
        const content = `Note ${i} content`;
        embedMap.set(content, makeVector(i));
        const note = createNote({
          id: `note-${i}`,
          title: `Note ${i}`,
          contentText: content,
        });
        await insertNote(note);
        await indexNote(note.id, note.sdId, content);
      }

      embedMap.set('query', makeVector(0));
      const results = await searchService.searchSemantic('query', 3);
      expect(results.length).toBe(3);
    });

    it('should exclude deleted notes', async () => {
      const content = 'Some content';
      embedMap.set(content, makeVector(0));
      embedMap.set('query', makeVector(0));

      const note = createNote({
        id: 'note-deleted' as EntityId,
        title: 'Deleted Note',
        contentText: content,
        deleted: true,
      });
      await insertNote(note);
      await indexNote(note.id, note.sdId, content);

      const results = await searchService.searchSemantic('query', 10);
      expect(results.length).toBe(0);
    });

    it('should return empty array when no embeddings exist', async () => {
      embedMap.set('query', makeVector(0));
      const results = await searchService.searchSemantic('query', 10);
      expect(results.length).toBe(0);
    });

    it('should deduplicate by note_id (best section per note)', async () => {
      // A note with two sections — both get embedded, but only the best match should appear
      const content = `Intro section text

## Heading One

Section one content about cats`;

      // Map section texts to different vectors
      embedMap.set('Intro section text', makeVector(0));
      embedMap.set(
        `## Heading One

Section one content about cats`,
        makeVector(1)
      );
      // Query aligns with section 0 (intro)
      embedMap.set('query about intro', makeVector(0));

      const note = createNote({
        id: 'note-multi' as EntityId,
        title: 'Multi Section Note',
        contentText: content,
      });
      await insertNote(note);
      await indexNote(note.id, note.sdId, content);

      const results = await searchService.searchSemantic('query about intro', 10);

      // Should have exactly 1 result (deduplicated)
      expect(results.length).toBe(1);
      expect(results[0]!.noteId).toBe('note-multi');
    });

    it('should include heading info from the best matching section', async () => {
      const content = `## My Heading

Some content under the heading`;

      embedMap.set(
        `## My Heading

Some content under the heading`,
        makeVector(0)
      );
      embedMap.set('query', makeVector(0));

      const note = createNote({
        id: 'note-heading' as EntityId,
        title: 'Heading Note',
        contentText: content,
      });
      await insertNote(note);
      await indexNote(note.id, note.sdId, content);

      const results = await searchService.searchSemantic('query', 10);

      expect(results.length).toBe(1);
      expect(results[0]!.heading).toBe('My Heading');
      expect(results[0]!.headingId).toBe('my-heading');
    });
  });

  describe('findSimilarNotes', () => {
    it('returns empty array when note has no embeddings', async () => {
      const note = createNote({ id: 'note-no-embed' as EntityId });
      await insertNote(note);
      // Not indexed — no embeddings in DB

      const results = await searchService.findSimilarNotes('note-no-embed', 5);
      expect(results).toEqual([]);
    });

    it('excludes the source note from results', async () => {
      const content = 'Some content about cats';
      embedMap.set(content, makeVector(0));

      const note = createNote({ id: 'note-src' as EntityId, contentText: content });
      await insertNote(note);
      await indexNote(note.id, note.sdId, content);

      const results = await searchService.findSimilarNotes('note-src', 10);
      expect(results.every((r) => r.noteId !== 'note-src')).toBe(true);
    });

    it('ranks closer notes higher', async () => {
      const srcContent = 'Source note content';
      const closeContent = 'Close to source';
      const farContent = 'Far from source';

      // Source and "close" share vector 0; "far" gets vector 1 (orthogonal)
      embedMap.set(srcContent, makeVector(0));
      embedMap.set(closeContent, makeVector(0));
      embedMap.set(farContent, makeVector(1));

      const noteSrc = createNote({ id: 'note-src' as EntityId, contentText: srcContent });
      const noteClose = createNote({
        id: 'note-close' as EntityId,
        title: 'Close Note',
        contentText: closeContent,
      });
      const noteFar = createNote({
        id: 'note-far' as EntityId,
        title: 'Far Note',
        contentText: farContent,
      });

      await insertNote(noteSrc);
      await insertNote(noteClose);
      await insertNote(noteFar);
      await indexNote(noteSrc.id, noteSrc.sdId, srcContent);
      await indexNote(noteClose.id, noteClose.sdId, closeContent);
      await indexNote(noteFar.id, noteFar.sdId, farContent);

      const results = await searchService.findSimilarNotes('note-src', 10);

      expect(results.length).toBe(2);
      // close note should score higher than far note
      const closeResult = results.find((r) => r.noteId === 'note-close');
      const farResult = results.find((r) => r.noteId === 'note-far');
      expect(closeResult).toBeDefined();
      expect(farResult).toBeDefined();
      expect(closeResult!.score).toBeGreaterThan(farResult!.score);
    });

    it('boosts notes with more inbound links', async () => {
      const srcContent = 'Source content';
      const contentA = 'Content A';
      const contentB = 'Content B';

      // Both candidate notes are at same cosine distance from source
      embedMap.set(srcContent, makeVector(0));
      embedMap.set(contentA, makeVector(0));
      embedMap.set(contentB, makeVector(0));

      const noteSrc = createNote({ id: 'src' as EntityId, contentText: srcContent });
      const noteA = createNote({
        id: 'note-a' as EntityId,
        title: 'Note A',
        contentText: contentA,
      });
      const noteB = createNote({
        id: 'note-b' as EntityId,
        title: 'Note B',
        contentText: contentB,
      });

      await insertNote(noteSrc);
      await insertNote(noteA);
      await insertNote(noteB);
      await indexNote(noteSrc.id, noteSrc.sdId, srcContent);
      await indexNote(noteA.id, noteA.sdId, contentA);
      await indexNote(noteB.id, noteB.sdId, contentB);

      // Insert three extra notes to act as linkers (FK constraint requires them to exist)
      for (const linkerId of ['linker-1', 'linker-2', 'linker-3']) {
        const linker = createNote({ id: linkerId, title: `Linker ${linkerId}` });
        await insertNote(linker);
      }

      // Give note-a 3 inbound links, note-b 0
      await adapter.exec(`INSERT INTO note_links (source_note_id, target_note_id) VALUES (?, ?)`, [
        'linker-1',
        'note-a',
      ]);
      await adapter.exec(`INSERT INTO note_links (source_note_id, target_note_id) VALUES (?, ?)`, [
        'linker-2',
        'note-a',
      ]);
      await adapter.exec(`INSERT INTO note_links (source_note_id, target_note_id) VALUES (?, ?)`, [
        'linker-3',
        'note-a',
      ]);

      const results = await searchService.findSimilarNotes('src', 10);

      const resultA = results.find((r) => r.noteId === 'note-a');
      const resultB = results.find((r) => r.noteId === 'note-b');
      expect(resultA).toBeDefined();
      expect(resultB).toBeDefined();
      expect(resultA!.inboundLinkCount).toBe(3);
      expect(resultB!.inboundLinkCount).toBe(0);
      // Note A has identical similarity but more links → higher score
      expect(resultA!.score).toBeGreaterThan(resultB!.score);
    });

    it('respects the limit parameter', async () => {
      const srcContent = 'Source content';
      embedMap.set(srcContent, makeVector(0));

      const noteSrc = createNote({ id: 'src' as EntityId, contentText: srcContent });
      await insertNote(noteSrc);
      await indexNote(noteSrc.id, noteSrc.sdId, srcContent);

      // Create 6 candidate notes all similar to source
      for (let i = 0; i < 6; i++) {
        const content = `Candidate note ${i}`;
        embedMap.set(content, makeVector(0));
        const note = createNote({
          id: `note-${i}`,
          title: `Note ${i}`,
          contentText: content,
        });
        await insertNote(note);
        await indexNote(note.id, note.sdId, content);
      }

      const results = await searchService.findSimilarNotes('src', 3);
      expect(results.length).toBe(3);
    });

    it('excludes deleted notes from results', async () => {
      const srcContent = 'Source content';
      const deletedContent = 'Deleted note content';
      embedMap.set(srcContent, makeVector(0));
      embedMap.set(deletedContent, makeVector(0));

      const noteSrc = createNote({ id: 'src' as EntityId, contentText: srcContent });
      const noteDeleted = createNote({
        id: 'note-del' as EntityId,
        contentText: deletedContent,
        deleted: true,
      });

      await insertNote(noteSrc);
      await insertNote(noteDeleted);
      await indexNote(noteSrc.id, noteSrc.sdId, srcContent);
      await indexNote(noteDeleted.id, noteDeleted.sdId, deletedContent);

      const results = await searchService.findSimilarNotes('src', 10);
      expect(results.every((r) => r.noteId !== 'note-del')).toBe(true);
    });
  });
});
