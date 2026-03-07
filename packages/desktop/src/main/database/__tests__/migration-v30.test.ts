/**
 * Migration v29 → v30 Tests
 *
 * Tests that the `color` column has been removed from the tasks table.
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';

describe('Migration v29 → v30', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('should have schema version matching SCHEMA_VERSION', async () => {
    const version = await ctx.db.getCurrentVersion();
    expect(version).toBe(SCHEMA_VERSION);
  });

  describe('tasks table color column removal', () => {
    it('should NOT have a color column in the tasks table', async () => {
      const columns = await adapter.all<{ name: string }>(`PRAGMA table_info('tasks')`);
      const columnNames = columns.map((c) => c.name);
      expect(columnNames).not.toContain('color');
    });

    it('should still accept task inserts without color', async () => {
      // Insert prerequisite: a project
      await adapter.exec(
        `INSERT INTO projects (id, sd_id, name, slug_prefix, purged, created, modified)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ['proj-1', 'sd-1', 'Test Project', 'TEST', 0, Date.now(), Date.now()]
      );

      // Insert a note (task's parent record)
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['task-1', 'Test Task', 'sd-1', null, Date.now(), Date.now(), 0, 0, '', '']
      );

      // Insert into tasks table - no color column
      await adapter.exec(
        `INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, parent_task_id, position, list_position, folder_list_position, created, modified)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['task-1', 'proj-1', 'todo', 3, null, null, 'a0', 'a0', null, Date.now(), Date.now()]
      );

      const row = await adapter.get<{ note_id: string }>(
        'SELECT note_id FROM tasks WHERE note_id = ?',
        ['task-1']
      );
      expect(row).not.toBeNull();
      expect(row!.note_id).toBe('task-1');
    });
  });
});
