/**
 * Note Repository Tests
 * Tests for note slug search functionality
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import { NoteRepository } from '../note-repository';
import { uuidToCompact } from '@notecove/shared';

describe('NoteRepository', () => {
  let db: SqliteDatabase;
  let adapter: BetterSqliteAdapter;
  let dbPath: string;
  let repository: NoteRepository;

  // Test UUIDs (proper format)
  const testSdId = '550e8400-e29b-41d4-a716-446655440010';
  const testNote1Id = '550e8400-e29b-41d4-a716-446655440001';
  const testNote2Id = '550e8400-e29b-41d4-a716-446655440002';
  const testNote3Id = '123e4567-e89b-12d3-a456-426614174000'; // Different prefix

  beforeEach(async () => {
    // Create temporary database for each test
    dbPath = join(tmpdir(), `test-note-repo-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    repository = new NoteRepository(adapter);

    // Setup test data: storage directory
    await adapter.exec(
      'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [testSdId, 'Test SD', '/test/path', testSdId, Date.now(), 1]
    );

    // Insert test notes
    await repository.upsertNote({
      id: testNote1Id,
      title: 'First Note',
      sdId: testSdId,
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'This is the first note content',
      contentText: 'This is the first note content',
    });

    await repository.upsertNote({
      id: testNote2Id,
      title: 'Second Note',
      sdId: testSdId,
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'This is the second note content',
      contentText: 'This is the second note content',
    });

    await repository.upsertNote({
      id: testNote3Id,
      title: 'Third Note',
      sdId: testSdId,
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: 'This is the third note content with different ID prefix',
      contentText: 'This is the third note content with different ID prefix',
    });
  });

  afterEach(async () => {
    // Close connection and cleanup
    await adapter.close();
    try {
      await rm(dbPath, { force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('getNotes batch', () => {
    it('should fetch multiple notes in a single call', async () => {
      const notes = await repository.getNotes([testNote1Id, testNote2Id, testNote3Id]);
      expect(notes).toHaveLength(3);
      expect(notes.map((n) => n.id).sort()).toEqual([testNote1Id, testNote2Id, testNote3Id].sort());
    });

    it('should skip non-existent note IDs', async () => {
      const notes = await repository.getNotes([testNote1Id, 'non-existent-id']);
      expect(notes).toHaveLength(1);
      expect(notes[0]!.id).toBe(testNote1Id);
    });

    it('should return empty array for empty input', async () => {
      const notes = await repository.getNotes([]);
      expect(notes).toHaveLength(0);
    });

    it('should return full NoteCache objects', async () => {
      const notes = await repository.getNotes([testNote1Id]);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({
        id: testNote1Id,
        title: 'First Note',
        sdId: testSdId,
        deleted: false,
        pinned: false,
      });
    });
  });

  describe('searchNotes', () => {
    describe('note slug search', () => {
      it('should find a note by full compact ID slug', async () => {
        const compactId = uuidToCompact(testNote1Id);
        const results = await repository.searchNotes(`note-${compactId}`);

        expect(results).toHaveLength(1);
        expect(results[0]!.noteId).toBe(testNote1Id);
        expect(results[0]!.title).toBe('First Note');
      });

      it('should find a note by partial slug prefix', async () => {
        const compactId = uuidToCompact(testNote3Id);
        const prefix = compactId.substring(0, 3);
        const results = await repository.searchNotes(`note-${prefix}`);

        expect(results).toHaveLength(1);
        expect(results[0]!.noteId).toBe(testNote3Id);
        expect(results[0]!.title).toBe('Third Note');
      });

      it('should find multiple notes with common prefix', async () => {
        // testNote1Id and testNote2Id have the same prefix
        const compactId1 = uuidToCompact(testNote1Id);
        const compactId2 = uuidToCompact(testNote2Id);

        // They share the same prefix for the first several characters
        const commonLen = Math.min(compactId1.length, compactId2.length);
        let prefixLen = 0;
        while (prefixLen < commonLen && compactId1[prefixLen] === compactId2[prefixLen]) {
          prefixLen++;
        }

        if (prefixLen >= 3) {
          // They share a common prefix
          const commonPrefix = compactId1.substring(0, prefixLen);
          const results = await repository.searchNotes(`note-${commonPrefix}`);

          expect(results.length).toBeGreaterThanOrEqual(2);
          const noteIds = results.map((r) => r.noteId);
          expect(noteIds).toContain(testNote1Id);
          expect(noteIds).toContain(testNote2Id);
        }
      });

      it('should be case-insensitive for note- prefix', async () => {
        // Use testNote3Id which has a unique prefix
        const compactId = uuidToCompact(testNote3Id);
        const prefix = compactId.substring(0, 4);

        const results1 = await repository.searchNotes(`note-${prefix}`);
        const results2 = await repository.searchNotes(`NOTE-${prefix}`);
        const results3 = await repository.searchNotes(`Note-${prefix}`);

        expect(results1).toHaveLength(1);
        expect(results2).toHaveLength(1);
        expect(results3).toHaveLength(1);
        expect(results1[0]!.noteId).toBe(results2[0]!.noteId);
        expect(results1[0]!.noteId).toBe(results3[0]!.noteId);
      });

      it('should return empty for non-matching slug', async () => {
        const results = await repository.searchNotes('note-ZZZZZZZZ');
        expect(results).toHaveLength(0);
      });

      it('should not match deleted notes', async () => {
        // Mark note1 as deleted
        await repository.upsertNote({
          id: testNote1Id,
          title: 'First Note',
          sdId: testSdId,
          folderId: null,
          created: Date.now(),
          modified: Date.now(),
          deleted: true,
          pinned: false,
          contentPreview: 'This is the first note content',
          contentText: 'This is the first note content',
        });

        const compactId = uuidToCompact(testNote1Id);
        const results = await repository.searchNotes(`note-${compactId}`);

        expect(results).toHaveLength(0);
      });
    });

    describe('regular FTS search', () => {
      it('should still work for non-slug queries', async () => {
        const results = await repository.searchNotes('first');
        expect(results.some((r) => r.noteId === testNote1Id)).toBe(true);
      });

      it('should not throw when query contains a comma', async () => {
        // Commas are special operators in FTS5 syntax; they must be sanitized
        await expect(repository.searchNotes('hello, world')).resolves.not.toThrow();
        await expect(repository.searchNotes(',')).resolves.not.toThrow();
        await expect(repository.searchNotes('foo,bar')).resolves.not.toThrow();
      });

      it('should not throw when query contains other FTS5 special characters', async () => {
        await expect(repository.searchNotes('test@email.com')).resolves.not.toThrow();
        await expect(repository.searchNotes('C++')).resolves.not.toThrow();
        await expect(repository.searchNotes("it's")).resolves.not.toThrow();
      });
    });
  });

  describe('upsertNote FTS task link resolution', () => {
    const testProjectId = '550e8400-e29b-41d4-a716-446655440060';
    const testTaskNoteId = '550e8400-e29b-41d4-a716-446655440050';
    const testNoteWithLinkId = '550e8400-e29b-41d4-a716-446655440070';
    let taskCompactId: string;

    beforeEach(async () => {
      taskCompactId = uuidToCompact(testTaskNoteId);

      // Insert project
      await adapter.exec(
        'INSERT INTO projects (id, sd_id, name, slug_prefix, created, modified) VALUES (?, ?, ?, ?, ?, ?)',
        [testProjectId, testSdId, 'Test Project', 'PROJ', Date.now(), Date.now()]
      );

      // Insert project state
      await adapter.exec(
        'INSERT INTO project_states (id, project_id, name, color, sort_order) VALUES (?, ?, ?, ?, ?)',
        ['state1', testProjectId, 'Todo', 'blue', 0]
      );

      // Insert the task's note
      await repository.upsertNote({
        id: testTaskNoteId,
        title: 'Current Task Title',
        sdId: testSdId,
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Task content',
        contentText: 'Task content',
      });

      // Insert task row
      await adapter.exec(
        'INSERT INTO tasks (note_id, project_id, state_id, created, modified) VALUES (?, ?, ?, ?, ?)',
        [testTaskNoteId, testProjectId, 'state1', Date.now(), Date.now()]
      );
    });

    it('should include task slug and current title in FTS content when task exists', async () => {
      await repository.upsertNote({
        id: testNoteWithLinkId,
        title: 'Note with Task Link',
        sdId: testSdId,
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: `Check out [[T:${taskCompactId}|Old Embedded Title]] for details.`,
      });

      // Query FTS content directly
      const ftsRow = await adapter.get<{ content: string }>(
        'SELECT content FROM notes_fts WHERE note_id = ?',
        [testNoteWithLinkId]
      );
      expect(ftsRow).not.toBeNull();

      // FTS content should contain the task slug (PROJ-xxx) and current title
      const expectedSlug = `PROJ-${taskCompactId.substring(0, 3)}`;
      expect(ftsRow!.content).toContain(expectedSlug);
      expect(ftsRow!.content).toContain('Current Task Title');

      // Should NOT contain the raw [[T:...]] syntax or old embedded title
      expect(ftsRow!.content).not.toContain('[[T:');
      expect(ftsRow!.content).not.toContain('Old Embedded Title');
    });

    it('should fall back to embedded title when task not found', async () => {
      const unknownCompactId = uuidToCompact('550e8400-e29b-41d4-a716-446655440099');

      await repository.upsertNote({
        id: testNoteWithLinkId,
        title: 'Note with Unknown Task Link',
        sdId: testSdId,
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: `See [[T:${unknownCompactId}|Embedded Title Here]] for info.`,
      });

      const ftsRow = await adapter.get<{ content: string }>(
        'SELECT content FROM notes_fts WHERE note_id = ?',
        [testNoteWithLinkId]
      );
      expect(ftsRow).not.toBeNull();

      // Should fall back to embedded title
      expect(ftsRow!.content).toContain('Embedded Title Here');
      expect(ftsRow!.content).not.toContain('[[T:');
    });

    it('should handle multiple task links in the same note', async () => {
      // Add a second task
      const testTaskNoteId2 = '550e8400-e29b-41d4-a716-446655440051';
      const taskCompactId2 = uuidToCompact(testTaskNoteId2);

      await repository.upsertNote({
        id: testTaskNoteId2,
        title: 'Second Task Title',
        sdId: testSdId,
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      await adapter.exec(
        'INSERT INTO tasks (note_id, project_id, state_id, created, modified) VALUES (?, ?, ?, ?, ?)',
        [testTaskNoteId2, testProjectId, 'state1', Date.now(), Date.now()]
      );

      await repository.upsertNote({
        id: testNoteWithLinkId,
        title: 'Note with Multiple Task Links',
        sdId: testSdId,
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: `First: [[T:${taskCompactId}|Task One]] and second: [[T:${taskCompactId2}|Task Two]]`,
      });

      const ftsRow = await adapter.get<{ content: string }>(
        'SELECT content FROM notes_fts WHERE note_id = ?',
        [testNoteWithLinkId]
      );
      expect(ftsRow).not.toBeNull();

      expect(ftsRow!.content).toContain('Current Task Title');
      expect(ftsRow!.content).toContain('Second Task Title');
      expect(ftsRow!.content).not.toContain('[[T:');
    });
  });

  describe('searchNotesExcludingTasks', () => {
    it('should find notes by slug pattern excluding tasks', async () => {
      const compactId = uuidToCompact(testNote1Id);
      const results = await repository.searchNotesExcludingTasks(`note-${compactId}`);

      expect(results).toHaveLength(1);
      expect(results[0]!.noteId).toBe(testNote1Id);
    });

    it('should include metadata (folderId, created, modified, sdId) in search results', async () => {
      // Create a folder using upsertFolder
      const testFolderId = '550e8400-e29b-41d4-a716-446655440020';
      await db.upsertFolder({
        id: testFolderId,
        name: 'Test Folder',
        parentId: null,
        sdId: testSdId,
        order: 0,
        deleted: false,
      });

      // Create a note with folder and specific timestamps
      const testNote4Id = '550e8400-e29b-41d4-a716-446655440004';
      const createdTime = 1700000000000; // Nov 14, 2023
      const modifiedTime = 1700100000000; // Nov 15, 2023
      await repository.upsertNote({
        id: testNote4Id,
        title: 'Note with Metadata',
        sdId: testSdId,
        folderId: testFolderId,
        created: createdTime,
        modified: modifiedTime,
        deleted: false,
        pinned: false,
        contentPreview: 'This note has folder and timestamps',
        contentText: 'This note has folder and timestamps',
      });

      // Search for the note
      const results = await repository.searchNotesExcludingTasks('metadata');

      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        noteId: testNote4Id,
        folderId: testFolderId,
        created: createdTime,
        modified: modifiedTime,
        sdId: testSdId,
      });
    });
  });

  describe('moveNoteToFolderCrossSD', () => {
    const targetSdId = '550e8400-e29b-41d4-a716-bbbbbbbb0001';
    const targetFolderId = '550e8400-e29b-41d4-a716-cccccccc0001';
    const newNoteId = '550e8400-e29b-41d4-a716-dddddddd0001';

    beforeEach(async () => {
      await adapter.exec(
        'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [targetSdId, 'Target SD', '/target/path', targetSdId, Date.now(), 1]
      );
      await adapter.exec(
        'INSERT INTO folders (id, name, sd_id, parent_id, "order", deleted) VALUES (?, ?, ?, NULL, 0, 0)',
        [targetFolderId, 'Target Folder', targetSdId]
      );
    });

    it('creates Y with the specified new ID in target SD', async () => {
      await repository.moveNoteToFolderCrossSD(testNote1Id, newNoteId, targetFolderId, targetSdId);

      const y = await repository.getNote(newNoteId);
      expect(y).not.toBeNull();
      expect(y!.id).toBe(newNoteId);
      expect(y!.sdId).toBe(targetSdId);
    });

    it('creates Y with the specified target folderId', async () => {
      await repository.moveNoteToFolderCrossSD(testNote1Id, newNoteId, targetFolderId, targetSdId);

      const y = await repository.getNote(newNoteId);
      expect(y!.folderId).toBe(targetFolderId);
    });

    it('creates Y with null folderId when targetFolderId is null', async () => {
      await repository.moveNoteToFolderCrossSD(testNote1Id, newNoteId, null, targetSdId);

      const y = await repository.getNote(newNoteId);
      expect(y!.folderId).toBeNull();
    });

    it('preserves the created timestamp from X', async () => {
      const createdTime = 1700000000000;
      const sourceId = '550e8400-e29b-41d4-a716-446655440099';
      await repository.upsertNote({
        id: sourceId,
        title: 'Timestamp Test',
        sdId: testSdId,
        folderId: null,
        created: createdTime,
        modified: createdTime + 1000,
        deleted: false,
        pinned: false,
        contentPreview: 'preview',
        contentText: 'content',
      });

      await repository.moveNoteToFolderCrossSD(sourceId, newNoteId, null, targetSdId);

      const y = await repository.getNote(newNoteId);
      expect(y!.created).toBe(createdTime);
    });

    it('sets Y modified to >= X modified', async () => {
      const sourceModified = Date.now() - 10000;
      const sourceId = '550e8400-e29b-41d4-a716-446655440098';
      await repository.upsertNote({
        id: sourceId,
        title: 'Modified Test',
        sdId: testSdId,
        folderId: null,
        created: sourceModified - 1000,
        modified: sourceModified,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      await repository.moveNoteToFolderCrossSD(sourceId, newNoteId, null, targetSdId);

      const y = await repository.getNote(newNoteId);
      expect(y!.modified).toBeGreaterThanOrEqual(sourceModified);
    });

    it('Y is not deleted', async () => {
      await repository.moveNoteToFolderCrossSD(testNote1Id, newNoteId, targetFolderId, targetSdId);

      const y = await repository.getNote(newNoteId);
      expect(y!.deleted).toBe(false);
    });

    it('copies title and contentPreview from X to Y', async () => {
      await repository.moveNoteToFolderCrossSD(testNote1Id, newNoteId, targetFolderId, targetSdId);

      const x = await repository.getNote(testNote1Id);
      const y = await repository.getNote(newNoteId);
      expect(y!.title).toBe(x!.title);
      expect(y!.contentPreview).toBe(x!.contentPreview);
    });

    it('soft-deletes X (sets deleted=true)', async () => {
      await repository.moveNoteToFolderCrossSD(testNote1Id, newNoteId, targetFolderId, targetSdId);

      const x = await repository.getNote(testNote1Id);
      expect(x!.deleted).toBe(true);
    });

    it('X remains in the database after soft-delete', async () => {
      await repository.moveNoteToFolderCrossSD(testNote1Id, newNoteId, targetFolderId, targetSdId);

      const x = await repository.getNote(testNote1Id);
      expect(x).not.toBeNull();
    });

    it('returns the newly created NoteCache for Y', async () => {
      const result = await repository.moveNoteToFolderCrossSD(
        testNote1Id,
        newNoteId,
        targetFolderId,
        targetSdId
      );

      expect(result).toMatchObject({
        id: newNoteId,
        sdId: targetSdId,
        folderId: targetFolderId,
        deleted: false,
      });
    });

    it('throws if source note does not exist', async () => {
      await expect(
        repository.moveNoteToFolderCrossSD('non-existent-id', newNoteId, null, targetSdId)
      ).rejects.toThrow();
    });
  });

  describe('upsertNote sdId rollback guard', () => {
    const guardNoteId = '550e8400-e29b-41d4-a716-446655440099';
    const sdIdA = '550e8400-e29b-41d4-a716-aaaaaaaa0001';
    const sdIdB = '550e8400-e29b-41d4-a716-bbbbbbbb0002';

    // Ensure the SD ids exist in the DB
    beforeEach(async () => {
      await adapter.exec(
        'INSERT OR IGNORE INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [sdIdA, 'SD A', '/path/a', sdIdA, Date.now(), 1]
      );
      await adapter.exec(
        'INSERT OR IGNORE INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
        [sdIdB, 'SD B', '/path/b', sdIdB, Date.now(), 1]
      );
    });

    it('does NOT update sdId when incoming modified is older than existing (rollback guard)', async () => {
      // First upsert: note in SD-B with modified=2000
      await repository.upsertNote({
        id: guardNoteId,
        title: 'Guard Test',
        sdId: sdIdB,
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Second upsert: stale SD-A entry with modified=999 (older)
      await repository.upsertNote({
        id: guardNoteId,
        title: 'Guard Test (stale)',
        sdId: sdIdA,
        folderId: null,
        created: 1000,
        modified: 999,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // The note's sdId should still be SD-B (guard prevented rollback)
      const note = await repository.getNote(guardNoteId);
      expect(note?.sdId).toBe(sdIdB);
    });

    it('does NOT update sdId when incoming modified equals existing (guard: strictly newer)', async () => {
      await repository.upsertNote({
        id: guardNoteId,
        title: 'Guard Test',
        sdId: sdIdB,
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Same modified timestamp — should not update sdId
      await repository.upsertNote({
        id: guardNoteId,
        title: 'Guard Test (same ts)',
        sdId: sdIdA,
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      const note = await repository.getNote(guardNoteId);
      expect(note?.sdId).toBe(sdIdB);
    });

    it('DOES update sdId when incoming modified is strictly newer (migration applied)', async () => {
      // Start in SD-A
      await repository.upsertNote({
        id: guardNoteId,
        title: 'Guard Test',
        sdId: sdIdA,
        folderId: null,
        created: 1000,
        modified: 1000,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Migrate: SD-B with newer modified timestamp
      await repository.upsertNote({
        id: guardNoteId,
        title: 'Guard Test (migrated)',
        sdId: sdIdB,
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      const note = await repository.getNote(guardNoteId);
      expect(note?.sdId).toBe(sdIdB);
      expect(note?.modified).toBe(2000);
    });
  });
});
