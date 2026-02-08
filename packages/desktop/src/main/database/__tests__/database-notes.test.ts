/**
 * Database Notes Tests
 *
 * Tests for note cache operations, links, and note-related functionality.
 * Extracted from database.test.ts for modularity.
 */

/* eslint-disable @typescript-eslint/no-unsafe-argument */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestNote,
  type TestDatabaseContext,
  type UUID,
} from './test-utils';

describe('SqliteDatabase - Notes', () => {
  let ctx: TestDatabaseContext;

  beforeEach(async () => {
    ctx = await createTestDatabase();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  describe('Note cache operations', () => {
    it('should upsert a note', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      const retrieved = await ctx.db.getNote(testNote.id);
      expect(retrieved).toEqual(testNote);
    });

    it('should update existing note on upsert', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      const updated = { ...testNote, title: 'Updated Title' };
      await ctx.db.upsertNote(updated);
      const retrieved = await ctx.db.getNote(testNote.id);
      expect(retrieved!.title).toBe('Updated Title');
    });

    it('should get notes by folder', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      await ctx.db.upsertNote(
        createTestNote({ id: 'note-2' as UUID, folderId: 'folder-2' as UUID })
      );

      const notes = await ctx.db.getNotesByFolder(testNote.folderId);
      expect(notes).toHaveLength(1);
      expect(notes[0]!.id).toBe(testNote.id);
    });

    it('should get notes with null folderId (orphan notes)', async () => {
      const orphanNote = createTestNote({ id: 'orphan-1' as UUID, folderId: null });
      await ctx.db.upsertNote(orphanNote);
      await ctx.db.upsertNote(createTestNote());

      const orphans = await ctx.db.getNotesByFolder(null);
      expect(orphans).toHaveLength(1);
      expect(orphans[0]!.id).toBe('orphan-1');
    });

    it('should get notes by SD', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      await ctx.db.upsertNote(createTestNote({ id: 'note-2' as UUID, sdId: 'sd-2' }));

      const notes = await ctx.db.getNotesBySd('sd-1');
      expect(notes).toHaveLength(1);
      expect(notes[0]!.id).toBe(testNote.id);
    });

    it('should get active notes (not deleted)', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      await ctx.db.upsertNote(createTestNote({ id: 'note-2' as UUID, deleted: true }));

      const active = await ctx.db.getActiveNotes();
      expect(active).toHaveLength(1);
      expect(active[0]!.id).toBe(testNote.id);
    });

    it('should get deleted notes', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      await ctx.db.upsertNote(createTestNote({ id: 'note-2' as UUID, deleted: true }));

      const deleted = await ctx.db.getDeletedNotes();
      expect(deleted).toHaveLength(1);
      expect(deleted[0]!.id).toBe('note-2');
    });

    it('should delete a note', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      await ctx.db.deleteNote(testNote.id);

      const retrieved = await ctx.db.getNote(testNote.id);
      expect(retrieved).toBeNull();
    });
  });

  describe('Get Note', () => {
    it('should return null for non-existent note', async () => {
      const note = await ctx.db.getNote('non-existent' as UUID);
      expect(note).toBeNull();
    });

    it('should return the note when it exists', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      const note = await ctx.db.getNote(testNote.id);
      expect(note).toEqual(testNote);
    });
  });

  describe('Links', () => {
    let sdTestDir: string;
    const now = Date.now();

    beforeEach(async () => {
      sdTestDir = join(tmpdir(), `sd-link-test-${Date.now()}-${Math.random()}`);
      await ctx.db.createStorageDir('sd-1', 'Storage 1', sdTestDir);
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-1' as UUID,
          title: 'Source Note',
          folderId: null,
          created: now,
          modified: now,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-2' as UUID,
          title: 'Target Note',
          folderId: null,
          created: now,
          modified: now,
        })
      );
    });

    afterEach(async () => {
      try {
        await rm(sdTestDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
    });

    it('should add a link between notes', async () => {
      await ctx.db.addLink('note-1', 'note-2');
      const links = await ctx.db.getLinksFromNote('note-1');
      expect(links).toContain('note-2');
    });

    it('should get links to a note', async () => {
      await ctx.db.addLink('note-1', 'note-2');
      const links = await ctx.db.getLinksToNote('note-2');
      expect(links).toContain('note-1');
    });

    it('should return true when link is added successfully', async () => {
      const result = await ctx.db.addLink('note-1', 'note-2');
      expect(result).toBe(true);
    });

    it('should return false when target note does not exist', async () => {
      const result = await ctx.db.addLink('note-1', 'non-existent-note');
      expect(result).toBe(false);
      const links = await ctx.db.getLinksFromNote('note-1');
      expect(links).not.toContain('non-existent-note');
    });

    it('should remove a link', async () => {
      await ctx.db.addLink('note-1', 'note-2');
      await ctx.db.removeLink('note-1', 'note-2');
      const links = await ctx.db.getLinksFromNote('note-1');
      expect(links).not.toContain('note-2');
    });

    it('should remove all links from a note', async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-3' as UUID,
          title: 'Third Note',
          folderId: null,
          created: now,
          modified: now,
        })
      );
      await ctx.db.addLink('note-1', 'note-2');
      await ctx.db.addLink('note-1', 'note-3');
      await ctx.db.removeAllLinksFromNote('note-1');
      const links = await ctx.db.getLinksFromNote('note-1');
      expect(links.length).toBe(0);
    });

    it('should remove all links to a note', async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-3' as UUID,
          title: 'Third Note',
          folderId: null,
          created: now,
          modified: now,
        })
      );
      await ctx.db.addLink('note-1', 'note-2');
      await ctx.db.addLink('note-3', 'note-2');
      await ctx.db.removeAllLinksToNote('note-2');
      const linksFrom1 = await ctx.db.getLinksFromNote('note-1');
      const linksFrom3 = await ctx.db.getLinksFromNote('note-3');
      expect(linksFrom1).not.toContain('note-2');
      expect(linksFrom3).not.toContain('note-2');
    });

    it('should get backlinks for a note', async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-3' as UUID,
          title: 'Third Note',
          folderId: null,
          created: now,
          modified: now,
        })
      );

      await ctx.db.addLink('note-1', 'note-2');
      await ctx.db.addLink('note-3', 'note-2');

      const backlinks = await ctx.db.getBacklinks('note-2' as UUID);

      expect(backlinks).toHaveLength(2);
      expect(backlinks.map((n) => n.id)).toContain('note-1');
      expect(backlinks.map((n) => n.id)).toContain('note-3');
    });

    it('should not include deleted notes in backlinks', async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-deleted' as UUID,
          title: 'Deleted Note',
          folderId: null,
          deleted: true,
          created: now,
          modified: now,
        })
      );

      await ctx.db.addLink('note-1', 'note-2');
      await ctx.db.addLink('note-deleted', 'note-2');

      const backlinks = await ctx.db.getBacklinks('note-2' as UUID);

      expect(backlinks).toHaveLength(1);
      expect(backlinks[0]?.id).toBe('note-1');
    });

    it('should return empty array when no backlinks exist', async () => {
      const backlinks = await ctx.db.getBacklinks('note-2' as UUID);
      expect(backlinks).toEqual([]);
    });
  });
});
