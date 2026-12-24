/**
 * Database Tags Tests
 *
 * Tests for tag operations.
 * Extracted from database.test.ts for modularity.
 */

import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestNote,
  type TestDatabaseContext,
  type EntityId,
} from './test-utils';
import type { TaskRepository } from '../task-repository';
import { buildSmartFolderQuery } from '@notecove/shared';

describe('SqliteDatabase - Tags', () => {
  let ctx: TestDatabaseContext;

  beforeEach(async () => {
    ctx = await createTestDatabase();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  describe('Tag operations', () => {
    it('should create a tag', async () => {
      const tag = await ctx.db.createTag('test-tag');
      expect(tag.name).toBe('test-tag');
      expect(tag.id).toBeTruthy();
    });

    it('should return existing tag if name already exists (case-insensitive)', async () => {
      const tag1 = await ctx.db.createTag('MyTag');
      const tag2 = await ctx.db.createTag('mytag');
      expect(tag1.id).toBe(tag2.id);
    });

    it('should get tag by name (case-insensitive)', async () => {
      const created = await ctx.db.createTag('TestTag');
      const retrieved = await ctx.db.getTagByName('testtag');
      expect(retrieved?.id).toBe(created.id);
    });

    it('should get all tags', async () => {
      // Create a note first to associate tags with
      const note = createTestNote({ id: 'note-1' as EntityId, folderId: null });
      await ctx.db.upsertNote(note);

      const tag1 = await ctx.db.createTag('tag1');
      const tag2 = await ctx.db.createTag('tag2');

      // Associate tags with the note
      await ctx.db.addTagToNote(note.id, tag1.id);
      await ctx.db.addTagToNote(note.id, tag2.id);

      const tags = await ctx.db.getAllTags();
      expect(tags).toHaveLength(2);
    });

    it('should add tag to note', async () => {
      // Create a note first
      const note = createTestNote({ id: 'note-1' as EntityId, folderId: null });
      await ctx.db.upsertNote(note);

      const tag = await ctx.db.createTag('test-tag');
      await ctx.db.addTagToNote('note-1' as EntityId, tag.id);

      const tags = await ctx.db.getTagsForNote('note-1' as EntityId);
      expect(tags).toHaveLength(1);
      expect(tags[0]!.id).toBe(tag.id);
    });

    it('should remove tag from note', async () => {
      // Create a note first
      const note = createTestNote({ id: 'note-1' as EntityId, folderId: null });
      await ctx.db.upsertNote(note);

      const tag = await ctx.db.createTag('test-tag');
      await ctx.db.addTagToNote('note-1' as EntityId, tag.id);
      await ctx.db.removeTagFromNote('note-1' as EntityId, tag.id);

      const tags = await ctx.db.getTagsForNote('note-1' as EntityId);
      expect(tags).toHaveLength(0);
    });

    it('should get tags for multiple notes in bulk', async () => {
      const note1 = createTestNote({ id: 'note-1' as EntityId, folderId: null });
      const note2 = createTestNote({ id: 'note-2' as EntityId, folderId: null });
      const note3 = createTestNote({ id: 'note-3' as EntityId, folderId: null });
      await ctx.db.upsertNote(note1);
      await ctx.db.upsertNote(note2);
      await ctx.db.upsertNote(note3);

      const tagA = await ctx.db.createTag('alpha');
      const tagB = await ctx.db.createTag('beta');
      await ctx.db.addTagToNote('note-1' as EntityId, tagA.id);
      await ctx.db.addTagToNote('note-1' as EntityId, tagB.id);
      await ctx.db.addTagToNote('note-2' as EntityId, tagB.id);
      // note-3 has no tags

      const result = await ctx.db.getTagsForNotes([
        'note-1' as EntityId,
        'note-2' as EntityId,
        'note-3' as EntityId,
      ]);

      expect(Object.keys(result)).toHaveLength(3);
      expect(result['note-1']).toHaveLength(2);
      expect(result['note-1']!.map((t) => t.name)).toEqual(['alpha', 'beta']);
      expect(result['note-2']).toHaveLength(1);
      expect(result['note-2']![0]!.name).toBe('beta');
      expect(result['note-3']).toHaveLength(0);
    });

    it('should return empty object for empty noteIds array', async () => {
      const result = await ctx.db.getTagsForNotes([]);
      expect(result).toEqual({});
    });

    it('should get notes with tag', async () => {
      const tag = await ctx.db.createTag('test-tag');
      const note = createTestNote({ id: 'note-1' as EntityId, folderId: null });
      await ctx.db.upsertNote(note);
      await ctx.db.addTagToNote(note.id, tag.id);

      const notes = await ctx.db.getNotesWithTag(tag.id);
      expect(notes).toHaveLength(1);
      expect(notes[0]!.id).toBe(note.id);
    });

    it('should delete a tag', async () => {
      const tag = await ctx.db.createTag('test-tag');
      await ctx.db.deleteTag(tag.id);

      const retrieved = await ctx.db.getTag(tag.id);
      expect(retrieved).toBeNull();
    });
  });

  describe('Tag filtering for note listing', () => {
    // Setup: 3 notes in same SD, with different tag combinations
    // note1: tags [work, urgent]
    // note2: tags [work]
    // note3: tags [personal]
    // note4: no tags

    async function setupNotesWithTags() {
      const note1 = createTestNote({
        id: 'note-1' as EntityId,
        sdId: 'sd-1',
        folderId: 'folder-1' as EntityId,
      });
      const note2 = createTestNote({
        id: 'note-2' as EntityId,
        sdId: 'sd-1',
        folderId: 'folder-1' as EntityId,
      });
      const note3 = createTestNote({
        id: 'note-3' as EntityId,
        sdId: 'sd-1',
        folderId: 'folder-1' as EntityId,
      });
      const note4 = createTestNote({
        id: 'note-4' as EntityId,
        sdId: 'sd-1',
        folderId: 'folder-1' as EntityId,
      });

      // Create the folder first
      await ctx.db.upsertFolder({
        id: 'folder-1' as EntityId,
        name: 'Test Folder',
        parentId: null,
        sdId: 'sd-1',
        order: 0,
        deleted: false,
      });

      await ctx.db.upsertNote(note1);
      await ctx.db.upsertNote(note2);
      await ctx.db.upsertNote(note3);
      await ctx.db.upsertNote(note4);

      const tagWork = await ctx.db.createTag('work');
      const tagUrgent = await ctx.db.createTag('urgent');
      const tagPersonal = await ctx.db.createTag('personal');

      await ctx.db.addTagToNote('note-1' as EntityId, tagWork.id);
      await ctx.db.addTagToNote('note-1' as EntityId, tagUrgent.id);
      await ctx.db.addTagToNote('note-2' as EntityId, tagWork.id);
      await ctx.db.addTagToNote('note-3' as EntityId, tagPersonal.id);

      return { tagWork, tagUrgent, tagPersonal };
    }

    it('should return all notes when no tag filter is provided', async () => {
      await setupNotesWithTags();
      const notes = await ctx.db.getNotesBySd('sd-1');
      expect(notes).toHaveLength(4);
    });

    it('should return all notes when tag filter is empty', async () => {
      await setupNotesWithTags();
      const notes = await ctx.db.getNotesBySd('sd-1', {
        includeTagIds: [],
        excludeTagIds: [],
      });
      expect(notes).toHaveLength(4);
    });

    it('should filter notes by include tag (single)', async () => {
      const { tagWork } = await setupNotesWithTags();
      const notes = await ctx.db.getNotesBySd('sd-1', {
        includeTagIds: [tagWork.id],
      });
      expect(notes).toHaveLength(2);
      const ids = notes.map((n) => n.id);
      expect(ids).toContain('note-1');
      expect(ids).toContain('note-2');
    });

    it('should filter notes by include tags with AND logic', async () => {
      const { tagWork, tagUrgent } = await setupNotesWithTags();
      const notes = await ctx.db.getNotesBySd('sd-1', {
        includeTagIds: [tagWork.id, tagUrgent.id],
      });
      // Only note-1 has both work AND urgent
      expect(notes).toHaveLength(1);
      expect(notes[0]!.id).toBe('note-1');
    });

    it('should filter notes by exclude tag', async () => {
      const { tagUrgent } = await setupNotesWithTags();
      const notes = await ctx.db.getNotesBySd('sd-1', {
        excludeTagIds: [tagUrgent.id],
      });
      // note-1 has urgent, so excluded. note-2, note-3, note-4 remain.
      expect(notes).toHaveLength(3);
      const ids = notes.map((n) => n.id);
      expect(ids).not.toContain('note-1');
    });

    it('should filter notes by both include and exclude tags', async () => {
      const { tagWork, tagUrgent } = await setupNotesWithTags();
      const notes = await ctx.db.getNotesBySd('sd-1', {
        includeTagIds: [tagWork.id],
        excludeTagIds: [tagUrgent.id],
      });
      // Must have work, must NOT have urgent → only note-2
      expect(notes).toHaveLength(1);
      expect(notes[0]!.id).toBe('note-2');
    });

    it('should work with getNotesByFolder', async () => {
      const { tagWork } = await setupNotesWithTags();
      const notes = await ctx.db.getNotesByFolder('folder-1' as EntityId, {
        includeTagIds: [tagWork.id],
      });
      expect(notes).toHaveLength(2);
      const ids = notes.map((n) => n.id);
      expect(ids).toContain('note-1');
      expect(ids).toContain('note-2');
    });

    it('should work with getDeletedNotes', async () => {
      const { tagWork } = await setupNotesWithTags();

      // Soft-delete note-1 and note-4
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-1' as EntityId,
          sdId: 'sd-1',
          folderId: 'folder-1' as EntityId,
          deleted: true,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-4' as EntityId,
          sdId: 'sd-1',
          folderId: 'folder-1' as EntityId,
          deleted: true,
        })
      );

      // Without filter: 2 deleted notes
      const allDeleted = await ctx.db.getDeletedNotes('sd-1');
      expect(allDeleted).toHaveLength(2);

      // With include filter: only note-1 has work tag and is deleted
      const filtered = await ctx.db.getDeletedNotes('sd-1', {
        includeTagIds: [tagWork.id],
      });
      expect(filtered).toHaveLength(1);
      expect(filtered[0]!.id).toBe('note-1');
    });
  });

  describe('Tag filtering for task listing', () => {
    // Setup: project with states, 3 tasks with different tags
    // task1: tags [work, urgent]
    // task2: tags [work]
    // task3: tags [personal]
    // task4: no tags

    const testSdId = 'sd-tasks' as EntityId;
    const testProjectId = 'project-1' as EntityId;
    const testFolderId = 'folder-tasks' as EntityId;
    let taskRepo: TaskRepository;

    async function setupTasksWithTags() {
      const adapter = ctx.db.getAdapter();
      taskRepo = ctx.db.getTaskRepository();

      // Setup storage directory
      await adapter.exec(
        'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [testSdId, 'Test SD', '/test/path', testSdId, Date.now(), 1]
      );

      // Setup folder
      await ctx.db.upsertFolder({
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

      // Setup states
      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        ['state-triage', testProjectId, 'Triage', '#808080', 0, 0]
      );
      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        ['state-done', testProjectId, 'Done', '#00FF00', 1, 1]
      );

      // Create 4 tasks
      const task1 = await taskRepo.createTask({
        title: 'Task 1',
        projectId: testProjectId,
        sdId: testSdId,
      });
      const task2 = await taskRepo.createTask({
        title: 'Task 2',
        projectId: testProjectId,
        sdId: testSdId,
      });
      const task3 = await taskRepo.createTask({
        title: 'Task 3',
        projectId: testProjectId,
        sdId: testSdId,
      });
      const task4 = await taskRepo.createTask({
        title: 'Task 4',
        projectId: testProjectId,
        sdId: testSdId,
      });

      // Create tags and associate with tasks (tasks are notes, so addTagToNote works)
      const tagWork = await ctx.db.createTag('work');
      const tagUrgent = await ctx.db.createTag('urgent');
      const tagPersonal = await ctx.db.createTag('personal');

      await ctx.db.addTagToNote(task1.id, tagWork.id);
      await ctx.db.addTagToNote(task1.id, tagUrgent.id);
      await ctx.db.addTagToNote(task2.id, tagWork.id);
      await ctx.db.addTagToNote(task3.id, tagPersonal.id);

      return { task1, task2, task3, task4, tagWork, tagUrgent, tagPersonal };
    }

    it('should return all tasks when no tag filter is provided', async () => {
      await setupTasksWithTags();
      const tasks = await taskRepo.listTasks({ projectId: testProjectId });
      expect(tasks).toHaveLength(4);
    });

    it('should filter tasks by include tag (single)', async () => {
      const { tagWork } = await setupTasksWithTags();
      const tasks = await taskRepo.listTasks({
        projectId: testProjectId,
        tagFilter: { includeTagIds: [tagWork.id] },
      });
      expect(tasks).toHaveLength(2);
      const titles = tasks.map((t) => t.title);
      expect(titles).toContain('Task 1');
      expect(titles).toContain('Task 2');
    });

    it('should filter tasks by include tags with AND logic', async () => {
      const { tagWork, tagUrgent } = await setupTasksWithTags();
      const tasks = await taskRepo.listTasks({
        projectId: testProjectId,
        tagFilter: { includeTagIds: [tagWork.id, tagUrgent.id] },
      });
      // Only task1 has both work AND urgent
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.title).toBe('Task 1');
    });

    it('should filter tasks by exclude tag', async () => {
      const { tagUrgent } = await setupTasksWithTags();
      const tasks = await taskRepo.listTasks({
        projectId: testProjectId,
        tagFilter: { excludeTagIds: [tagUrgent.id] },
      });
      // task1 has urgent, so excluded. task2, task3, task4 remain.
      expect(tasks).toHaveLength(3);
      const titles = tasks.map((t) => t.title);
      expect(titles).not.toContain('Task 1');
    });

    it('should filter tasks by both include and exclude tags', async () => {
      const { tagWork, tagUrgent } = await setupTasksWithTags();
      const tasks = await taskRepo.listTasks({
        projectId: testProjectId,
        tagFilter: {
          includeTagIds: [tagWork.id],
          excludeTagIds: [tagUrgent.id],
        },
      });
      // Must have work, must NOT have urgent → only task2
      expect(tasks).toHaveLength(1);
      expect(tasks[0]!.title).toBe('Task 2');
    });

    it('should work with getDeletedTasks', async () => {
      const { task1, task4, tagWork } = await setupTasksWithTags();

      // Soft-delete task1 and task4
      await taskRepo.deleteTask(task1.id);
      await taskRepo.deleteTask(task4.id);

      // Without filter: 2 deleted tasks
      const allDeleted = await taskRepo.getDeletedTasks(testSdId);
      expect(allDeleted).toHaveLength(2);

      // With include filter: only task1 has work tag and is deleted
      const filtered = await taskRepo.getDeletedTasks(testSdId, {
        includeTagIds: [tagWork.id],
      });
      expect(filtered).toHaveLength(1);
      expect(filtered[0]!.title).toBe('Task 1');
    });
  });

  describe('Task sync tag indexing (upsertTaskFromSync bug)', () => {
    // Regression test: when a task is synced via upsertTaskFromSync (the cross-instance
    // sync path), its hashtags must be indexed in note_tags so smart folder tag filters
    // can find it. Previously, upsertTaskFromSync wrote content_text but never called
    // syncNoteIndexes, causing note_tags to be out of sync.

    const testSdId = 'sd-sync-tag' as EntityId;
    const testProjectId = 'project-sync-tag' as EntityId;
    const testFolderId = 'folder-sync-tag' as EntityId;
    let taskRepo: TaskRepository;

    async function setupSyncTagsEnv() {
      const adapter = ctx.db.getAdapter();
      taskRepo = ctx.db.getTaskRepository();

      await adapter.exec(
        'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [testSdId, 'Sync Tag SD', '/sync/tag/path', testSdId, Date.now(), 1]
      );

      await ctx.db.upsertFolder({
        id: testFolderId,
        name: 'Sync Tag Folder',
        parentId: null,
        sdId: testSdId,
        order: 0,
        deleted: false,
      });

      await adapter.exec(
        `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
        [testProjectId, 'Sync Tag Project', 'stp', testSdId, testFolderId, Date.now(), Date.now()]
      );

      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        ['sync-tag-state-todo', testProjectId, 'Todo', '#808080', 0, 0]
      );
    }

    it('upsertTaskFromSync should populate note_tags for hashtags in contentText', async () => {
      await setupSyncTagsEnv();

      const taskId = 'task-sync-tag-1' as EntityId;
      await taskRepo.upsertTaskFromSync(
        {
          id: taskId,
          title: 'Synced task with hashtag',
          sdId: testSdId,
          folderId: testFolderId,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: '#ios task body content',
          contentText: '#ios task body content',
          projectId: testProjectId,
          stateId: 'sync-tag-state-todo',
          priority: null,
          typeId: null,
          parentTaskId: null,
          listPosition: null,
          boardPositions: null,
        },
        ctx.db
      );

      // note_tags must be populated so the smart folder can find this task
      const noteTags = await ctx.db.getAdapter().all<{
        note_id: string;
        tag_id: string;
      }>('SELECT nt.note_id, nt.tag_id FROM note_tags nt JOIN tags t ON nt.tag_id = t.id WHERE nt.note_id = ? AND t.name = ?', [taskId, 'ios']);
      expect(noteTags).toHaveLength(1);
    });

    it('smart folder should find task synced via upsertTaskFromSync by hashtag', async () => {
      await setupSyncTagsEnv();

      const taskId = 'task-sync-tag-2' as EntityId;
      await taskRepo.upsertTaskFromSync(
        {
          id: taskId,
          title: 'Synced iOS task',
          sdId: testSdId,
          folderId: testFolderId,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: 'Fix #ios bug',
          contentText: 'Fix #ios bug',
          projectId: testProjectId,
          stateId: 'sync-tag-state-todo',
          priority: null,
          typeId: null,
          parentTaskId: null,
          listPosition: null,
          boardPositions: null,
        },
        ctx.db
      );

      // Get the ios tag id (should have been created by upsertTaskFromSync)
      const iosTag = await ctx.db.getTagByName('ios');
      expect(iosTag).toBeTruthy();

      const filter = {
        version: 1 as const,
        itemTypes: ['task'] as ('note' | 'task')[],
        folderIds: null,
        includeSubfolders: false,
        tagFilter: { includeTagIds: [iosTag!.id], excludeTagIds: null },
        textSearch: null,
        createdAfter: null,
        createdBefore: null,
        modifiedAfter: null,
        modifiedBefore: null,
        combineMode: 'and' as const,
      };
      const sort = { field: 'modified' as const, direction: 'desc' as const };
      const query = buildSmartFolderQuery('sf-test', filter, sort);

      const rows = await ctx.db
        .getAdapter()
        .all<{ id: string; title: string; item_type: string }>(query.sql, query.params);

      expect(rows.map((r) => r.id)).toContain(taskId);
    });
  });

  describe('Smart folder tag filter for tasks', () => {
    // Regression test: smart folder query with tasks-only + tag filter must return tagged tasks.
    // Previously only tested via TaskRepository (which uses t.note_id); this tests the
    // buildSmartFolderQuery path (which uses n.id in the WHERE clause).

    const testSdId = 'sd-sf-tasks' as EntityId;
    const testProjectId = 'project-sf' as EntityId;
    const testFolderId = 'folder-sf' as EntityId;
    let taskRepo: TaskRepository;

    async function setupSmartFolderTasksWithTags() {
      const adapter = ctx.db.getAdapter();
      taskRepo = ctx.db.getTaskRepository();

      await adapter.exec(
        'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [testSdId, 'SF Test SD', '/sf/path', testSdId, Date.now(), 1]
      );

      await ctx.db.upsertFolder({
        id: testFolderId,
        name: 'SF Test Folder',
        parentId: null,
        sdId: testSdId,
        order: 0,
        deleted: false,
      });

      await adapter.exec(
        `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
        [testProjectId, 'SF Project', 'sfp', testSdId, testFolderId, Date.now(), Date.now()]
      );

      await adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        ['sf-state-todo', testProjectId, 'Todo', '#808080', 0, 0]
      );

      const task1 = await taskRepo.createTask({
        title: 'SF Task 1',
        projectId: testProjectId,
        sdId: testSdId,
      });
      const task2 = await taskRepo.createTask({
        title: 'SF Task 2',
        projectId: testProjectId,
        sdId: testSdId,
      });
      const task3 = await taskRepo.createTask({
        title: 'SF Task 3 (no tag)',
        projectId: testProjectId,
        sdId: testSdId,
      });

      const tagAlpha = await ctx.db.createTag('alpha');
      await ctx.db.addTagToNote(task1.id, tagAlpha.id);
      await ctx.db.addTagToNote(task2.id, tagAlpha.id);

      return { task1, task2, task3, tagAlpha };
    }

    it('tasks-only smart folder with tag filter should return tagged tasks', async () => {
      const { task1, task2, tagAlpha } = await setupSmartFolderTasksWithTags();

      const filter = {
        version: 1 as const,
        itemTypes: ['task'] as ('note' | 'task')[],
        folderIds: null,
        includeSubfolders: false,
        tagFilter: { includeTagIds: [tagAlpha.id], excludeTagIds: null },
        textSearch: null,
        createdAfter: null,
        createdBefore: null,
        modifiedAfter: null,
        modifiedBefore: null,
        combineMode: 'and' as const,
      };
      const sort = { field: 'modified' as const, direction: 'desc' as const };
      const query = buildSmartFolderQuery('sf-test', filter, sort);

      const rows = await ctx.db
        .getAdapter()
        .all<{ id: string; title: string; item_type: string }>(query.sql, query.params);

      const ids = rows.map((r) => r.id);
      expect(ids).toContain(task1.id);
      expect(ids).toContain(task2.id);
      expect(rows).toHaveLength(2);
    });

    it('note+task smart folder with tag filter should return tagged tasks (not untagged)', async () => {
      const { task1, task2, tagAlpha } = await setupSmartFolderTasksWithTags();

      const filter = {
        version: 1 as const,
        itemTypes: ['note', 'task'] as ('note' | 'task')[],
        folderIds: null,
        includeSubfolders: false,
        tagFilter: { includeTagIds: [tagAlpha.id], excludeTagIds: null },
        textSearch: null,
        createdAfter: null,
        createdBefore: null,
        modifiedAfter: null,
        modifiedBefore: null,
        combineMode: 'and' as const,
      };
      const sort = { field: 'modified' as const, direction: 'desc' as const };
      const query = buildSmartFolderQuery('sf-test', filter, sort);

      const rows = await ctx.db
        .getAdapter()
        .all<{ id: string; title: string; item_type: string }>(query.sql, query.params);

      const ids = rows.map((r) => r.id);
      expect(ids).toContain(task1.id);
      expect(ids).toContain(task2.id);
      // task3 has no tag — must be excluded
      expect(rows).toHaveLength(2);
    });
  });
});
