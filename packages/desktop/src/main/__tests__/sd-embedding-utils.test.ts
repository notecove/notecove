/**
 * Tests for SD Embedding Utilities
 *
 * Tests the indexAllNotesForSD and indexNotesWithMissingEmbeddings helper functions.
 */

import { indexAllNotesForSD, indexNotesWithMissingEmbeddings } from '../sd-embedding-utils';

describe('indexAllNotesForSD', () => {
  function createMockAdapter(rows: { id: string; sd_id: string; content_text: string | null }[]) {
    return {
      all: jest.fn().mockResolvedValue(rows),
    };
  }

  function createMockDatabase(
    adapterRows: { id: string; sd_id: string; content_text: string | null }[],
    semanticEnabled = 'true'
  ) {
    const adapter = createMockAdapter(adapterRows);
    return {
      getAdapter: jest.fn().mockReturnValue(adapter),
      getState: jest.fn().mockImplementation((key: string) => {
        if (key === 'semanticSearchEnabled') return Promise.resolve(semanticEnabled);
        return Promise.resolve(null);
      }),
      _adapter: adapter,
    };
  }

  function createMockEmbeddingIndexer() {
    return {
      indexNote: jest.fn().mockResolvedValue(undefined),
    };
  }

  it('calls indexNote for each non-deleted note in the SD', async () => {
    const rows = [
      { id: 'note-1', sd_id: 'sd-1', content_text: 'Hello world' },
      { id: 'note-2', sd_id: 'sd-1', content_text: 'Another note' },
    ];
    const database = createMockDatabase(rows);
    const embeddingIndexer = createMockEmbeddingIndexer();

    await indexAllNotesForSD('sd-1', database as any, embeddingIndexer as any);

    expect(embeddingIndexer.indexNote).toHaveBeenCalledTimes(2);
    expect(embeddingIndexer.indexNote).toHaveBeenCalledWith('note-1', 'sd-1', 'Hello world');
    expect(embeddingIndexer.indexNote).toHaveBeenCalledWith('note-2', 'sd-1', 'Another note');
  });

  it('skips notes with no content', async () => {
    const rows = [
      { id: 'note-1', sd_id: 'sd-1', content_text: 'Has content' },
      { id: 'note-2', sd_id: 'sd-1', content_text: null },
      { id: 'note-3', sd_id: 'sd-1', content_text: '   ' },
    ];
    const database = createMockDatabase(rows);
    const embeddingIndexer = createMockEmbeddingIndexer();

    await indexAllNotesForSD('sd-1', database as any, embeddingIndexer as any);

    expect(embeddingIndexer.indexNote).toHaveBeenCalledTimes(1);
    expect(embeddingIndexer.indexNote).toHaveBeenCalledWith('note-1', 'sd-1', 'Has content');
  });

  it('skips all indexing when SemanticSearchEnabled is false', async () => {
    const rows = [{ id: 'note-1', sd_id: 'sd-1', content_text: 'Hello world' }];
    const database = createMockDatabase(rows, 'false');
    const embeddingIndexer = createMockEmbeddingIndexer();

    await indexAllNotesForSD('sd-1', database as any, embeddingIndexer as any);

    expect(embeddingIndexer.indexNote).not.toHaveBeenCalled();
  });

  it('indexes when SemanticSearchEnabled flag is unset (default = enabled)', async () => {
    const rows = [{ id: 'note-1', sd_id: 'sd-1', content_text: 'Hello world' }];
    const database = createMockDatabase(rows, null as unknown as string);
    const embeddingIndexer = createMockEmbeddingIndexer();

    await indexAllNotesForSD('sd-1', database as any, embeddingIndexer as any);

    expect(embeddingIndexer.indexNote).toHaveBeenCalledTimes(1);
    expect(embeddingIndexer.indexNote).toHaveBeenCalledWith('note-1', 'sd-1', 'Hello world');
  });

  it('queries only notes for the specified SD', async () => {
    const rows: { id: string; sd_id: string; content_text: string | null }[] = [];
    const database = createMockDatabase(rows);
    const embeddingIndexer = createMockEmbeddingIndexer();

    await indexAllNotesForSD('sd-specific', database as any, embeddingIndexer as any);

    expect(database._adapter.all).toHaveBeenCalledWith(expect.stringContaining('sd_id = ?'), [
      'sd-specific',
    ]);
  });
});

