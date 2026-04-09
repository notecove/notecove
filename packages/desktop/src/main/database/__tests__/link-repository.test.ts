/**
 * Link Repository Tests
 *
 * Tests for getBacklinksEnriched — returns backlinks with task metadata.
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import type { EntityId } from '@notecove/shared';
import { createTestNote } from './test-utils';

describe('LinkRepository.getBacklinksEnriched', () => {
  let db: SqliteDatabase;
  let adapter: BetterSqliteAdapter;
  let dbPath: string;

  const testSdId = 'sd-1' as EntityId;
  const testProjectId = 'project-1' as EntityId;
  const testFolderId = 'folder-1' as EntityId;
  const targetNoteId = 'note-target' as EntityId;
  const sourceNoteId = 'note-source' as EntityId;
  const sourceTaskNoteId = 'note-task-source' as EntityId;

  beforeEach(async () => {
    dbPath = join(tmpdir(), `test-link-repo-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();

    // Create storage dir
    await adapter.exec(
      'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [testSdId, 'Test SD', '/test/path', testSdId, Date.now(), 1]
    );

    // Create folder
    await db.upsertFolder({
      id: testFolderId,
      name: 'Test Folder',
      parentId: null,
      sdId: testSdId,
      order: 0,
      deleted: false,
    });

    // Create target note (the one we're getting backlinks for)
    await db.upsertNote(
      createTestNote({
        id: targetNoteId,
        title: 'Target Note',
        sdId: testSdId,
        folderId: null,
      })
    );

    // Create a regular note that links to target
    await db.upsertNote(
      createTestNote({
        id: sourceNoteId,
        title: 'Source Note',
        sdId: testSdId,
        folderId: null,
        contentPreview: 'Links to the target',
      })
    );

    // Create a task note that links to target
    await db.upsertNote(
      createTestNote({
        id: sourceTaskNoteId,
        title: 'Task Source',
        sdId: testSdId,
        folderId: testFolderId,
        contentPreview: 'Task linking to target',
      })
    );

    // Create project
    await adapter.exec(
      `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      [testProjectId, 'Test Project', 'TEST', testSdId, testFolderId, Date.now(), Date.now()]
    );

    // Create project state
    await adapter.exec(
      `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ['state-open', testProjectId, 'Open', '#22C55E', 0, 0]
    );

    // Create task entry for the task note
    const now = Date.now();
    await adapter.exec(
      `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sourceTaskNoteId, testProjectId, 'state-open', 3, now, now]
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

  it('should return enriched backlinks for notes (task field is undefined)', async () => {
    await db.addLink(sourceNoteId, targetNoteId);

    const backlinks = await db.getBacklinksEnriched(targetNoteId);
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0]!.id).toBe(sourceNoteId);
    expect(backlinks[0]!.title).toBe('Source Note');
    expect(backlinks[0]!.task).toBeUndefined();
  });

  it('should return enriched backlinks for tasks (with slug, state, color)', async () => {
    await db.addLink(sourceTaskNoteId, targetNoteId);

    const backlinks = await db.getBacklinksEnriched(targetNoteId);
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0]!.id).toBe(sourceTaskNoteId);
    expect(backlinks[0]!.title).toBe('Task Source');
    expect(backlinks[0]!.task).toBeDefined();
    expect(backlinks[0]!.task!.projectSlugPrefix).toBe('TEST');
    expect(backlinks[0]!.task!.stateName).toBe('Open');
    expect(backlinks[0]!.task!.stateColor).toBe('#22C55E');
    // slug should be short form: projectSlugPrefix-{uniquePrefix}
    expect(backlinks[0]!.task!.slug).toMatch(/^TEST-[A-Za-z0-9_-]{3,}$/);
  });

  it('should return both notes and tasks as backlinks', async () => {
    await db.addLink(sourceNoteId, targetNoteId);
    await db.addLink(sourceTaskNoteId, targetNoteId);

    const backlinks = await db.getBacklinksEnriched(targetNoteId);
    expect(backlinks).toHaveLength(2);

    const noteBacklink = backlinks.find((b) => b.id === sourceNoteId);
    const taskBacklink = backlinks.find((b) => b.id === sourceTaskNoteId);

    expect(noteBacklink).toBeDefined();
    expect(noteBacklink!.task).toBeUndefined();
    expect(taskBacklink).toBeDefined();
    expect(taskBacklink!.task).toBeDefined();
  });

  it('should exclude deleted notes', async () => {
    await db.addLink(sourceNoteId, targetNoteId);
    // Mark source note as deleted
    await db.upsertNote(
      createTestNote({
        id: sourceNoteId,
        title: 'Source Note',
        sdId: testSdId,
        folderId: null,
        deleted: true,
      })
    );

    const backlinks = await db.getBacklinksEnriched(targetNoteId);
    expect(backlinks).toHaveLength(0);
  });

  it('should return empty array when no backlinks exist', async () => {
    const backlinks = await db.getBacklinksEnriched(targetNoteId);
    expect(backlinks).toHaveLength(0);
  });

  it('should return task backlinks via note_task_links when target is a task', async () => {
    // Create a target task note
    const targetTaskNoteId = 'note-target-task' as EntityId;
    await db.upsertNote(
      createTestNote({ id: targetTaskNoteId, title: 'Target Task', sdId: testSdId, folderId: null })
    );
    const now = Date.now();
    await adapter.exec(
      `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified) VALUES (?, ?, ?, ?, ?, ?)`,
      [targetTaskNoteId, testProjectId, 'state-open', 3, now, now]
    );

    // sourceNoteId links to targetTaskNoteId via note_task_links
    await db.addTaskLink(sourceNoteId, targetTaskNoteId);

    const backlinks = await db.getBacklinksEnriched(targetTaskNoteId);
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0]!.id).toBe(sourceNoteId);
    expect(backlinks[0]!.title).toBe('Source Note');
    // source is a plain note, not a task
    expect(backlinks[0]!.task).toBeUndefined();
  });

  it('should return task backlinks via note_task_links when both source and target are tasks', async () => {
    // Create a target task note
    const targetTaskNoteId = 'note-target-task' as EntityId;
    await db.upsertNote(
      createTestNote({ id: targetTaskNoteId, title: 'Target Task', sdId: testSdId, folderId: null })
    );
    const now = Date.now();
    await adapter.exec(
      `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified) VALUES (?, ?, ?, ?, ?, ?)`,
      [targetTaskNoteId, testProjectId, 'state-open', 3, now, now]
    );

    // sourceTaskNoteId (already a task) links to targetTaskNoteId via note_task_links
    await db.addTaskLink(sourceTaskNoteId, targetTaskNoteId);

    const backlinks = await db.getBacklinksEnriched(targetTaskNoteId);
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0]!.id).toBe(sourceTaskNoteId);
    expect(backlinks[0]!.task).toBeDefined();
    expect(backlinks[0]!.task!.projectSlugPrefix).toBe('TEST');
    expect(backlinks[0]!.task!.slug).toMatch(/^TEST-[A-Za-z0-9_-]{3,}$/);
  });
});
