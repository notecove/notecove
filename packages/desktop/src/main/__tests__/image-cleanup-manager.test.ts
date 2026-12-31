/**
 * Tests for ImageCleanupManager
 *
 * @see plans/add-images/PLAN-PHASE-7.md
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  NoteDoc,
  NoteStorageManager,
  TaskStorageManager,
  ChannelDoc,
  ChannelStorageManager,
  SyncDirectoryStructure,
  getShardedPath,
  type Database,
  type NoteSyncStateDb,
  type TaskSyncStateDb,
  type ChatChannelSyncStateDb,
} from '@notecove/shared';
import { createMockDatabaseAsReal } from './test-utils';
import { NodeFileSystemAdapter } from '../storage/node-fs-adapter';
import * as Y from 'yjs';
import {
  ImageCleanupManager,
  extractImageReferencesFromXmlFragment,
} from '../image-cleanup-manager';

const dummyNoteSyncStateDb: NoteSyncStateDb = {
  getNoteSyncState: async () => null,
  upsertNoteSyncState: async () => {},
};

const dummyTaskSyncStateDb: TaskSyncStateDb = {
  getTaskSyncState: async () => null,
  upsertTaskSyncState: async () => {},
};

const dummyChannelSyncStateDb: ChatChannelSyncStateDb = {
  getChatChannelSyncState: async () => null,
  upsertChatChannelSyncState: async () => {},
};

/** Writes a note's content to disk using the real sharded append-log storage format. */
async function writeNoteToSharded(
  sdPath: string,
  sdId: string,
  noteId: string,
  buildDoc: (noteDoc: NoteDoc) => void
): Promise<void> {
  const noteDoc = new NoteDoc(noteId);
  noteDoc.doc.transact(() => buildDoc(noteDoc));

  const fsAdapter = new NodeFileSystemAdapter();
  const structure = new SyncDirectoryStructure(fsAdapter, {
    id: sdId,
    path: sdPath,
    label: 'Test SD',
  });
  const paths = structure.getNotePaths(noteId);
  const manager = new NoteStorageManager(
    fsAdapter,
    dummyNoteSyncStateDb,
    'test-profile',
    'test-instance'
  );
  await manager.saveUpdate(sdId, noteId, paths, Y.encodeStateAsUpdate(noteDoc.doc));
}

/** Writes a task's content to disk using the real sharded append-log storage format. */
async function writeTaskToSharded(
  sdPath: string,
  sdId: string,
  taskId: string,
  buildDoc: (taskDoc: NoteDoc) => void
): Promise<void> {
  const taskDoc = new NoteDoc(taskId);
  taskDoc.doc.transact(() => buildDoc(taskDoc));

  const fsAdapter = new NodeFileSystemAdapter();
  const structure = new SyncDirectoryStructure(fsAdapter, {
    id: sdId,
    path: sdPath,
    label: 'Test SD',
  });
  const paths = structure.getTaskPaths(taskId);
  const manager = new TaskStorageManager(
    fsAdapter,
    dummyTaskSyncStateDb,
    'test-profile',
    'test-instance'
  );
  await manager.saveUpdate(sdId, taskId, paths, Y.encodeStateAsUpdate(taskDoc.doc));
}

/**
 * Writes a channel's content to disk using the real sharded append-log storage
 * format ({SD}/channels/{a}/{b}/{channelId}/logs|snapshots/), mirroring
 * writeNoteToSharded/writeTaskToSharded. SyncDirectoryStructure has no public
 * getChannelPaths (only AppendLogManager computes it, privately), so paths are
 * derived the same way AppendLogManager and cli-server.ts do: getShardedPath.
 */
