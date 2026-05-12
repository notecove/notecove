/**
 * Integration tests for MPC catalog store (getCatalogRecords + upsertRecord).
 * Uses a real SQLite in-memory DB to verify SQL correctness.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../database/adapter';
import { SqliteDatabase } from '../database/database';
import type { CatalogRecord } from '@notecove/shared';
import { getCatalogRecords, upsertRecord } from '../mpc/mpc-catalog-store';

const SD1 = 'sd-test-aaa000000001';
const SD2 = 'sd-test-bbb000000002';

describe('MPC catalog store', () => {
  let adapter: BetterSqliteAdapter;
  let db: SqliteDatabase;
  let dbPath: string;

  beforeEach(async () => {
    dbPath = join(tmpdir(), `mpc-catalog-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    // Seed storage dirs
    await adapter.exec(
      'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [SD1, 'SD1', '/sd1', SD1, Date.now(), 1]
    );
    await adapter.exec(
      'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [SD2, 'SD2', '/sd2', SD2, Date.now(), 0]
    );
  });

  afterEach(async () => {
    await adapter.close();
    await rm(dbPath, { force: true });
  });

  // ── getCatalogRecords ───────────────────────────────────────────────────────

  describe('getCatalogRecords', () => {
    it('returns empty array when no records exist', async () => {
      const result = await getCatalogRecords(adapter, [SD1]);
      expect(result).toEqual([]);
    });

    it('returns note records for the given sdKeys', async () => {
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES ('note-1', 'Test Note', ?, NULL, 1000, 2000, 0, 0, 'preview', 'full text')`,
        [SD1]
      );

      const result = await getCatalogRecords(adapter, [SD1]);
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        itemType: 'note',
        id: 'note-1',
        sdKey: SD1,
        title: 'Test Note',
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        contentPreview: 'preview',
        contentText: 'full text',
      });
    });

    it('does not return notes from other sdKeys', async () => {
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES ('note-sd2', 'Other SD Note', ?, NULL, 1000, 2000, 0, 0, 'p', 'c')`,
        [SD2]
      );

      const result = await getCatalogRecords(adapter, [SD1]);
      expect(result).toHaveLength(0);
    });

    it('returns task records (note + task metadata) for the given sdKeys', async () => {
      // Need a project first for the FK
      await adapter.exec(
        `INSERT INTO projects (id, sd_id, name, slug_prefix, created, modified, deleted)
         VALUES ('proj-1', ?, 'Project', 'PROJ', 1000, 1000, 0)`,
        [SD1]
      );
      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES ('state-1', 'proj-1', 'Todo', '#aaa', 0, 0)`
      );
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES ('task-note-1', 'Task Title', ?, NULL, 1000, 2000, 0, 0, '', '')`,
        [SD1]
      );
      await adapter.exec(
        `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified)
         VALUES ('task-note-1', 'proj-1', 'state-1', 3, 1500, 2500)`
      );

      const result = await getCatalogRecords(adapter, [SD1]);
      const task = result.find((r) => r.itemType === 'task');
      expect(task).toBeDefined();
      expect(task).toMatchObject({
        itemType: 'task',
        id: 'task-note-1',
        sdKey: SD1,
        title: 'Task Title',
        projectId: 'proj-1',
        stateId: 'state-1',
        priority: 3,
        taskCreated: 1500,
        taskModified: 2500,
      });
    });

    it('does not include task notes in the note records', async () => {
      await adapter.exec(
        `INSERT INTO projects (id, sd_id, name, slug_prefix, created, modified, deleted)
         VALUES ('proj-1', ?, 'Project', 'PROJ', 1000, 1000, 0)`,
        [SD1]
      );
      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES ('state-1', 'proj-1', 'Todo', '#aaa', 0, 0)`
      );
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES ('task-note-1', 'Task Title', ?, NULL, 1000, 2000, 0, 0, '', '')`,
        [SD1]
      );
      await adapter.exec(
        `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified)
         VALUES ('task-note-1', 'proj-1', 'state-1', 3, 1500, 2500)`
      );

      const result = await getCatalogRecords(adapter, [SD1]);
      const noteRecords = result.filter((r) => r.itemType === 'note');
      expect(noteRecords).toHaveLength(0);
    });

    it('returns folder records for the given sdKeys', async () => {
      await adapter.exec(
        `INSERT INTO folders (id, name, sd_id, parent_id, "order", deleted)
         VALUES ('folder-1', 'My Folder', ?, NULL, 5, 0)`,
        [SD1]
      );

      const result = await getCatalogRecords(adapter, [SD1]);
      const folder = result.find((r) => r.itemType === 'folder');
      expect(folder).toMatchObject({
        itemType: 'folder',
        id: 'folder-1',
        sdKey: SD1,
        name: 'My Folder',
        parentId: null,
        order: 5,
        deleted: false,
      });
    });

    it('returns project records with embedded states and types', async () => {
      await adapter.exec(
        `INSERT INTO projects (id, sd_id, name, slug_prefix, description, created, modified, deleted, purged, sort_order)
         VALUES ('proj-1', ?, 'My Project', 'MP', 'A project', 1000, 2000, 0, 0, 1)`,
        [SD1]
      );
      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES ('s1', 'proj-1', 'Todo', '#aaa', 0, 0),
                ('s2', 'proj-1', 'Done', '#bbb', 1, 1)`
      );
      await adapter.exec(
        `INSERT INTO project_types (id, project_id, name, icon, sort_order)
         VALUES ('t1', 'proj-1', 'Bug', '🐛', 0)`
      );

      const result = await getCatalogRecords(adapter, [SD1]);
      const proj = result.find(
        (r): r is Extract<CatalogRecord, { itemType: 'project' }> => r.itemType === 'project'
      );
      expect(proj).toBeDefined();
      expect(proj).toMatchObject({
        itemType: 'project',
        id: 'proj-1',
        sdKey: SD1,
        name: 'My Project',
        slugPrefix: 'MP',
        description: 'A project',
        deleted: false,
        purged: false,
        sortOrder: 1,
      });
      if (!proj || proj.itemType !== 'project') throw new Error('expected project record');
      const projRecord = proj;
      expect(projRecord.states).toHaveLength(2);
      expect(projRecord.states).toContainEqual({
        id: 's1',
        name: 'Todo',
        color: '#aaa',
        isTerminal: false,
        sortOrder: 0,
      });
      expect(projRecord.states).toContainEqual({
        id: 's2',
        name: 'Done',
        color: '#bbb',
        isTerminal: true,
        sortOrder: 1,
      });
      expect(projRecord.types).toHaveLength(1);
      expect(projRecord.types).toContainEqual({ id: 't1', name: 'Bug', icon: '🐛', sortOrder: 0 });
    });

    it('returns records from multiple sdKeys', async () => {
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES ('note-sd1', 'Note 1', ?, NULL, 1000, 2000, 0, 0, '', ''),
                ('note-sd2', 'Note 2', ?, NULL, 1000, 2000, 0, 0, '', '')`,
        [SD1, SD2]
      );

      const result = await getCatalogRecords(adapter, [SD1, SD2]);
      expect(result).toHaveLength(2);
    });
  });

  // ── upsertRecord ───────────────────────────────────────────────────────────

  describe('upsertRecord', () => {
    describe('note', () => {
      const noteRecord: Extract<CatalogRecord, { itemType: 'note' }> = {
        itemType: 'note',
        id: 'note-peer-1',
        sdKey: SD1,
        title: 'Peer Note',
        folderId: null,
        created: 1000,
        modified: 5000,
        deleted: false,
        pinned: false,
        contentPreview: 'preview text',
        contentText: 'full text here',
        listPosition: null,
        folderListPosition: null,
        headingsJson: null,
      };

      it('inserts a new note that does not exist locally', async () => {
        await upsertRecord(adapter, noteRecord);

        const row = await adapter.get<{ id: string; title: string; modified: number }>(
          'SELECT id, title, modified FROM notes WHERE id = ?',
          ['note-peer-1']
        );
        expect(row).toMatchObject({ id: 'note-peer-1', title: 'Peer Note', modified: 5000 });
      });

      it('updates existing note when peer modified > local modified', async () => {
        await adapter.exec(
          `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
           VALUES ('note-peer-1', 'Old Title', ?, NULL, 1000, 3000, 0, 0, '', '')`,
          [SD1]
        );

        await upsertRecord(adapter, noteRecord); // peer modified = 5000 > 3000

        const row = await adapter.get<{ title: string; modified: number }>(
          'SELECT title, modified FROM notes WHERE id = ?',
          ['note-peer-1']
        );
        expect(row).toMatchObject({ title: 'Peer Note', modified: 5000 });
      });

      it('skips update when peer modified <= local modified', async () => {
        await adapter.exec(
          `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
           VALUES ('note-peer-1', 'Local Title', ?, NULL, 1000, 9000, 0, 0, '', '')`,
          [SD1]
        );

        await upsertRecord(adapter, { ...noteRecord, modified: 5000 }); // peer 5000 < local 9000

        const row = await adapter.get<{ title: string; modified: number }>(
          'SELECT title, modified FROM notes WHERE id = ?',
          ['note-peer-1']
        );
        expect(row).toMatchObject({ title: 'Local Title', modified: 9000 });
      });
    });

    describe('folder', () => {
      const folderRecord: Extract<CatalogRecord, { itemType: 'folder' }> = {
        itemType: 'folder',
        id: 'folder-peer-1',
        sdKey: SD1,
        name: 'Peer Folder',
        parentId: null,
        order: 3,
        deleted: false,
      };

      it('inserts a new folder that does not exist locally', async () => {
        await upsertRecord(adapter, folderRecord);

        const row = await adapter.get<{ id: string; name: string }>(
          'SELECT id, name FROM folders WHERE id = ?',
          ['folder-peer-1']
        );
        expect(row).toMatchObject({ id: 'folder-peer-1', name: 'Peer Folder' });
      });

      it('updates existing folder unconditionally', async () => {
        await adapter.exec(
          `INSERT INTO folders (id, name, sd_id, parent_id, "order", deleted)
           VALUES ('folder-peer-1', 'Old Name', ?, NULL, 0, 0)`,
          [SD1]
        );

        await upsertRecord(adapter, folderRecord);

        const row = await adapter.get<{ name: string; order: number }>(
          'SELECT name, "order" FROM folders WHERE id = ?',
          ['folder-peer-1']
        );
        expect(row).toMatchObject({ name: 'Peer Folder', order: 3 });
      });
    });

    describe('project', () => {
      const projectRecord: Extract<CatalogRecord, { itemType: 'project' }> = {
        itemType: 'project',
        id: 'proj-peer-1',
        sdKey: SD1,
        name: 'Peer Project',
        slugPrefix: 'PP',
        description: 'desc',
        defaultFolderId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 5000,
        sortOrder: 1,
        states: [
          { id: 's1', name: 'Todo', color: '#aaa', isTerminal: false, sortOrder: 0 },
          { id: 's2', name: 'Done', color: '#bbb', isTerminal: true, sortOrder: 1 },
        ],
        types: [{ id: 't1', name: 'Bug', icon: '🐛', sortOrder: 0 }],
      };

      it('inserts a new project with states and types', async () => {
        await upsertRecord(adapter, projectRecord);

        const proj = await adapter.get<{ id: string; name: string }>(
          'SELECT id, name FROM projects WHERE id = ?',
          ['proj-peer-1']
        );
        expect(proj).toMatchObject({ id: 'proj-peer-1', name: 'Peer Project' });

        const states = await adapter.all<{ id: string }>(
          'SELECT id FROM project_states WHERE project_id = ?',
          ['proj-peer-1']
        );
        expect(states).toHaveLength(2);

        const types = await adapter.all<{ id: string }>(
          'SELECT id FROM project_types WHERE project_id = ?',
          ['proj-peer-1']
        );
        expect(types).toHaveLength(1);
      });

      it('replaces states and types atomically when project is updated', async () => {
        // Insert old project with different states
        await adapter.exec(
          `INSERT INTO projects (id, sd_id, name, slug_prefix, created, modified, deleted, purged, sort_order)
           VALUES ('proj-peer-1', ?, 'Old Name', 'PP', 1000, 2000, 0, 0, 0)`,
          [SD1]
        );
        await adapter.exec(
          `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
           VALUES ('old-state', 'proj-peer-1', 'Old State', '#111', 0, 0)`
        );

        await upsertRecord(adapter, projectRecord); // peer modified 5000 > local 2000

        const states = await adapter.all<{ id: string }>(
          'SELECT id FROM project_states WHERE project_id = ?',
          ['proj-peer-1']
        );
        // Old state should be gone, replaced by peer's states
        expect(states.map((s) => s.id)).not.toContain('old-state');
        expect(states).toHaveLength(2);
      });

      it('skips update when peer modified <= local modified', async () => {
        await adapter.exec(
          `INSERT INTO projects (id, sd_id, name, slug_prefix, created, modified, deleted, purged, sort_order)
           VALUES ('proj-peer-1', ?, 'Local Name', 'PP', 1000, 9000, 0, 0, 0)`,
          [SD1]
        );
        await adapter.exec(
          `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
           VALUES ('local-state', 'proj-peer-1', 'Local State', '#111', 0, 0)`
        );

        await upsertRecord(adapter, { ...projectRecord, modified: 5000 }); // peer 5000 < local 9000

        const proj = await adapter.get<{ name: string }>('SELECT name FROM projects WHERE id = ?', [
          'proj-peer-1',
        ]);
        expect(proj?.name).toBe('Local Name');

        const states = await adapter.all<{ id: string }>(
          'SELECT id FROM project_states WHERE project_id = ?',
          ['proj-peer-1']
        );
        expect(states.map((s) => s.id)).toContain('local-state');
      });

      it('does not replace states when a concurrent higher-modified write wins the merge', async () => {
        // Simulate: upsertRecord(modified=100) runs, but between its internal steps a
        // concurrent write has already set the row to modified=200 (higher priority).
        // The CASE WHEN guard must prevent the project row from being overwritten AND
        // the post-INSERT check must skip states/types replacement.
        await adapter.exec(
          `INSERT INTO projects (id, sd_id, name, slug_prefix, created, modified, deleted, purged, sort_order)
           VALUES ('proj-peer-1', ?, 'Concurrent Name', 'PP', 1000, 200, 0, 0, 0)`,
          [SD1]
        );
        await adapter.exec(
          `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
           VALUES ('concurrent-state', 'proj-peer-1', 'Concurrent State', '#999', 0, 0)`
        );

        // Attempt upsert with lower modified (100 < 200) — should be a no-op
        await upsertRecord(adapter, { ...projectRecord, modified: 100 });

        const proj = await adapter.get<{ name: string; modified: number }>(
          'SELECT name, modified FROM projects WHERE id = ?',
          ['proj-peer-1']
        );
        expect(proj?.name).toBe('Concurrent Name');
        expect(proj?.modified).toBe(200);

        const states = await adapter.all<{ id: string }>(
          'SELECT id FROM project_states WHERE project_id = ?',
          ['proj-peer-1']
        );
        // Concurrent write's state must be preserved
        expect(states.map((s) => s.id)).toContain('concurrent-state');
        expect(states).toHaveLength(1);
      });
    });

    describe('task', () => {
      beforeEach(async () => {
        // Set up project + state required for task FK
        await adapter.exec(
          `INSERT INTO projects (id, sd_id, name, slug_prefix, created, modified, deleted, purged, sort_order)
           VALUES ('proj-1', ?, 'Project', 'PROJ', 1000, 1000, 0, 0, 0)`,
          [SD1]
        );
        await adapter.exec(
          `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
           VALUES ('state-1', 'proj-1', 'Todo', '#aaa', 0, 0)`
        );
      });

      const taskRecord: Extract<CatalogRecord, { itemType: 'task' }> = {
        itemType: 'task',
        id: 'task-peer-1',
        sdKey: SD1,
        title: 'Peer Task',
        folderId: null,
        created: 1000,
        modified: 5000,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        listPosition: null,
        folderListPosition: null,
        headingsJson: null,
        projectId: 'proj-1',
        stateId: 'state-1',
        priority: 2,
        typeId: null,
        typeIdsJson: null,
        parentTaskId: null,
        position: null,
        taskListPosition: null,
        taskFolderListPosition: null,
        assigneeId: null,
        taskCreated: 1500,
        taskModified: 4500,
      };

      it('inserts a new task (note + task rows) that does not exist locally', async () => {
        await upsertRecord(adapter, taskRecord);

        const note = await adapter.get<{ id: string; title: string }>(
          'SELECT id, title FROM notes WHERE id = ?',
          ['task-peer-1']
        );
        expect(note).toMatchObject({ id: 'task-peer-1', title: 'Peer Task' });

        const task = await adapter.get<{ note_id: string; priority: number }>(
          'SELECT note_id, priority FROM tasks WHERE note_id = ?',
          ['task-peer-1']
        );
        expect(task).toMatchObject({ note_id: 'task-peer-1', priority: 2 });
      });

      it('updates task when peer modified > local modified', async () => {
        // Insert existing note + task
        await adapter.exec(
          `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
           VALUES ('task-peer-1', 'Old Task', ?, NULL, 1000, 2000, 0, 0, '', '')`,
          [SD1]
        );
        await adapter.exec(
          `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified)
           VALUES ('task-peer-1', 'proj-1', 'state-1', 5, 1000, 2000)`
        );

        await upsertRecord(adapter, taskRecord); // note modified 5000 > 2000, task modified 4500 > 2000

        const note = await adapter.get<{ title: string }>('SELECT title FROM notes WHERE id = ?', [
          'task-peer-1',
        ]);
        expect(note?.title).toBe('Peer Task');

        const task = await adapter.get<{ priority: number }>(
          'SELECT priority FROM tasks WHERE note_id = ?',
          ['task-peer-1']
        );
        expect(task?.priority).toBe(2);
      });
    });
  });
});
