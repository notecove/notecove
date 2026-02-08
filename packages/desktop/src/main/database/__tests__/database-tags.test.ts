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
});
