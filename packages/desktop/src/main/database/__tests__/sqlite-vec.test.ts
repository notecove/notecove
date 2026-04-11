/**
 * Tests for sqlite-vec extension loading and basic vector operations.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';

describe('sqlite-vec extension', () => {
  let adapter: BetterSqliteAdapter;
  let db: SqliteDatabase;
  let dbPath: string;

  beforeEach(async () => {
    dbPath = join(tmpdir(), `test-sqlite-vec-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();
  });

  afterEach(async () => {
    await db.close();
    try {
      await rm(dbPath);
    } catch {
      // Ignore cleanup errors
    }
  });

  it('should load sqlite-vec and return a version string', async () => {
    const result = await adapter.get<{ version: string }>('SELECT vec_version() as version');
    expect(result).not.toBeNull();
    expect(result!.version).toMatch(/^v\d+\.\d+\.\d+/);
  });

  it('should compute cosine distance between orthogonal vectors', async () => {
    const result = await adapter.get<{ distance: number }>(
      `SELECT vec_distance_cosine(vec_f32('[1.0, 0.0, 0.0]'), vec_f32('[0.0, 1.0, 0.0]')) as distance`
    );
    expect(result).not.toBeNull();
    // Orthogonal vectors: cosine distance = 1.0
    expect(result!.distance).toBeCloseTo(1.0, 5);
  });

  it('should compute cosine distance of 0 for identical vectors', async () => {
    const result = await adapter.get<{ distance: number }>(
      `SELECT vec_distance_cosine(vec_f32('[1.0, 2.0, 3.0]'), vec_f32('[1.0, 2.0, 3.0]')) as distance`
    );
    expect(result).not.toBeNull();
    expect(result!.distance).toBeCloseTo(0.0, 5);
  });

  it('should accept Float32Array buffers as vector parameters', async () => {
    const vec1 = new Float32Array([1.0, 0.0, 0.0]);
    const vec2 = new Float32Array([0.0, 1.0, 0.0]);
    const result = await adapter.get<{ distance: number }>(
      'SELECT vec_distance_cosine(vec_f32(?), vec_f32(?)) as distance',
      [Buffer.from(vec1.buffer), Buffer.from(vec2.buffer)]
    );
    expect(result).not.toBeNull();
    expect(result!.distance).toBeCloseTo(1.0, 5);
  });

  it('should store and retrieve embeddings as BLOBs for distance computation', async () => {
    await adapter.exec(`
      CREATE TABLE test_embeddings (
        id TEXT PRIMARY KEY,
        embedding BLOB
      )
    `);

    const embedding = new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5]);
    await adapter.exec('INSERT INTO test_embeddings (id, embedding) VALUES (?, ?)', [
      'test-1',
      Buffer.from(embedding.buffer),
    ]);

    // Distance to itself should be 0
    const result = await adapter.get<{ distance: number }>(
      `SELECT vec_distance_cosine(vec_f32(embedding), vec_f32(?)) as distance
       FROM test_embeddings WHERE id = ?`,
      [Buffer.from(embedding.buffer), 'test-1']
    );
    expect(result).not.toBeNull();
    expect(result!.distance).toBeCloseTo(0.0, 5);
  });
});