async function writeChannelToSharded(
  sdPath: string,
  sdId: string,
  channelId: string,
  buildDoc: (channelDoc: ChannelDoc) => void
): Promise<void> {
  const channelDoc = new ChannelDoc(channelId);
  buildDoc(channelDoc);

  const fsAdapter = new NodeFileSystemAdapter();
  const shardedRelativePath = getShardedPath('channels', channelId).replace(/\/$/, '');
  const channelRoot = fsAdapter.joinPath(sdPath, shardedRelativePath);
  const paths = {
    logs: fsAdapter.joinPath(channelRoot, 'logs'),
    snapshots: fsAdapter.joinPath(channelRoot, 'snapshots'),
  };
  const manager = new ChannelStorageManager(
    fsAdapter,
    dummyChannelSyncStateDb,
    'test-profile',
    'test-instance'
  );
  await manager.saveUpdate(sdId, channelId, paths, Y.encodeStateAsUpdate(channelDoc.doc));
}

describe('ImageCleanupManager', () => {
  let tempDir: string;
  let mockAdapter: {
    all: jest.Mock;
    get: jest.Mock;
    exec: jest.Mock;
  };
  let mockDb: Database;
  let manager: ImageCleanupManager;

  beforeEach(() => {
    // Create temp directory for test files
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'image-cleanup-test-'));

    // Create mock database adapter (cached so mockImplementation persists)
    mockAdapter = {
      all: jest.fn(),
      get: jest.fn(),
      exec: jest.fn(),
    };

    mockDb = createMockDatabaseAsReal({
      getAdapter: (() => mockAdapter) as jest.Mock,
    });

    manager = new ImageCleanupManager(mockDb);
  });

  afterEach(() => {
    // Clean up temp directory
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe('extractImageReferencesFromXmlFragment', () => {
    it('should extract imageId from notecoveImage node', () => {
      const noteDoc = new NoteDoc('test-note-1');

      // Create an image node manually
      noteDoc.doc.transact(() => {
        const imageNode = new Y.XmlElement('notecoveImage');
        imageNode.setAttribute('imageId', 'img-123');
        imageNode.setAttribute('sdId', '1');
        noteDoc.content.insert(0, [imageNode]);
      });

      const refs = extractImageReferencesFromXmlFragment(noteDoc.content);

      expect(refs).toContain('img-123');
      expect(refs.length).toBe(1);
    });

    it('should extract multiple imageIds from content', () => {
      const noteDoc = new NoteDoc('test-note-2');

      noteDoc.doc.transact(() => {
        // Add paragraph
        const para = new Y.XmlElement('paragraph');
        noteDoc.content.insert(0, [para]);

        // Add first image
        const img1 = new Y.XmlElement('notecoveImage');
        img1.setAttribute('imageId', 'img-aaa');
        img1.setAttribute('sdId', '1');
        noteDoc.content.insert(1, [img1]);

        // Add second image
        const img2 = new Y.XmlElement('notecoveImage');
        img2.setAttribute('imageId', 'img-bbb');
        img2.setAttribute('sdId', '1');
        noteDoc.content.insert(2, [img2]);
      });

      const refs = extractImageReferencesFromXmlFragment(noteDoc.content);

      expect(refs).toContain('img-aaa');
      expect(refs).toContain('img-bbb');
      expect(refs.length).toBe(2);
    });

    it('should return empty array for content with no images', () => {
      const noteDoc = new NoteDoc('test-note-3');

      noteDoc.doc.transact(() => {
        const para = new Y.XmlElement('paragraph');
        const text = new Y.XmlText('Hello world');
        para.insert(0, [text]);
        noteDoc.content.insert(0, [para]);
      });

      const refs = extractImageReferencesFromXmlFragment(noteDoc.content);

      expect(refs).toEqual([]);
    });

    it('should handle nested content with images', () => {
      const noteDoc = new NoteDoc('test-note-4');

      noteDoc.doc.transact(() => {
        // Create a blockquote containing an image
        const blockquote = new Y.XmlElement('blockquote');
        const img = new Y.XmlElement('notecoveImage');
        img.setAttribute('imageId', 'img-nested');
        img.setAttribute('sdId', '1');
        blockquote.insert(0, [img]);
        noteDoc.content.insert(0, [blockquote]);
      });

      const refs = extractImageReferencesFromXmlFragment(noteDoc.content);

      expect(refs).toContain('img-nested');
    });

    it('should skip images without imageId attribute', () => {
      const noteDoc = new NoteDoc('test-note-5');

      noteDoc.doc.transact(() => {
        const img = new Y.XmlElement('notecoveImage');
        // No imageId set
        img.setAttribute('sdId', '1');
        noteDoc.content.insert(0, [img]);
      });

      const refs = extractImageReferencesFromXmlFragment(noteDoc.content);

      expect(refs).toEqual([]);
    });
  });

  describe('detectUnreferencedImages', () => {
    it('should detect images in database not referenced by any note', async () => {
      // Set up SD with notes and media
      const sdPath = path.join(tempDir, 'sd1');
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      // Create a note that references img-used, using the real sharded storage format
      await writeNoteToSharded(sdPath, '1', 'note-1', (noteDoc) => {
        const img = new Y.XmlElement('notecoveImage');
        img.setAttribute('imageId', 'img-used');
        img.setAttribute('sdId', '1');
        noteDoc.content.insert(0, [img]);
      });

      // Create image files
      fs.writeFileSync(path.join(sdPath, 'media', 'img-used.png'), 'used image');
      fs.writeFileSync(path.join(sdPath, 'media', 'img-orphan.png'), 'orphan image');

      // Mock database
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          return [{ id: 'note-1' }];
        }
        if (sql.includes('FROM images')) {
          return [
            {
              id: 'img-used',
              sd_id: '1',
              filename: 'img-used.png',
              created: Date.now(),
            },
            {
              id: 'img-orphan',
              sd_id: '1',
              filename: 'img-orphan.png',
              created: Date.now(),
            },
          ];
        }
        return [];
      });

      const unreferenced = await manager.detectUnreferencedImages('1');

      expect(unreferenced.length).toBe(1);
      expect(unreferenced[0]?.imageId).toBe('img-orphan');
    });

    it('should not mark recently created orphans as safe to delete', async () => {
      const sdPath = path.join(tempDir, 'sd2');
      fs.mkdirSync(path.join(sdPath, 'notes'), { recursive: true });
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      // Create orphan image file (recent)
      fs.writeFileSync(path.join(sdPath, 'media', 'img-recent.png'), 'recent orphan');

      // Mock database with recently created image
      // Recent date is handled by Date.now() in the mock
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          return [];
        }
        if (sql.includes('FROM images')) {
          return [
            { id: 'img-recent', sd_id: '1', filename: 'img-recent.png', created: Date.now() },
          ];
        }
        return [];
      });

      const unreferenced = await manager.detectUnreferencedImages('1', 14);

      expect(unreferenced.length).toBe(1);
      expect(unreferenced[0]?.safeToDelete).toBe(false);
    });

    it('should mark old orphans as safe to delete', async () => {
      const sdPath = path.join(tempDir, 'sd3');
      fs.mkdirSync(path.join(sdPath, 'notes'), { recursive: true });
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      // Create orphan image file
      fs.writeFileSync(path.join(sdPath, 'media', 'img-old.png'), 'old orphan');

      // Mock database with old image (20 days ago)
      const oldDate = Date.now() - 20 * 24 * 60 * 60 * 1000;
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          return [];
        }
        if (sql.includes('FROM images')) {
          return [{ id: 'img-old', sd_id: '1', filename: 'img-old.png', created: oldDate }];
        }
        return [];
      });

      const unreferenced = await manager.detectUnreferencedImages('1', 14);

      expect(unreferenced.length).toBe(1);
      expect(unreferenced[0]?.safeToDelete).toBe(true);
    });

    it('should never mark referenced images as unreferenced', async () => {
      const sdPath = path.join(tempDir, 'sd4');
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      // Create a note that references the image, using the real sharded storage format
      await writeNoteToSharded(sdPath, '1', 'note-1', (noteDoc) => {
        const img = new Y.XmlElement('notecoveImage');
        img.setAttribute('imageId', 'img-ref');
        img.setAttribute('sdId', '1');
        noteDoc.content.insert(0, [img]);
      });

      fs.writeFileSync(path.join(sdPath, 'media', 'img-ref.png'), 'referenced');

      // Mock database
      const oldDate = Date.now() - 100 * 24 * 60 * 60 * 1000;
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          return [{ id: 'note-1' }];
        }
        if (sql.includes('FROM images')) {
          return [{ id: 'img-ref', sd_id: '1', filename: 'img-ref.png', created: oldDate }];
        }
        return [];
      });

      const unreferenced = await manager.detectUnreferencedImages('1');

      expect(unreferenced.length).toBe(0);
    });

    it('should include soft-deleted note references', async () => {
      const sdPath = path.join(tempDir, 'sd5');
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      // Create a soft-deleted note that references the image, using the real sharded
      // storage format
      await writeNoteToSharded(sdPath, '1', 'deleted-note', (noteDoc) => {
        const img = new Y.XmlElement('notecoveImage');
        img.setAttribute('imageId', 'img-in-deleted');
        img.setAttribute('sdId', '1');
        noteDoc.content.insert(0, [img]);
      });

      fs.writeFileSync(path.join(sdPath, 'media', 'img-in-deleted.png'), 'in deleted note');

      // Mock database - include soft-deleted notes
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          // Include soft-deleted note
          return [{ id: 'deleted-note' }];
        }
        if (sql.includes('FROM images')) {
          const oldDate = Date.now() - 100 * 24 * 60 * 60 * 1000;
          return [
            {
              id: 'img-in-deleted',
              sd_id: '1',
              filename: 'img-in-deleted.png',
              created: oldDate,
            },
          ];
        }
        return [];
      });

      const unreferenced = await manager.detectUnreferencedImages('1');

      // Image in soft-deleted note should NOT be unreferenced
      expect(unreferenced.length).toBe(0);
    });
  });

  describe('comment image references', () => {
    const richDoc = (imageId: string): string =>
      JSON.stringify({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'see' }] },
          { type: 'notecoveImage', attrs: { imageId, sdId: '1' } },
        ],
      });

    it('counts images referenced only from comment threads and replies', async () => {
      const sdPath = path.join(tempDir, 'sd-comments');
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      await writeNoteToSharded(sdPath, '1', 'note-c', (noteDoc) => {
        const threadId = noteDoc.addCommentThread({
          noteId: 'note-c',
          anchorStart: new Uint8Array([1]),
          anchorEnd: new Uint8Array([2]),
          originalText: 'x',
          authorId: 'a',
          authorName: 'A',
          authorHandle: '@a',
          content: '',
          contentJson: richDoc('img-in-thread'),
          created: 1,
          modified: 1,
          resolved: false,
        });
        noteDoc.addReply(threadId, {
          threadId,
          authorId: 'a',
          authorName: 'A',
          authorHandle: '@a',
          content: '',
          contentJson: richDoc('img-in-reply'),
          created: 2,
          modified: 2,
        });
      });

      const oldDate = Date.now() - 100 * 24 * 60 * 60 * 1000;
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) return [{ name: 'images' }];
        if (sql.includes('storage_dirs')) return [{ id: '1', name: 'Test SD', path: sdPath }];
        if (sql.includes('FROM notes')) return [{ id: 'note-c' }];
        if (sql.includes('FROM images')) {
          return ['img-in-thread', 'img-in-reply', 'img-orphan'].map((id) => ({
            id,
            sd_id: '1',
            filename: `${id}.png`,
            created: oldDate,
          }));
        }
        return [];
      });

      const unreferenced = await manager.detectUnreferencedImages('1');

      expect(unreferenced.map((u) => u.imageId)).toEqual(['img-orphan']);
    });
  });

  describe('task image references (gh#103)', () => {
    it('should treat an image referenced only from a task as referenced, not orphaned', async () => {
      const sdPath = path.join(tempDir, 'sd-task');
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      await writeTaskToSharded(sdPath, '1', 'task-1', (taskDoc) => {
        const img = new Y.XmlElement('notecoveImage');
        img.setAttribute('imageId', 'img-in-task');
        img.setAttribute('sdId', '1');
        taskDoc.content.insert(0, [img]);
      });

      fs.writeFileSync(path.join(sdPath, 'media', 'img-in-task.png'), 'task image');
      fs.writeFileSync(path.join(sdPath, 'media', 'img-orphan.png'), 'orphan image');

      const oldDate = Date.now() - 100 * 24 * 60 * 60 * 1000;
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM tasks')) {
          return [{ id: 'task-1' }];
        }
        if (sql.includes('FROM notes')) {
          return [];
        }
        if (sql.includes('FROM images')) {
          return [
            { id: 'img-in-task', sd_id: '1', filename: 'img-in-task.png', created: oldDate },
            { id: 'img-orphan', sd_id: '1', filename: 'img-orphan.png', created: oldDate },
          ];
        }
        return [];
      });

      const unreferenced = await manager.detectUnreferencedImages('1');

      expect(unreferenced.map((u) => u.imageId)).toEqual(['img-orphan']);
    });
  });

  describe('channel message image references (gh#131)', () => {
    const richDoc = (imageId: string): string =>
      JSON.stringify({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'see' }] },
          { type: 'notecoveImage', attrs: { imageId, sdId: '1' } },
        ],
      });

    it('should treat an image referenced only from a channel message as referenced, not orphaned', async () => {
      const sdPath = path.join(tempDir, 'sd-channel-message');
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      await writeChannelToSharded(sdPath, '1', 'channel-1', (channelDoc) => {
        channelDoc.initialize({
          id: 'channel-1',
          sdId: '1',
          name: 'Test Channel',
          participants: ['user-1'],
          deleted: false,
        });
        channelDoc.addMessage({
          channelId: 'channel-1',
          authorId: 'user-1',
          authorName: 'User One',
          authorHandle: '@user1',
          content: 'see',
          contentJson: richDoc('img-in-message'),
          created: 1,
          modified: 1,
        });
      });

      const oldDate = Date.now() - 100 * 24 * 60 * 60 * 1000;
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) return [{ name: 'images' }];
        if (sql.includes('storage_dirs')) return [{ id: '1', name: 'Test SD', path: sdPath }];
        if (sql.includes('FROM notes')) return [];
        if (sql.includes('FROM tasks')) return [];
        if (sql.includes('FROM chat_channels')) return [{ id: 'channel-1' }];
        if (sql.includes('FROM images')) {
          return [
            {
              id: 'img-in-message',
              sd_id: '1',
              filename: 'img-in-message.png',
              created: oldDate,
            },
            { id: 'img-orphan', sd_id: '1', filename: 'img-orphan.png', created: oldDate },
          ];
        }
        return [];
      });

      const unreferenced = await manager.detectUnreferencedImages('1');

      expect(unreferenced.map((u) => u.imageId)).toEqual(['img-orphan']);
    });

    it('should treat an image referenced only from a channel message reply as referenced, not orphaned', async () => {
      const sdPath = path.join(tempDir, 'sd-channel-reply');
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      await writeChannelToSharded(sdPath, '1', 'channel-2', (channelDoc) => {
        channelDoc.initialize({
          id: 'channel-2',
          sdId: '1',
          name: 'Test Channel',
          participants: ['user-1'],
          deleted: false,
        });
        const messageId = channelDoc.addMessage({
          channelId: 'channel-2',
          authorId: 'user-1',
          authorName: 'User One',
          authorHandle: '@user1',
          content: 'no image here',
          created: 1,
          modified: 1,
        });
        channelDoc.addReply(messageId, {
          messageId,
          authorId: 'user-1',
          authorName: 'User One',
          authorHandle: '@user1',
          content: 'see',
          contentJson: richDoc('img-in-reply'),
          created: 2,
          modified: 2,
        });
      });

      const oldDate = Date.now() - 100 * 24 * 60 * 60 * 1000;
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) return [{ name: 'images' }];
        if (sql.includes('storage_dirs')) return [{ id: '1', name: 'Test SD', path: sdPath }];
        if (sql.includes('FROM notes')) return [];
        if (sql.includes('FROM tasks')) return [];
        if (sql.includes('FROM chat_channels')) return [{ id: 'channel-2' }];
        if (sql.includes('FROM images')) {
          return [
            { id: 'img-in-reply', sd_id: '1', filename: 'img-in-reply.png', created: oldDate },
            { id: 'img-orphan', sd_id: '1', filename: 'img-orphan.png', created: oldDate },
          ];
        }
        return [];
      });

      const unreferenced = await manager.detectUnreferencedImages('1');

      expect(unreferenced.map((u) => u.imageId)).toEqual(['img-orphan']);
    });
  });

  describe('SQL query correctness', () => {
    it('should query notes table using "id" column (not "note_id")', async () => {
      const sdPath = path.join(tempDir, 'sd-sql-test');
      fs.mkdirSync(path.join(sdPath, 'notes'), { recursive: true });
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      const capturedQueries: string[] = [];

      mockAdapter.all.mockImplementation((sql: string) => {
        capturedQueries.push(sql);
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          return [{ id: 'test-note' }];
        }
        if (sql.includes('FROM images')) {
          return [];
        }
        return [];
      });

      await manager.detectUnreferencedImages('1');

      // Find the notes query
      const notesQuery = capturedQueries.find((q) => q.includes('FROM notes'));
      expect(notesQuery).toBeDefined();
      // Should use "SELECT id" not "SELECT note_id"
      expect(notesQuery).toMatch(/SELECT\s+id/i);
      expect(notesQuery).not.toMatch(/SELECT\s+note_id/i);
    });

    it('should query storage_dirs with string id type', async () => {
      const sdPath = path.join(tempDir, 'sd-type-test');
      fs.mkdirSync(path.join(sdPath, 'notes'), { recursive: true });
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      let sdIdParam: unknown;

      mockAdapter.all.mockImplementation((sql: string, params?: unknown[]) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs') && params) {
          sdIdParam = params[0];
          return [{ id: 'test-sd', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          return [];
        }
        if (sql.includes('FROM images')) {
          return [];
        }
        return [];
      });

      // Pass string sdId
      await manager.detectUnreferencedImages('test-sd');

      // Verify string was passed, not number
      expect(typeof sdIdParam).toBe('string');
      expect(sdIdParam).toBe('test-sd');
    });
  });

  describe('cleanupOrphanedImages', () => {
    it('should delete unreferenced images that are safe to delete', async () => {
      const sdPath = path.join(tempDir, 'sd-cleanup');
      fs.mkdirSync(path.join(sdPath, 'notes'), { recursive: true });
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      // Create orphan image
      const orphanPath = path.join(sdPath, 'media', 'img-orphan.png');
      fs.writeFileSync(orphanPath, 'orphan');

      // Mock database
      const oldDate = Date.now() - 20 * 24 * 60 * 60 * 1000;
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          return [];
        }
        if (sql.includes('FROM images')) {
          return [{ id: 'img-orphan', sd_id: '1', filename: 'img-orphan.png', created: oldDate }];
        }
        return [];
      });
      mockAdapter.exec.mockResolvedValue(undefined);

      const stats = await manager.cleanupOrphanedImages('1', {
        gracePeriodDays: 14,
        dryRun: false,
      });

      // File should be deleted
      expect(fs.existsSync(orphanPath)).toBe(false);
      expect(stats.deletedImages).toBe(1);
      expect(stats.bytesReclaimed).toBeGreaterThan(0);
    });

    it('should not delete images in dry run mode', async () => {
      const sdPath = path.join(tempDir, 'sd-dryrun');
      fs.mkdirSync(path.join(sdPath, 'notes'), { recursive: true });
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      // Create orphan image
      const orphanPath = path.join(sdPath, 'media', 'img-orphan.png');
      fs.writeFileSync(orphanPath, 'orphan');

      // Mock database
      const oldDate = Date.now() - 20 * 24 * 60 * 60 * 1000;
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          return [];
        }
        if (sql.includes('FROM images')) {
          return [{ id: 'img-orphan', sd_id: '1', filename: 'img-orphan.png', created: oldDate }];
        }
        return [];
      });

      const stats = await manager.cleanupOrphanedImages('1', { gracePeriodDays: 14, dryRun: true });

      // File should NOT be deleted in dry run
      expect(fs.existsSync(orphanPath)).toBe(true);
      expect(stats.deletedImages).toBe(0);
      expect(stats.wouldDelete.length).toBe(1);
      expect(stats.wouldDelete[0]).toBe('img-orphan');
    });

    it('should skip images within grace period', async () => {
      const sdPath = path.join(tempDir, 'sd-grace');
      fs.mkdirSync(path.join(sdPath, 'notes'), { recursive: true });
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });

      // Create recent orphan image
      const orphanPath = path.join(sdPath, 'media', 'img-recent.png');
      fs.writeFileSync(orphanPath, 'recent orphan');

      // Mock database with recent image
      // Recent date is handled by Date.now() in the mock
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          return [];
        }
        if (sql.includes('FROM images')) {
          return [
            { id: 'img-recent', sd_id: '1', filename: 'img-recent.png', created: Date.now() },
          ];
        }
        return [];
      });

      const stats = await manager.cleanupOrphanedImages('1', {
        gracePeriodDays: 14,
        dryRun: false,
      });

      // File should NOT be deleted (within grace period)
      expect(fs.existsSync(orphanPath)).toBe(true);
      expect(stats.deletedImages).toBe(0);
      expect(stats.skippedImages).toBe(1);
    });

    it('should also delete corresponding thumbnails', async () => {
      const sdPath = path.join(tempDir, 'sd-thumbs');
      const thumbnailDir = path.join(tempDir, 'thumbnails');
      fs.mkdirSync(path.join(sdPath, 'notes'), { recursive: true });
      fs.mkdirSync(path.join(sdPath, 'media'), { recursive: true });
      fs.mkdirSync(thumbnailDir, { recursive: true });

      // Create orphan image and thumbnail
      const orphanPath = path.join(sdPath, 'media', 'img-orphan.png');
      const thumbPath = path.join(thumbnailDir, '1', 'img-orphan.jpg');
      fs.mkdirSync(path.dirname(thumbPath), { recursive: true });
      fs.writeFileSync(orphanPath, 'orphan');
      fs.writeFileSync(thumbPath, 'thumbnail');

      // Create manager with thumbnail path
      const managerWithThumbs = new ImageCleanupManager(mockDb, thumbnailDir);

      // Mock database
      const oldDate = Date.now() - 20 * 24 * 60 * 60 * 1000;
      mockAdapter.all.mockImplementation((sql: string) => {
        if (sql.includes('sqlite_master')) {
          return [{ name: 'images' }];
        }
        if (sql.includes('storage_dirs')) {
          return [{ id: '1', name: 'Test SD', path: sdPath }];
        }
        if (sql.includes('FROM notes')) {
          return [];
        }
        if (sql.includes('FROM images')) {
          return [{ id: 'img-orphan', sd_id: '1', filename: 'img-orphan.png', created: oldDate }];
        }
        return [];
      });
      mockAdapter.exec.mockResolvedValue(undefined);

      const stats = await managerWithThumbs.cleanupOrphanedImages('1', {
        gracePeriodDays: 14,
        dryRun: false,
      });

      // Both image and thumbnail should be deleted
      expect(fs.existsSync(orphanPath)).toBe(false);
      expect(fs.existsSync(thumbPath)).toBe(false);
      expect(stats.thumbnailsDeleted).toBe(1);
    });
  });
});
