/**
 * Image attachment indexer tests (real SQLite + real temp media directories)
 *
 * Phase 12 media images are saved by MediaStorage without an `attachments` row, so the
 * Attachments Browser can't see them. The indexer registers them idempotently.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { MediaStorage, SyncDirectoryStructure, type EntityId } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import {
  createTestDatabase,
  cleanupTestDatabase,
  createTestNote,
  type TestDatabaseContext,
} from '../../database/__tests__/test-utils';
import { indexImageAttachments } from '../image-attachment-indexer';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);

describe('indexImageAttachments', () => {
  let ctx: TestDatabaseContext;
  let sdPath: string;
  let media: MediaStorage;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    sdPath = await mkdtemp(join(tmpdir(), 'nc-img-index-'));
    await ctx.db
      .getAdapter()
      .exec(
        `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', ?, 'Work', 1, 0)`,
        [sdPath]
      );
    const fsAdapter = new NodeFileSystemAdapter();
    media = new MediaStorage(
      fsAdapter,
      new SyncDirectoryStructure(fsAdapter, { id: 'sd-1', path: sdPath, label: 'Work' })
    );
    await ctx.db.upsertNote(
      createTestNote({ id: 'note-1' as EntityId, title: 'N', sdId: 'sd-1', folderId: null })
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
    await rm(sdPath, { recursive: true, force: true });
  });

  it('registers images saved for a note, using the original filename', async () => {
    const saved = await media.saveMedia('note', 'note-1', PNG, 'image/png', 'holiday.png');

    const count = await indexImageAttachments(ctx.db);

    expect(count).toBe(1);
    const row = await ctx.db.getAttachment(saved.attachmentId);
    expect(row).toMatchObject({
      id: saved.attachmentId,
      sdId: 'sd-1',
      itemId: 'note-1',
      filename: 'holiday.png',
      mimeType: 'image/png',
      type: 'image',
      size: PNG.length,
      deletedAt: null,
    });
  });

  it('ignores PDF byproducts (thumbnail and rendered page) stored beside media', async () => {
    const saved = await media.saveMedia('note', 'note-1', PNG, 'image/png', 'real.png');
    const dir = media.getItemMediaPath('note', 'note-1');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'abc123_thumb.jpg'), PNG);
    await writeFile(join(dir, 'report_page_1.png'), PNG);

    const count = await indexImageAttachments(ctx.db);

    expect(count).toBe(1);
    const result = await ctx.db.browseAttachments({});
    expect(result.items.map((i) => i.id)).toEqual([saved.attachmentId]);
  });

  it('makes the image visible to browseAttachments with owner info', async () => {
    await media.saveMedia('note', 'note-1', PNG, 'image/png', 'holiday.png');
    await indexImageAttachments(ctx.db);

    const result = await ctx.db.browseAttachments({});
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ ownerTitle: 'N', ownerType: 'note', sdName: 'Work' });
  });

  it('registers images owned by tasks (under the task media path)', async () => {
    await ctx.db.upsertNote(
      createTestNote({ id: 'task-1' as EntityId, title: 'T', sdId: 'sd-1', folderId: null })
    );
    await ctx.db.getAdapter().exec(
      `INSERT INTO projects (id, name, slug_prefix, sd_id, default_folder_id, created, modified, deleted)
       VALUES ('proj-1', 'P', 'p', 'sd-1', NULL, 1, 1, 0)`
    );
    await ctx.db.getAdapter().exec(
      `INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified)
       VALUES ('task-1', 'proj-1', 'todo', 3, 1, 1)`
    );
    const saved = await media.saveMedia('task', 'task-1', PNG, 'image/png', 'shot.png');

    await indexImageAttachments(ctx.db);

    const row = await ctx.db.getAttachment(saved.attachmentId);
    expect(row).toMatchObject({ itemId: 'task-1', filename: 'shot.png' });
    const result = await ctx.db.browseAttachments({});
    expect(result.items[0]!.ownerType).toBe('task');
  });

  it('is idempotent and never resurrects or overwrites an existing row', async () => {
    const saved = await media.saveMedia('note', 'note-1', PNG, 'image/png', 'a.png');
    await indexImageAttachments(ctx.db);
    const first = await ctx.db.getAttachment(saved.attachmentId);
    await ctx.db
      .getAdapter()
      .exec(`UPDATE attachments SET deleted_at = 99 WHERE id = ?`, [saved.attachmentId]);

    const count = await indexImageAttachments(ctx.db);

    expect(count).toBe(0);
    const after = await ctx.db.getAttachment(saved.attachmentId);
    expect(after!.deletedAt).toBe(99);
    expect(first!.filename).toBe('a.png');
  });

  it('skips deleted notes', async () => {
    await ctx.db.upsertNote(
      createTestNote({
        id: 'note-dead' as EntityId,
        title: 'Dead',
        sdId: 'sd-1',
        folderId: null,
        deleted: true,
      })
    );
    await media.saveMedia('note', 'note-dead', PNG, 'image/png', 'dead.png');

    expect(await indexImageAttachments(ctx.db)).toBe(0);
  });

  it('survives an SD whose directory is missing and still indexes the others', async () => {
    await ctx.db
      .getAdapter()
      .exec(
        `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-gone', '/nonexistent/nc-xyz', 'Gone', 1, 0)`
      );
    await ctx.db.upsertNote(
      createTestNote({ id: 'note-gone' as EntityId, title: 'G', sdId: 'sd-gone', folderId: null })
    );
    await media.saveMedia('note', 'note-1', PNG, 'image/png', 'ok.png');

    expect(await indexImageAttachments(ctx.db)).toBe(1);
  });

  it('falls back to the media filename when metadata is missing', async () => {
    const saved = await media.saveMedia('note', 'note-1', PNG, 'image/png', 'x.png');
    await rm(media.getMediaMetadataPath('note', 'note-1', saved.attachmentId));

    await indexImageAttachments(ctx.db);

    const row = await ctx.db.getAttachment(saved.attachmentId);
    expect(row!.filename).toBe(saved.filename);
  });
});
