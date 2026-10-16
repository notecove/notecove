/**
 * Migration v53 -> v54 Tests
 *
 * comment_threads and comment_replies gain a nullable content_json column
 * (serialized ProseMirror doc for rich comments). Legacy rows keep NULL.
 */

import { createTestDatabase, cleanupTestDatabase, type TestDatabaseContext } from './test-utils';
import { SCHEMA_VERSION, type DatabaseAdapter } from '@notecove/shared';
import { CommentRepository } from '../comment-repository';

describe('Migration v53 -> v54', () => {
  let ctx: TestDatabaseContext;
  let adapter: DatabaseAdapter;
  let repo: CommentRepository;

  beforeEach(async () => {
    ctx = await createTestDatabase();
    adapter = ctx.db.getAdapter();
    repo = new CommentRepository(adapter);
    await adapter.exec(
      `INSERT INTO storage_dirs (id, path, name, created, is_active) VALUES ('sd-1', '/tmp/sd-1', 'SD', 1000, 0)`
    );
    await adapter.exec(
      `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_text, content_preview)
       VALUES ('note-1', 'N', 'sd-1', NULL, 1, 1, 0, 0, '', '')`
    );
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  const thread = (extra: { contentJson?: string | null } = {}) => ({
    id: 't1',
    noteId: 'note-1',
    anchorStart: new Uint8Array([1]),
    anchorEnd: new Uint8Array([2]),
    originalText: 'sel',
    authorId: 'a',
    authorName: 'A',
    authorHandle: '@a',
    content: '',
    contentJson: null,
    created: 1,
    modified: 1,
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    ...extra,
  });

  it('is at schema version 54 or later', async () => {
    expect(await ctx.db.getCurrentVersion()).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(54);
  });

  it('adds nullable content_json to comment_threads and comment_replies', async () => {
    for (const table of ['comment_threads', 'comment_replies']) {
      const cols = await adapter.all<{ name: string; notnull: number }>(
        `PRAGMA table_info(${table})`
      );
      const col = cols.find((c) => c.name === 'content_json');
      expect(col).toBeDefined();
      expect(col?.notnull).toBe(0);
    }
  });

  it('round-trips thread contentJson and keeps null for legacy', async () => {
    await repo.upsertCommentThread(thread({ contentJson: '{"type":"doc"}' }));
    expect((await repo.getCommentThread('t1'))?.contentJson).toBe('{"type":"doc"}');

    await repo.upsertCommentThread(thread({ contentJson: null }));
    expect((await repo.getCommentThread('t1'))?.contentJson).toBeNull();
  });

  it('round-trips reply contentJson and keeps null for legacy', async () => {
    await repo.upsertCommentThread(thread());
    const reply = {
      id: 'r1',
      threadId: 't1',
      authorId: 'a',
      authorName: 'A',
      authorHandle: '@a',
      content: '',
      contentJson: '{"type":"doc","content":[]}',
      created: 1,
      modified: 1,
    };
    await repo.upsertCommentReply(reply);
    expect((await repo.getCommentReply('r1'))?.contentJson).toBe(reply.contentJson);
    expect((await repo.getRepliesForThread('t1'))[0]?.contentJson).toBe(reply.contentJson);

    await repo.upsertCommentReply({ ...reply, contentJson: null });
    expect((await repo.getCommentReply('r1'))?.contentJson).toBeNull();
  });
});
