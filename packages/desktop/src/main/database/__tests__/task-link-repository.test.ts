/**
 * Task Link Repository Tests
 *
 * Tests for note→task link reference tracking.
 * Follows the same pattern as note→note links in database-notes.test.ts.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import type { EntityId } from '@notecove/shared';
import { createTestNote } from './test-utils';

describe('Task Link Repository', () => {
  let db: SqliteDatabase;
  let adapter: BetterSqliteAdapter;
  let dbPath: string;

  // Test data IDs
  const testSdId = 'sd-1' as EntityId;
  const testProjectId = 'project-1' as EntityId;
  const testFolderId = 'folder-1' as EntityId;
  const sourceNoteId = 'note-source' as EntityId;
  const sourceNoteId2 = 'note-source-2' as EntityId;
  const taskNoteId1 = 'note-task-1' as EntityId;
  const taskNoteId2 = 'note-task-2' as EntityId;

  beforeEach(async () => {
    dbPath = join(tmpdir(), `test-task-links-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    // Create storage dir (use raw SQL to avoid filesystem side effects)
    await adapter.exec(
      'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [testSdId, 'Test SD', '/test/path', testSdId, Date.now(), 1]
    );

    // Create source notes (notes containing task links)
    await db.upsertNote(
      createTestNote({
        id: sourceNoteId,
        title: 'Source Note',
        sdId: testSdId,
        folderId: null,
      })
    );
    await db.upsertNote(
      createTestNote({
        id: sourceNoteId2,
        title: 'Source Note 2',
        sdId: testSdId,
        folderId: null,
      })
    );

    // Create folder for project
    await db.upsertFolder({
      id: testFolderId,
      name: 'Test Folder',
      parentId: null,
      sdId: testSdId,
      order: 0,
      deleted: false,
    });

    // Create project (needed for tasks)
    await adapter.exec(
      `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      [testProjectId, 'Test Project', 'TEST', testSdId, testFolderId, Date.now(), Date.now()]
    );

    // Create project state (needed for tasks)
    await adapter.exec(
      `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ['state-1', testProjectId, 'Open', '#00FF00', 0, 0]
    );

    // Create task notes (tasks are notes)
    await db.upsertNote(
      createTestNote({
        id: taskNoteId1,
        title: 'Task 1',
        sdId: testSdId,
        folderId: testFolderId,
      })
    );
    await db.upsertNote(
      createTestNote({
        id: taskNoteId2,
        title: 'Task 2',
        sdId: testSdId,
        folderId: testFolderId,
      })
    );

    // Create task entries for those notes
    const now = Date.now();
    await adapter.exec(
      `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [taskNoteId1, testProjectId, 'state-1', 3, now, now]
    );
    await adapter.exec(
      `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [taskNoteId2, testProjectId, 'state-1', 3, now, now]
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

  it('should add a task link from a note', async () => {
    await db.addTaskLink(sourceNoteId, taskNoteId1);
    const links = await db.getTaskLinksFromNote(sourceNoteId);
    expect(links).toContain(taskNoteId1);
  });

  it('should get task links from a note', async () => {
    await db.addTaskLink(sourceNoteId, taskNoteId1);
    await db.addTaskLink(sourceNoteId, taskNoteId2);
    const links = await db.getTaskLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(2);
    expect(links).toContain(taskNoteId1);
    expect(links).toContain(taskNoteId2);
  });

  it('should get notes that link to a task (backlinks)', async () => {
    await db.addTaskLink(sourceNoteId, taskNoteId1);
    await db.addTaskLink(sourceNoteId2, taskNoteId1);
    const links = await db.getNotesLinkingToTask(taskNoteId1);
    expect(links).toHaveLength(2);
    expect(links).toContain(sourceNoteId);
    expect(links).toContain(sourceNoteId2);
  });

  it('should remove a task link', async () => {
    await db.addTaskLink(sourceNoteId, taskNoteId1);
    await db.addTaskLink(sourceNoteId, taskNoteId2);
    await db.removeTaskLink(sourceNoteId, taskNoteId1);
    const links = await db.getTaskLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(1);
    expect(links).toContain(taskNoteId2);
  });

  it('should remove all task links from a note', async () => {
    await db.addTaskLink(sourceNoteId, taskNoteId1);
    await db.addTaskLink(sourceNoteId, taskNoteId2);
    await db.removeAllTaskLinksFromNote(sourceNoteId);
    const links = await db.getTaskLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(0);
  });

  it('should handle duplicate task link insertion (INSERT OR IGNORE)', async () => {
    await db.addTaskLink(sourceNoteId, taskNoteId1);
    await db.addTaskLink(sourceNoteId, taskNoteId1); // duplicate
    const links = await db.getTaskLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(1);
  });

  it('should return empty array when no task links exist', async () => {
    const links = await db.getTaskLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(0);
  });

  it('should handle adding link to non-existent task gracefully', async () => {
    const result = await db.addTaskLink(sourceNoteId, 'non-existent-task' as EntityId);
    expect(result).toBe(false);
    const links = await db.getTaskLinksFromNote(sourceNoteId);
    expect(links).toHaveLength(0);
  });
});
