/**
 * Tests for rewriteTaskReferencesForMove — the orchestration function
 * that rewrites all references to a task after a cross-SD move.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../../database/adapter';
import { SqliteDatabase } from '../../database/database';
import { TaskRepository } from '../../database/task-repository';
import type { EntityId, CreateTaskInput } from '@notecove/shared';
import { __resetMock as resetUuidMock } from '../../../__mocks__/uuid';
import { rewriteTaskReferencesForMove } from '../task-reference-rewriter';

describe('rewriteTaskReferencesForMove', () => {
  let db: SqliteDatabase;
  let dbPath: string;
  let taskRepo: TaskRepository;
  let adapter: BetterSqliteAdapter;

  const testSdId = 'sd-ref-rewrite-001' as EntityId;
  const testProjectId = 'proj-ref-rewrite-001' as EntityId;
  const testFolderId = 'folder-ref-rewrite-001' as EntityId;
  let triageStateId: string;

  const oldTaskId = 'old-task-aaaaaaaaaaaaaa01' as EntityId;
  const newTaskId = 'new-task-bbbbbbbbbbbbbb02' as EntityId;

  const createTask = (overrides: Partial<CreateTaskInput> = {}): CreateTaskInput => ({
    title: 'Test Task',
    projectId: testProjectId,
    sdId: testSdId,
    ...overrides,
  });

  beforeEach(async () => {
    resetUuidMock();
    dbPath = join(tmpdir(), `test-ref-rewrite-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();
    taskRepo = new TaskRepository(adapter);

    // Setup SD
    await adapter.exec(
      'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [testSdId, 'Test SD', '/test/path', testSdId, Date.now(), 1]
    );

    // Setup folder
    await db.upsertFolder({
      id: testFolderId,
      name: 'Test Folder',
      parentId: null,
      sdId: testSdId,
      order: 0,
      deleted: false,
    });

    // Setup project
    await adapter.exec(
      `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      [testProjectId, 'Test Project', 'test', testSdId, testFolderId, Date.now(), Date.now()]
    );

    // Setup state
    triageStateId = 'state-triage-ref';
    await adapter.exec(
      `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [triageStateId, testProjectId, 'Triage', '#808080', 0, 0]
    );
  });

  afterEach(async () => {
    await db.close();
    try {
      await rm(dbPath);
    } catch {
      // Ignore cleanup errors
    }
  });

  // Helper to create the old+new task note records (needed for FK constraints on note_task_links)
  async function createOldAndNewTaskRecords() {
    await adapter.exec(
      `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, '', '')`,
      [oldTaskId, 'Old Task', testSdId, testFolderId, Date.now(), Date.now()]
    );
    await adapter.exec(
      `INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, parent_task_id, position, list_position, folder_list_position, created, modified)
       VALUES (?, ?, ?, 3, NULL, NULL, NULL, 'a', NULL, ?, ?)`,
      [oldTaskId, testProjectId, triageStateId, Date.now(), Date.now()]
    );
    await adapter.exec(
      `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, '', '')`,
      [newTaskId, 'New Task', testSdId, testFolderId, Date.now(), Date.now()]
    );
    await adapter.exec(
      `INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, parent_task_id, position, list_position, folder_list_position, created, modified)
       VALUES (?, ?, ?, 3, NULL, NULL, NULL, 'a', NULL, ?, ?)`,
      [newTaskId, testProjectId, triageStateId, Date.now(), Date.now()]
    );
  }

  describe('task link rewriting in notes', () => {
    it('rewrites [[T:oldId|...]] to [[T:newId|...]] in note contentText', async () => {
      await createOldAndNewTaskRecords();

      // Create a note that contains a task link to oldTaskId
      const noteId = 'note-with-task-link-001' as EntityId;
      await db.upsertNote({
        id: noteId,
        title: 'Note with task link',
        sdId: testSdId,
        folderId: testFolderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: `See [[T:${oldTaskId}|Old Task]] for details`,
      });
      // Register the task link in note_task_links index
      await db.addTaskLink(noteId, oldTaskId);

      await rewriteTaskReferencesForMove(oldTaskId, newTaskId, db);

      // Verify contentText was rewritten
      const note = await db.getNote(noteId);
      expect(note?.contentText).toBe(`See [[T:${newTaskId}|Old Task]] for details`);
    });

    it('updates note_task_links index after rewriting', async () => {
      await createOldAndNewTaskRecords();

      const noteId = 'note-tasklink-idx-001' as EntityId;
      await db.upsertNote({
        id: noteId,
        title: 'Note with task link index',
        sdId: testSdId,
        folderId: testFolderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: `[[T:${oldTaskId}|Old Task]]`,
      });
      await db.addTaskLink(noteId, oldTaskId);

      await rewriteTaskReferencesForMove(oldTaskId, newTaskId, db);

      // Old link should be gone, new link should exist
      const linksToOld = await db.getNotesLinkingToTask(oldTaskId);
      expect(linksToOld).toHaveLength(0);
    });
  });

  describe('task relationship rewriting (SQL)', () => {
    it('rewrites task_relationships where old task is the blocker (task_id)', async () => {
      await createOldAndNewTaskRecords();
      const blockedTask = await taskRepo.createTask(createTask({ title: 'Blocked Task' }));

      await adapter.exec(
        `INSERT INTO task_relationships (task_id, related_task_id, relationship_type, created)
         VALUES (?, ?, 'blocks', ?)`,
        [oldTaskId, blockedTask.id, Date.now()]
      );

      await rewriteTaskReferencesForMove(oldTaskId, newTaskId, db);

      const rows = await adapter.all<{ task_id: string; related_task_id: string }>(
        'SELECT task_id, related_task_id FROM task_relationships WHERE relationship_type = ?',
        ['blocks']
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]!.task_id).toBe(newTaskId);
      expect(rows[0]!.related_task_id).toBe(blockedTask.id);
    });

    it('rewrites task_relationships where old task is related_task_id', async () => {
      await createOldAndNewTaskRecords();
      const blockerTask = await taskRepo.createTask(createTask({ title: 'Blocker Task' }));

      await adapter.exec(
        `INSERT INTO task_relationships (task_id, related_task_id, relationship_type, created)
         VALUES (?, ?, 'blocks', ?)`,
        [blockerTask.id, oldTaskId, Date.now()]
      );

      await rewriteTaskReferencesForMove(oldTaskId, newTaskId, db);

      const rows = await adapter.all<{ task_id: string; related_task_id: string }>(
        'SELECT task_id, related_task_id FROM task_relationships WHERE relationship_type = ?',
        ['blocks']
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]!.task_id).toBe(blockerTask.id);
      expect(rows[0]!.related_task_id).toBe(newTaskId);
    });
  });

  describe('parent task rewriting (SQL)', () => {
    it('rewrites parent_task_id in child tasks', async () => {
      await createOldAndNewTaskRecords();

      const child = await taskRepo.createTask(
        createTask({ title: 'Child Task', parentTaskId: oldTaskId })
      );

      await rewriteTaskReferencesForMove(oldTaskId, newTaskId, db);

      const updatedChild = await taskRepo.getTask(child.id);
      expect(updatedChild?.parentTaskId).toBe(newTaskId);
    });
  });

  describe('task link rewriting in task bodies', () => {
    it('rewrites [[T:oldId|...]] in task contentText', async () => {
      await createOldAndNewTaskRecords();

      // Create a task whose body references oldTaskId
      const referringTaskId = 'task-with-ref-001' as EntityId;
      await adapter.exec(
        `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, '', ?)`,
        [
          referringTaskId,
          'Referring Task',
          testSdId,
          testFolderId,
          Date.now(),
          Date.now(),
          `See [[T:${oldTaskId}|Old Task]]`,
        ]
      );
      await adapter.exec(
        `INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, parent_task_id, position, list_position, folder_list_position, created, modified)
         VALUES (?, ?, ?, 3, NULL, NULL, NULL, 'a', NULL, ?, ?)`,
        [referringTaskId, testProjectId, triageStateId, Date.now(), Date.now()]
      );
      await db.addTaskLink(referringTaskId, oldTaskId);

      await rewriteTaskReferencesForMove(oldTaskId, newTaskId, db);

      const row = await adapter.get<{ content_text: string }>(
        'SELECT content_text FROM notes WHERE id = ?',
        [referringTaskId]
      );
      expect(row?.content_text).toBe(`See [[T:${newTaskId}|Old Task]]`);
    });
  });
});
