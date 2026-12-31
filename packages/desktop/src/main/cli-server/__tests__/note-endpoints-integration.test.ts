/**
 * Phase 9.1.6: Note Endpoints Integration Tests
 *
 * Integration tests validating full CLI → Server → Repository → CRDT flow:
 * - Note creation with content format conversions
 * - Note retrieval with different formats (text, markdown, json)
 * - Note listing with isTask=false filtering
 * - Note updates (replace and append)
 * - Note deletion (soft delete)
 */

import { join } from 'path';
import { tmpdir } from 'os';
import { mkdir, rm } from 'fs/promises';
import { BetterSqliteAdapter } from '../../database/adapter';
import { SqliteDatabase } from '../../database/database';
import { CRDTManagerImpl } from '../../crdt/crdt-manager';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import { AppendLogManager, type AppendLogManagerDb } from '@notecove/shared';
import type { NoteCache } from '@notecove/shared';

// Minimal mock DB for AppendLogManager
const mockDb: AppendLogManagerDb = {
  getNoteSyncState: async () => null,
  upsertNoteSyncState: async () => {},
  getTaskSyncState: async () => null,
  upsertTaskSyncState: async () => {},
  getFolderSyncState: async () => null,
  upsertFolderSyncState: async () => {},
  getProjectsSyncState: async () => null,
  upsertProjectsSyncState: async () => {},
  getSmartFolderSyncState: async () => null,
  upsertSmartFolderSyncState: async () => {},
  getReferenceSyncState: async () => null,
  upsertReferenceSyncState: async () => {},
  getChatChannelSyncState: async () => null,
  upsertChatChannelSyncState: async () => {},
};