describe('indexNotesWithMissingEmbeddings', () => {
  function createMockDatabase(
    rows: { id: string; sd_id: string; content_text: string | null }[],
    semanticEnabled = 'true'
  ) {
    const adapter = {
      all: jest.fn().mockResolvedValue(rows),
    };
    return {
      getAdapter: jest.fn().mockReturnValue(adapter),
      getState: jest.fn().mockImplementation((key: string) => {
        if (key === 'semanticSearchEnabled') return Promise.resolve(semanticEnabled);
        return Promise.resolve(null);
      }),
      _adapter: adapter,
    };
  }

  function createMockEmbeddingIndexer() {
    return {
      indexNote: jest.fn().mockResolvedValue(undefined),
    };
  }

  it('calls indexNote only for notes with no existing embeddings', async () => {
    // The SQL query uses a LEFT JOIN to find notes with no embedding rows
    const rows = [{ id: 'note-unindexed', sd_id: 'sd-1', content_text: 'Needs indexing' }];
    const database = createMockDatabase(rows);
    const embeddingIndexer = createMockEmbeddingIndexer();

    await indexNotesWithMissingEmbeddings(database as any, embeddingIndexer as any);

    expect(embeddingIndexer.indexNote).toHaveBeenCalledTimes(1);
    expect(embeddingIndexer.indexNote).toHaveBeenCalledWith(
      'note-unindexed',
      'sd-1',
      'Needs indexing'
    );
  });

  it('does not call indexNote when all notes already have embeddings (empty query result)', async () => {
    const rows: { id: string; sd_id: string; content_text: string | null }[] = [];
    const database = createMockDatabase(rows);
    const embeddingIndexer = createMockEmbeddingIndexer();

    await indexNotesWithMissingEmbeddings(database as any, embeddingIndexer as any);

    expect(embeddingIndexer.indexNote).not.toHaveBeenCalled();
  });

  it('skips all indexing when SemanticSearchEnabled is false', async () => {
    const rows = [{ id: 'note-1', sd_id: 'sd-1', content_text: 'Hello world' }];
    const database = createMockDatabase(rows, 'false');
    const embeddingIndexer = createMockEmbeddingIndexer();

    await indexNotesWithMissingEmbeddings(database as any, embeddingIndexer as any);

    expect(embeddingIndexer.indexNote).not.toHaveBeenCalled();
  });

  it('indexes when SemanticSearchEnabled flag is unset (default = enabled)', async () => {
    const rows = [{ id: 'note-1', sd_id: 'sd-1', content_text: 'Needs indexing' }];
    const database = createMockDatabase(rows, null as unknown as string);
    const embeddingIndexer = createMockEmbeddingIndexer();

    await indexNotesWithMissingEmbeddings(database as any, embeddingIndexer as any);

    expect(embeddingIndexer.indexNote).toHaveBeenCalledTimes(1);
    expect(embeddingIndexer.indexNote).toHaveBeenCalledWith('note-1', 'sd-1', 'Needs indexing');
  });

  it('uses LEFT JOIN query to find notes missing embeddings', async () => {
    const rows: { id: string; sd_id: string; content_text: string | null }[] = [];
    const database = createMockDatabase(rows);
    const embeddingIndexer = createMockEmbeddingIndexer();

    await indexNotesWithMissingEmbeddings(database as any, embeddingIndexer as any);

    expect(database._adapter.all).toHaveBeenCalledWith(
      expect.stringMatching(/LEFT JOIN.*note_section_embeddings/is)
    );
  });
});
