/**
 * Database Tags Tests
 *
 * Tests for tag operations.
 * Extracted from database.test.ts for modularity.
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */

import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestNote,
  type TestDatabaseContext,
  type UUID,
} from './test-utils';
import type { TaskRepository } from '../task-repository';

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
      const note = createTestNote({ id: 'note-1' as UUID, folderId: null });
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
      const note = createTestNote({ id: 'note-1' as UUID, folderId: null });
      await ctx.db.upsertNote(note);

      const tag = await ctx.db.createTag('test-tag');
      await ctx.db.addTagToNote('note-1' as UUID, tag.id);

      const tags = await ctx.db.getTagsForNote('note-1' as UUID);
      expect(tags).toHaveLength(1);
      expect(tags[0]!.id).toBe(tag.id);
    });

    it('should remove tag from note', async () => {
      // Create a note first
      const note = createTestNote({ id: 'note-1' as UUID, folderId: null });
      await ctx.db.upsertNote(note);

      const tag = await ctx.db.createTag('test-tag');
      await ctx.db.addTagToNote('note-1' as UUID, tag.id);
      await ctx.db.removeTagFromNote('note-1' as UUID, tag.id);

      const tags = await ctx.db.getTagsForNote('note-1' as UUID);
      expect(tags).toHaveLength(0);
    });

    it('should get notes with tag', async () => {
      const tag = await ctx.db.createTag('test-tag');
      const note = createTestNote({ id: 'note-1' as UUID, folderId: null });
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
        id: 'note-1' as UUID,
        sdId: 'sd-1',
        folderId: 'folder-1' as UUID,
      });
      const note2 = createTestNote({
        id: 'note-2' as UUID,
        sdId: 'sd-1',
        folderId: 'folder-1' as UUID,
      });
      const note3 = createTestNote({
        id: 'note-3' as UUID,
        sdId: 'sd-1',
        folderId: 'folder-1' as UUID,
      });
      const note4 = createTestNote({
        id: 'note-4' as UUID,
        sdId: 'sd-1',
        folderId: 'folder-1' as UUID,
      });

      // Create the folder first
      await ctx.db.upsertFolder({
        id: 'folder-1' as UUID,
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

      await ctx.db.addTagToNote('note-1' as UUID, tagWork.id);
      await ctx.db.addTagToNote('note-1' as UUID, tagUrgent.id);
      await ctx.db.addTagToNote('note-2' as UUID, tagWork.id);
      await ctx.db.addTagToNote('note-3' as UUID, tagPersonal.id);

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
      const notes = await ctx.db.getNotesByFolder('folder-1' as UUID, {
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
          id: 'note-1' as UUID,
          sdId: 'sd-1',
          folderId: 'folder-1' as UUID,
          deleted: true,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-4' as UUID,
          sdId: 'sd-1',
          folderId: 'folder-1' as UUID,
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

    const testSdId = 'sd-tasks' as UUID;
    const testProjectId = 'project-1' as UUID;
    const testFolderId = 'folder-tasks' as UUID;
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
});