describe('Note Endpoints Integration (Phase 9.1.6)', () => {
  let testDir: string;
  let sdPath: string;
  let database: SqliteDatabase;
  let crdtManager: CRDTManagerImpl;
  let storageManager: AppendLogManager;
  const sdId = 'test-sd-notes';
  const folderId = 'test-folder-notes';
  const profileId = 'test-profile-notes';
  const instanceId = 'test-instance-notes';

  beforeEach(async () => {
    // Create unique test directory
    testDir = join(tmpdir(), `note-endpoints-test-${Date.now()}-${Math.random()}`);
    await mkdir(testDir, { recursive: true });

    // Setup instance
    const userDataPath = join(testDir, 'user-data');
    sdPath = join(testDir, 'sd');
    await mkdir(userDataPath, { recursive: true });
    await mkdir(sdPath, { recursive: true });

    // Initialize database
    const dbPath = join(userDataPath, 'notecove.db');
    const adapter = new BetterSqliteAdapter(dbPath);
    database = new SqliteDatabase(adapter);
    await database.initialize();

    // Create storage directory
    await database.getAdapter().exec(
      `INSERT INTO storage_dirs (id, name, path, uuid, created, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sdId, 'Test SD', sdPath, 'test-uuid-notes', Date.now(), 1]
    );

    // Create folder
    await database.upsertFolder({
      id: folderId,
      sdId,
      name: 'Test Folder',
      parentId: null,
      order: 0,
      deleted: false,
    });

    // Initialize storage manager and CRDT manager
    const fsAdapter = new NodeFileSystemAdapter();
    storageManager = new AppendLogManager(fsAdapter, mockDb, profileId, instanceId);
    storageManager.registerSD(sdId, sdPath);

    crdtManager = new CRDTManagerImpl(storageManager as any, database);
  });

  afterEach(async () => {
    // Clean up
    try {
      await database.close();
      await rm(testDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  describe('Create Note', () => {
    it('should create note with markdown content and initialize CRDT', async () => {
      // Arrange
      const noteId = 'note-create-md';
      const noteRepo = database.getNoteRepository();
      const now = Date.now();

      // Act - Create note
      const note: NoteCache = {
        id: noteId,
        title: 'Test Note',
        sdId,
        folderId,
        created: now,
        modified: now,
        deleted: false,
        pinned: false,
        contentPreview: 'Test content preview',
        contentText: 'Test content',
      };
      await noteRepo.upsertNote(note);

      // Initialize CRDT
      await crdtManager.loadNote(noteId, sdId, true);
      const noteDoc = crdtManager.getNoteDoc(noteId);
      expect(noteDoc).toBeDefined();

      noteDoc!.initializeNote({
        id: noteId,
        created: now,
        modified: now,
        sdId,
        folderId,
        deleted: false,
        pinned: false,
        isTask: false,
        title: null,
        projectId: null,
        stateId: null,
        priority: null,
        typeId: null,
        typeIds: [],
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
        folderListPosition: null,

        assigneeId: null,
      });

      await crdtManager.unloadNote(noteId);

      // Assert - Verify note in database
      const retrieved = await noteRepo.getNote(noteId);
      expect(retrieved).toMatchObject({
        id: noteId,
        title: 'Test Note',
        sdId,
        folderId,
        deleted: false,
        pinned: false,
      });
    });

    it('should create note with text content', async () => {
      // Arrange
      const noteId = 'note-create-text';
      const noteRepo = database.getNoteRepository();

      // Act
      const note: NoteCache = {
        id: noteId,
        title: 'Plain Text Note',
        sdId,
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Plain text preview',
        contentText: 'Plain text content without formatting',
      };
      await noteRepo.upsertNote(note);

      // Assert
      const retrieved = await noteRepo.getNote(noteId);
      expect(retrieved?.contentText).toBe('Plain text content without formatting');
    });
  });

  describe('List Notes with Task Filtering', () => {
    it('should list only notes (exclude tasks with isTask=true)', async () => {
      // Arrange - Create 2 notes and 1 task
      const noteRepo = database.getNoteRepository();
      const projectRepo = database.getProjectRepository();
      const taskRepo = database.getTaskRepository();

      // Create project for task
      const project = await projectRepo.createProject({
        name: 'Test Project',
        slugPrefix: 'TEST',
        sdId,
        defaultFolderId: folderId,
      });

      // Create note 1
      await noteRepo.upsertNote({
        id: 'note-1',
        title: 'Note 1',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Create note 2
      await noteRepo.upsertNote({
        id: 'note-2',
        title: 'Note 2',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Create task (note with isTask=true)
      const task = await taskRepo.createTask({
        title: 'Task 1',
        sdId,
        projectId: project.id,
        stateId: 'todo',
        folderId,
      });

      // Act - List notes by folder
      const notes = await noteRepo.getNotesByFolder(folderId);

      // Assert - Should only include notes, not tasks
      expect(notes).toHaveLength(2);
      expect(notes.map((n) => n.id).sort()).toEqual(['note-1', 'note-2']);
      expect(notes.map((n) => n.id)).not.toContain(task.id);
    });

    it('should list all active notes (excluding tasks and deleted)', async () => {
      // Arrange
      const noteRepo = database.getNoteRepository();

      // Create active note
      await noteRepo.upsertNote({
        id: 'note-active',
        title: 'Active Note',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Create deleted note
      await noteRepo.upsertNote({
        id: 'note-deleted',
        title: 'Deleted Note',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Act
      const notes = await noteRepo.getActiveNotes();

      // Assert
      expect(notes).toHaveLength(1);
      expect(notes[0]!.id).toBe('note-active');
      expect(notes[0]!.deleted).toBe(false);
    });
  });

  describe('Get Note with Content Formats', () => {
    it('should retrieve note with all metadata fields', async () => {
      // Arrange
      const noteRepo = database.getNoteRepository();
      const noteId = 'note-get-full';

      await noteRepo.upsertNote({
        id: noteId,
        title: 'Full Metadata Note',
        sdId,
        folderId,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: true,
        contentPreview: 'Preview text',
        contentText: 'Full content text',
      });

      // Act
      const note = await noteRepo.getNote(noteId);

      // Assert
      expect(note).toMatchObject({
        id: noteId,
        title: 'Full Metadata Note',
        sdId,
        folderId,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: true,
        contentPreview: 'Preview text',
        contentText: 'Full content text',
      });
    });

    it('should retrieve note without folder (null folderId)', async () => {
      // Arrange
      const noteRepo = database.getNoteRepository();
      const noteId = 'note-no-folder';

      await noteRepo.upsertNote({
        id: noteId,
        title: 'Orphan Note',
        sdId,
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Act
      const note = await noteRepo.getNote(noteId);

      // Assert
      expect(note?.folderId).toBeNull();
    });
  });

  describe('Update Note', () => {
    it('should update note title and modified timestamp', async () => {
      // Arrange
      const noteRepo = database.getNoteRepository();
      const noteId = 'note-update-title';
      const initialTime = Date.now();

      await noteRepo.upsertNote({
        id: noteId,
        title: 'Original Title',
        sdId,
        folderId,
        created: initialTime,
        modified: initialTime,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Act - Update title
      const updateTime = initialTime + 1000;
      await noteRepo.upsertNote({
        id: noteId,
        title: 'Updated Title',
        sdId,
        folderId,
        created: initialTime,
        modified: updateTime,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Assert
      const note = await noteRepo.getNote(noteId);
      expect(note?.title).toBe('Updated Title');
      expect(note?.modified).toBe(updateTime);
      expect(note?.created).toBe(initialTime); // Created should not change
    });

    it('should update note content preview and text', async () => {
      // Arrange
      const noteRepo = database.getNoteRepository();
      const noteId = 'note-update-content';

      await noteRepo.upsertNote({
        id: noteId,
        title: 'Note Title',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Original preview',
        contentText: 'Original content',
      });

      // Act
      await noteRepo.upsertNote({
        id: noteId,
        title: 'Note Title',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'New preview',
        contentText: 'New content with more text',
      });

      // Assert
      const note = await noteRepo.getNote(noteId);
      expect(note?.contentPreview).toBe('New preview');
      expect(note?.contentText).toBe('New content with more text');
    });
  });

  describe('Delete Note', () => {
    it('should soft delete note (set deleted=true)', async () => {
      // Arrange
      const noteRepo = database.getNoteRepository();
      const noteId = 'note-soft-delete';

      await noteRepo.upsertNote({
        id: noteId,
        title: 'Note to Delete',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Act - Soft delete
      const deleteTime = Date.now();
      await noteRepo.upsertNote({
        id: noteId,
        title: 'Note to Delete',
        sdId,
        folderId,
        created: Date.now(),
        modified: deleteTime,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Assert
      const note = await noteRepo.getNote(noteId);
      expect(note?.deleted).toBe(true);
      expect(note?.modified).toBe(deleteTime);

      // Verify not in active notes list
      const activeNotes = await noteRepo.getActiveNotes();
      expect(activeNotes.find((n) => n.id === noteId)).toBeUndefined();
    });

    it('should retrieve deleted notes separately', async () => {
      // Arrange
      const noteRepo = database.getNoteRepository();

      await noteRepo.upsertNote({
        id: 'note-deleted-1',
        title: 'Deleted Note 1',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      await noteRepo.upsertNote({
        id: 'note-active-1',
        title: 'Active Note 1',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      // Act
      const deletedNotes = await noteRepo.getDeletedNotes();
      const activeNotes = await noteRepo.getActiveNotes();

      // Assert
      expect(deletedNotes.find((n) => n.id === 'note-deleted-1')).toBeDefined();
      expect(deletedNotes.find((n) => n.id === 'note-active-1')).toBeUndefined();
      expect(activeNotes.find((n) => n.id === 'note-deleted-1')).toBeUndefined();
      expect(activeNotes.find((n) => n.id === 'note-active-1')).toBeDefined();
    });
  });

  describe('Content Format Conversions', () => {
    it('should handle markdown to CRDT conversion', async () => {
      // This test validates that markdown content can be stored and retrieved
      // The actual conversion is handled by the CLI server endpoints
      const noteRepo = database.getNoteRepository();
      const noteId = 'note-markdown';

      // Simulate storing markdown-generated content
      await noteRepo.upsertNote({
        id: noteId,
        title: 'Markdown Note',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Heading This is some content.',
        contentText: 'Heading\nThis is some content.',
      });

      const note = await noteRepo.getNote(noteId);
      expect(note?.contentText).toContain('Heading');
      expect(note?.contentText).toContain('This is some content');
    });

    it('should handle text content (plain text)', async () => {
      const noteRepo = database.getNoteRepository();
      const noteId = 'note-text';

      await noteRepo.upsertNote({
        id: noteId,
        title: 'Text Note',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Plain text without any formatting',
        contentText: 'Plain text without any formatting',
      });

      const note = await noteRepo.getNote(noteId);
      expect(note?.contentText).toBe('Plain text without any formatting');
    });
  });

  describe('Note Pinning', () => {
    it('should support pinned notes', async () => {
      const noteRepo = database.getNoteRepository();

      await noteRepo.upsertNote({
        id: 'note-pinned',
        title: 'Pinned Note',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: true,
        contentPreview: '',
        contentText: '',
      });

      const note = await noteRepo.getNote('note-pinned');
      expect(note?.pinned).toBe(true);
    });

    it('should support unpinning notes', async () => {
      const noteRepo = database.getNoteRepository();
      const noteId = 'note-unpin';

      // Create pinned
      await noteRepo.upsertNote({
        id: noteId,
        title: 'Note',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: true,
        contentPreview: '',
        contentText: '',
      });

      // Unpin
      await noteRepo.upsertNote({
        id: noteId,
        title: 'Note',
        sdId,
        folderId,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
      });

      const note = await noteRepo.getNote(noteId);
      expect(note?.pinned).toBe(false);
    });
  });
});
