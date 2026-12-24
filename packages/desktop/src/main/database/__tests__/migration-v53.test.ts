/**
 * Migration v52 -> v53 Tests (GH #54)
 *
 * Tests that kanban_columns gains a nullable `sort_json` column, that BoardRepository
 * round-trips a column's sort, and that the schema version is bumped to 53.
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';
import { BoardRepository } from '../board-repository';

describe('Migration v52 -> v53', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  const sortJson = JSON.stringify({ criteria: [{ key: 'priority', direction: 'asc' }] });

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    await adapter.exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, created, modified)
       VALUES ('p1', 'sd-1', 'Project', 'PRJ', 1000, 1000)`
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version 53', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
    expect(version).toBeGreaterThanOrEqual(53);
  });

  it('adds a nullable sort_json column to kanban_columns', async () => {
    const cols = await adapter.all<{ name: string; notnull: number }>(
      `PRAGMA table_info(kanban_columns)`
    );
    const col = cols.find((c) => c.name === 'sort_json');
    expect(col).toBeDefined();
    expect(col?.notnull).toBe(0);
  });

  it('round-trips a column sort through BoardRepository', async () => {
    const repo = new BoardRepository(adapter);
    await repo.upsertBoard('p1', {
      id: 'b1',
      name: 'Board',
      boardType: 'custom',
      columns: [
        { id: 'c1', name: 'Sorted', order: 0, sort: sortJson },
        { id: 'c2', name: 'Manual', order: 1 },
      ],
    } as never);

    const columns = await repo.getColumns('p1', 'b1');
    expect(columns[0]?.sort).toBe(sortJson);
    expect(columns[1]).not.toHaveProperty('sort');
  });

  it('syncBoardsFromCrdt replaces a changed sort', async () => {
    const repo = new BoardRepository(adapter);
    const board = (sort?: string) =>
      ({
        id: 'b1',
        name: 'Board',
        boardType: 'custom',
        columns: [{ id: 'c1', name: 'Col', order: 0, ...(sort ? { sort } : {}) }],
      }) as never;

    await repo.syncBoardsFromCrdt('p1', [board(sortJson)]);
    expect((await repo.getColumns('p1', 'b1'))[0]?.sort).toBe(sortJson);

    await repo.syncBoardsFromCrdt('p1', [board()]);
    expect((await repo.getColumns('p1', 'b1'))[0]).not.toHaveProperty('sort');
  });
});
