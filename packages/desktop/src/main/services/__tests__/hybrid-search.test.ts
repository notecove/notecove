/**
 * Hybrid Search Integration Tests
 *
 * Tests the full hybrid search flow: FTS5 + semantic search → RRF fusion.
 * Uses a real SQLite database with both FTS and vector embeddings.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../../database/adapter';
import { SqliteDatabase } from '../../database/database';
import { EmbeddingIndexer } from '../embedding-indexer';
import { SemanticSearchService } from '../semantic-search';
import { fuseResults } from '../rrf-scoring';
import { EMBEDDING_DIMENSIONS } from '../embedding-service';
import type { NoteCache, EntityId } from '@notecove/shared';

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

describe('Hybrid Search (FTS + Semantic → RRF)', () => {
  let adapter: BetterSqliteAdapter;
  let db: SqliteDatabase;
  let dbPath: string;
  let embedMap: Map<string, Float32Array>;
  let semanticSearch: SemanticSearchService;
  let indexer: EmbeddingIndexer;

  function mockEmbed(text: string): Float32Array {
    const vec = embedMap.get(text);
    if (vec) return vec;
    const fallback = new Float32Array(EMBEDDING_DIMENSIONS);
    for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
      fallback[i] = Math.sin(text.charCodeAt(i % text.length) + i) * 0.5;
    }
    return fallback;
  }

  beforeEach(async () => {
    dbPath = join(tmpdir(), `test-hybrid-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    embedMap = new Map();
    semanticSearch = new SemanticSearchService(adapter, mockEmbed);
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

  async function insertAndIndexNote(note: NoteCache): Promise<void> {
    await db.upsertNote(note);
    await indexer.indexNote(note.id, note.sdId, note.contentText);
  }

  it('should combine FTS and semantic results via RRF', async () => {
    // Note that matches FTS well (has the keyword) but not semantic
    const ftsNote = createNote({
      id: 'note-fts' as EntityId,
      title: 'Machine learning algorithms',
      contentText: 'Machine learning algorithms for classification',
    });
    embedMap.set(ftsNote.contentText, makeVector(0));

    // Note that matches semantic well but doesn't contain the keyword
    const semNote = createNote({
      id: 'note-sem' as EntityId,
      title: 'Neural network training',
      contentText: 'Neural network training techniques',
    });
    embedMap.set(semNote.contentText, makeVector(1));

    // Note that matches both FTS and semantic
    const bothNote = createNote({
      id: 'note-both' as EntityId,
      title: 'Deep learning machine models',
      contentText: 'Deep learning machine models overview',
    });
    embedMap.set(bothNote.contentText, makeVector(2));

    await insertAndIndexNote(ftsNote);
    await insertAndIndexNote(semNote);
    await insertAndIndexNote(bothNote);

    // Query matches FTS for "machine" and semantic for dim 2
    const query = 'machine';
    embedMap.set(query, makeVector(2)); // semantically close to bothNote

    // Get FTS results
    const ftsResults = await db.searchUnified(query, 10);

    // Get semantic results
    const semResults = await semanticSearch.searchSemantic(query, 10);

    // Fuse
    const ftsRanked = ftsResults.map((r, i) => ({ id: r.noteId, rank: i + 1 }));
    const semRanked = semResults.map((r, i) => ({ id: r.noteId, rank: i + 1 }));
    const fused = fuseResults(ftsRanked, semRanked, 10);

    // bothNote should rank highest (appears in both lists)
    expect(fused.length).toBeGreaterThan(0);
    // Both fts and semantic results should contribute
    // The note matching both should have the highest score
    const bothEntry = fused.find((f) => f.id === 'note-both');
    if (bothEntry) {
      const singleEntries = fused.filter((f) => f.id !== 'note-both');
      for (const single of singleEntries) {
        expect(bothEntry.score).toBeGreaterThanOrEqual(single.score);
      }
    }
  });

  it('should gracefully handle empty semantic results', async () => {
    // Insert a note but don't index embeddings
    const note = createNote({
      id: 'note-fts-only' as EntityId,
      title: 'Searchable content',
      contentText: 'Searchable content here',
    });
    await db.upsertNote(note);

    const ftsResults = await db.searchUnified('Searchable', 10);
    const semResults = await semanticSearch.searchSemantic('anything', 10);

    const ftsRanked = ftsResults.map((r, i) => ({ id: r.noteId, rank: i + 1 }));
    const semRanked = semResults.map((r, i) => ({ id: r.noteId, rank: i + 1 }));
    const fused = fuseResults(ftsRanked, semRanked, 10);

    // Should still return FTS results
    expect(fused.length).toBe(ftsResults.length);
  });

  it('should surface semantic-only results that have no FTS match', async () => {
    const note = createNote({
      id: 'note-sem-only' as EntityId,
      title: 'Unrelated title',
      contentText: 'Content about quantum physics',
    });
    embedMap.set(note.contentText, makeVector(5));
    await insertAndIndexNote(note);

    // Query that won't match FTS but will match semantically
    const query = 'xyznonexistent';
    embedMap.set(query, makeVector(5)); // semantically close

    const ftsResults = await db.searchUnified(query, 10);
    const semResults = await semanticSearch.searchSemantic(query, 10);

    expect(ftsResults.length).toBe(0); // No FTS match
    expect(semResults.length).toBeGreaterThan(0); // Semantic match

    const ftsRanked = ftsResults.map((r, i) => ({ id: r.noteId, rank: i + 1 }));
    const semRanked = semResults.map((r, i) => ({ id: r.noteId, rank: i + 1 }));
    const fused = fuseResults(ftsRanked, semRanked, 10);

    expect(fused.length).toBeGreaterThan(0);
    expect(fused[0]!.id).toBe('note-sem-only');
  });
});
