/**
 * Folder Link Repository Tests
 *
 * Tests for note→folder link reference tracking.
 * Follows the same pattern as note→task links in task-link-repository.test.ts.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import type { EntityId } from '@notecove/shared';
import { createTestNote } from './test-utils';

describe('Folder Link Repository', () => {
  let db: SqliteDatabase;
  let adapter: BetterSqliteAdapter;
  let dbPath: string;

  const testSdId = 'sd-1' as EntityId;
  const sourceNoteId = 'note-source' as EntityId;
  const sourceNoteId2 = 'note-source-2' as EntityId;
  const folderId1 = 'folder-target-1' as EntityId;
  const folderId2 = 'folder-target-2' as EntityId;

  beforeEach(async () => {
    dbPath = join(tmpdir(), `test-folder-links-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    await adapter.exec(
      'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [testSdId, 'Test SD', '/test/path', testSdId, Date.now(), 1]
    );

    await db.upsertNote(
      createTestNote({ id: sourceNoteId, title: 'Source Note', sdId: testSdId, folderId: null })
    );
    await db.upsertNote(
      createTestNote({ id: sourceNoteId2, title: 'Source Note 2', sdId: testSdId, folderId: null })
    );

    await db.upsertFolder({
      id: folderId1,
      name: 'Folder 1',
      parentId: null,
      sdId: testSdId,
      order: 0,
      deleted: false,
    });
    await db.upsertFolder({
      id: folderId2,
      name: 'Folder 2',
      parentId: null,
      sdId: testSdId,
      order: 1,
      deleted: false,
    });
  });

  afterEach(async () => {
    await db.close();
    try {
      await rm(dbPath);
    } catch {
      // Ignore cleanup errors
    }
  });

  it('should add a folder link from a note', async () => {
    await db.addFolderLink(sourceNoteId, folderId1);
    const links = await db.getFolderLinksFromNote(sourceNoteId);
    expect(links).toContain(folderId1);
  });

  it('should get folder links from a note', async () => {
    await db.addFolderLink(sourceNoteId, folderId1);
    await db.addFolderLink(sourceNoteId, folderId2);
    const links = await db.getFolderLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(2);
    expect(links).toContain(folderId1);
    expect(links).toContain(folderId2);
  });

  it('should get notes that link to a folder (backlinks)', async () => {
    await db.addFolderLink(sourceNoteId, folderId1);
    await db.addFolderLink(sourceNoteId2, folderId1);
    const links = await db.getNotesLinkingToFolder(folderId1);
    expect(links).toHaveLength(2);
    expect(links).toContain(sourceNoteId);
    expect(links).toContain(sourceNoteId2);
  });

  it('should remove a folder link', async () => {
    await db.addFolderLink(sourceNoteId, folderId1);
    await db.addFolderLink(sourceNoteId, folderId2);
    await db.removeFolderLink(sourceNoteId, folderId1);
    const links = await db.getFolderLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(1);
    expect(links).toContain(folderId2);
  });

  it('should handle duplicate folder link insertion (INSERT OR IGNORE)', async () => {
    await db.addFolderLink(sourceNoteId, folderId1);
    await db.addFolderLink(sourceNoteId, folderId1); // duplicate
    const links = await db.getFolderLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(1);
  });

  it('should return empty array when no folder links exist', async () => {
    const links = await db.getFolderLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(0);
  });

  it('should handle adding link to non-existent folder gracefully', async () => {
    const result = await db.addFolderLink(sourceNoteId, 'non-existent-folder' as EntityId);
    expect(result).toBe(false);
    const links = await db.getFolderLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(0);
  });

  it('should cascade delete folder links when the source note is deleted', async () => {
    await db.addFolderLink(sourceNoteId, folderId1);
    await adapter.exec('DELETE FROM notes WHERE id = ?', [sourceNoteId]);
    const links = await db.getFolderLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(0);
  });
});
