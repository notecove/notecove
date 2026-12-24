/**
 * Database Notes Tests
 *
 * Tests for note cache operations, links, and note-related functionality.
 * Extracted from database.test.ts for modularity.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestNote,
  type TestDatabaseContext,
  type EntityId,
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
        createTestNote({ id: 'note-2' as EntityId, folderId: 'folder-2' as EntityId })
      );

      const notes = await ctx.db.getNotesByFolder(testNote.folderId);
      expect(notes).toHaveLength(1);
      expect(notes[0]!.id).toBe(testNote.id);
    });

    it('should get notes with null folderId (orphan notes)', async () => {
      const orphanNote = createTestNote({ id: 'orphan-1' as EntityId, folderId: null });
      await ctx.db.upsertNote(orphanNote);
      await ctx.db.upsertNote(createTestNote());

      const orphans = await ctx.db.getNotesByFolder(null);
      expect(orphans).toHaveLength(1);
      expect(orphans[0]!.id).toBe('orphan-1');
    });

    it('should filter getNotesByFolder by sdId when provided', async () => {
      // Bug: notes from different SDs sharing the same folderId bleed across SDs
      const sharedFolderId = 'shared-folder' as EntityId;
      const noteInSd1 = createTestNote({
        id: 'note-sd1' as EntityId,
        sdId: 'sd-1',
        folderId: sharedFolderId,
      });
      const noteInSd2 = createTestNote({
        id: 'note-sd2' as EntityId,
        sdId: 'sd-2',
        folderId: sharedFolderId,
      });
      await ctx.db.upsertNote(noteInSd1);
      await ctx.db.upsertNote(noteInSd2);

      // Without sdId filter, both notes are returned
      const allNotes = await ctx.db.getNotesByFolder(sharedFolderId);
      expect(allNotes).toHaveLength(2);

      // With sdId filter, only the note from sd-1 is returned
      const sd1Notes = await ctx.db.getNotesByFolder(sharedFolderId, undefined, 'sd-1');
      expect(sd1Notes).toHaveLength(1);
      expect(sd1Notes[0]!.id).toBe('note-sd1');

      // With sdId filter, only the note from sd-2 is returned
      const sd2Notes = await ctx.db.getNotesByFolder(sharedFolderId, undefined, 'sd-2');
      expect(sd2Notes).toHaveLength(1);
      expect(sd2Notes[0]!.id).toBe('note-sd2');
    });

    it('should filter getNotesByFolder with null folderId by sdId', async () => {
      const orphanInSd1 = createTestNote({
        id: 'orphan-sd1' as EntityId,
        sdId: 'sd-1',
        folderId: null,
      });
      const orphanInSd2 = createTestNote({
        id: 'orphan-sd2' as EntityId,
        sdId: 'sd-2',
        folderId: null,
      });
      await ctx.db.upsertNote(orphanInSd1);
      await ctx.db.upsertNote(orphanInSd2);

      const sd1Orphans = await ctx.db.getNotesByFolder(null, undefined, 'sd-1');
      expect(sd1Orphans).toHaveLength(1);
      expect(sd1Orphans[0]!.id).toBe('orphan-sd1');
    });

    it('should get notes by SD', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      await ctx.db.upsertNote(createTestNote({ id: 'note-2' as EntityId, sdId: 'sd-2' }));

      const notes = await ctx.db.getNotesBySd('sd-1');
      expect(notes).toHaveLength(1);
      expect(notes[0]!.id).toBe(testNote.id);
    });

    it('should get active notes (not deleted)', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      await ctx.db.upsertNote(createTestNote({ id: 'note-2' as EntityId, deleted: true }));

      const active = await ctx.db.getActiveNotes();
      expect(active).toHaveLength(1);
      expect(active[0]!.id).toBe(testNote.id);
    });

    it('should get deleted notes', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      await ctx.db.upsertNote(createTestNote({ id: 'note-2' as EntityId, deleted: true }));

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

  describe('page width cleanup', () => {
    it('removes the per-note page width row when a note is deleted', async () => {
      const testNote = createTestNote();
      await ctx.db.upsertNote(testNote);
      await ctx.db.setState(`pageWidth:${testNote.id}`, 'wide');
      await ctx.db.setState('pageWidth:other-note', 'wide');

      await ctx.db.deleteNote(testNote.id);

      expect(await ctx.db.getState(`pageWidth:${testNote.id}`)).toBeNull();
      expect(await ctx.db.getState('pageWidth:other-note')).toBe('wide');
    });
  });

  describe('Get Note', () => {
    it('should return null for non-existent note', async () => {
      const note = await ctx.db.getNote('non-existent' as EntityId);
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
          id: 'note-1' as EntityId,
          title: 'Source Note',
          folderId: null,
          created: now,
          modified: now,
        })
      );
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-2' as EntityId,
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
          id: 'note-3' as EntityId,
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
          id: 'note-3' as EntityId,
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
          id: 'note-3' as EntityId,
          title: 'Third Note',
          folderId: null,
          created: now,
          modified: now,
        })
      );

      await ctx.db.addLink('note-1', 'note-2');
      await ctx.db.addLink('note-3', 'note-2');

      const backlinks = await ctx.db.getBacklinks('note-2' as EntityId);

      expect(backlinks).toHaveLength(2);
      expect(backlinks.map((n) => n.id)).toContain('note-1');
      expect(backlinks.map((n) => n.id)).toContain('note-3');
    });

    it('should not include deleted notes in backlinks', async () => {
      await ctx.db.upsertNote(
        createTestNote({
          id: 'note-deleted' as EntityId,
          title: 'Deleted Note',
          folderId: null,
          deleted: true,
          created: now,
          modified: now,
        })
      );

      await ctx.db.addLink('note-1', 'note-2');
      await ctx.db.addLink('note-deleted', 'note-2');

      const backlinks = await ctx.db.getBacklinks('note-2' as EntityId);

      expect(backlinks).toHaveLength(1);
      expect(backlinks[0]?.id).toBe('note-1');
    });

    it('should return empty array when no backlinks exist', async () => {
      const backlinks = await ctx.db.getBacklinks('note-2' as EntityId);
      expect(backlinks).toEqual([]);
    });
  });

  describe('updateAttachmentText', () => {
    it('updates attachment_text on the notes row', async () => {
      const note = createTestNote({ id: 'note-ocr' as EntityId, attachmentText: '' });
      await ctx.db.upsertNote(note);

      await ctx.db.updateAttachmentText('note-ocr', 'quantum entanglement measurement');

      const adapter = ctx.db.getAdapter();
      const row = await adapter.get<{ attachment_text: string }>(
        `SELECT attachment_text FROM notes WHERE id = 'note-ocr'`
      );
      expect(row?.attachment_text).toBe('quantum entanglement measurement');
    });

    it('makes the attachment text searchable via FTS', async () => {
      const note = createTestNote({ id: 'note-fts' as EntityId, attachmentText: '' });
      await ctx.db.upsertNote(note);

      await ctx.db.updateAttachmentText('note-fts', 'superconductivity phase transition');

      const results = await ctx.db.searchNotes('superconductivity');
      expect(results.some((r) => r.noteId === 'note-fts')).toBe(true);
    });

    it('is a no-op when note does not exist', async () => {
      await expect(
        ctx.db.updateAttachmentText('nonexistent-note', 'some text')
      ).resolves.not.toThrow();
    });
  });
});
